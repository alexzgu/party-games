// Reactive Kōkasen cut-in tracker and pure ActionEvent → CutIn mapper for Hong Kong Mahjong.
import type { ActionEvent, Seat } from './logic';
import { WIND_HANZI, type TileId, type Wind } from './tiles';
import type { SeatView, View } from './view';
import { calloutForAction, playCallout } from './voice';

export type CutInKind =
  | 'chow'
  | 'pong'
  | 'kong'
  | 'ckong'
  | 'akong'
  | 'tenpai'
  | 'win'
  | 'tsumo'
  | 'robKong';

export type CutInTheme = 'chow' | 'pong' | 'kong' | 'tenpai' | 'win';

export interface CutIn {
  id: number;
  key: string;
  kind: CutInKind;
  seat: Seat;
  name: string;
  wind: Wind;
  windHanzi: string;
  hanzi: string;
  label: string;
  sublabel: string;
  theme: CutInTheme;
  tile?: TileId;
}

interface CutInMeta {
  hanzi: string;
  label: string;
  sublabel: string;
  theme: CutInTheme;
  win?: boolean;
}

const STANDARD_DURATION_MS = 1200;
const WIN_DURATION_MS = 1850;

const CUTIN_META: Readonly<Record<CutInKind, CutInMeta>> = {
  chow: { hanzi: '上', label: 'SEONG', sublabel: 'SEONG · CHOW', theme: 'chow' },
  pong: { hanzi: '碰', label: 'PONG', sublabel: 'PONG', theme: 'pong' },
  kong: { hanzi: '槓', label: 'GONG', sublabel: 'GONG · KONG', theme: 'kong' },
  ckong: { hanzi: '槓', label: 'GONG', sublabel: 'CONCEALED KONG', theme: 'kong' },
  akong: { hanzi: '槓', label: 'GONG', sublabel: 'ADDED KONG', theme: 'kong' },
  tenpai: { hanzi: '叫糊', label: 'GIU WU', sublabel: 'GIU WU · READY', theme: 'tenpai' },
  win: { hanzi: '食糊', label: 'SIK WU', sublabel: 'SIK WU · MAHJONG!', theme: 'win', win: true },
  tsumo: { hanzi: '自摸', label: 'ZI MO', sublabel: 'ZI MO · SELF-DRAW!', theme: 'win', win: true },
  robKong: { hanzi: '搶槓', label: 'COENG GONG', sublabel: 'COENG GONG · ROB KONG!', theme: 'win', win: true },
};

/** Converts an engine `ActionEvent` into a display `CutIn`, or `null` for `'discard'` and `'draw'`. */
export function eventToCutIn(ev: ActionEvent, seats: readonly SeatView[], handIndex = 0): CutIn | null {
  if (ev.kind === 'discard' || ev.kind === 'draw') return null;
  const meta = CUTIN_META[ev.kind];
  if (!meta) return null;

  const seatInfo = seats[ev.seat];
  const wind: Wind = seatInfo?.seatWind ?? 0;

  const cutIn: CutIn = {
    id: ev.id,
    key: `${handIndex}:${ev.id}`,
    kind: ev.kind,
    seat: ev.seat,
    name: seatInfo?.name ?? 'Player',
    wind,
    windHanzi: WIND_HANZI[wind] ?? '東',
    hanzi: meta.hanzi,
    label: meta.label,
    sublabel: meta.sublabel,
    theme: meta.theme,
  };

  // Never expose a concealed kong tile in the banner model.
  if (ev.tile !== undefined && ev.kind !== 'ckong') {
    cutIn.tile = ev.tile;
  }

  return cutIn;
}

export interface CutInTracker {
  readonly active: CutIn | null;
  update(v: View | null): void;
  dismiss(): void;
  destroy(): void;
}

/** Creates a reactive cut-in tracker that seeds cleanly on load/join and plays each new callout once. */
export function createCutInTracker(opts?: { silent?: boolean }): CutInTracker {
  let active = $state<CutIn | null>(null);
  let seeded = false;
  let lastGameId = '';
  let lastHandIndex = -1;
  let lastEventId = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: CutIn[] = [];
  let pendingDrawVoice = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const dismiss = (): void => {
    clearTimer();
    queue = [];
    pendingDrawVoice = false;
    active = null;
  };

  const reset = (): void => {
    clearTimer();
    queue = [];
    pendingDrawVoice = false;
    active = null;
    seeded = false;
    lastGameId = '';
    lastHandIndex = -1;
    lastEventId = 0;
  };

  const maxEventId = (events: readonly ActionEvent[]): number => {
    let max = 0;
    for (const ev of events) {
      if (ev.id > max) max = ev.id;
    }
    return max;
  };

  const showCutIn = (next: CutIn): void => {
    active = next;
    const callout = calloutForAction(next.kind);
    if (!opts?.silent && callout) {
      void playCallout(callout);
    }
    clearTimer();
    const duration = CUTIN_META[next.kind].win ? WIN_DURATION_MS : STANDARD_DURATION_MS;
    timer = setTimeout(() => {
      timer = null;
      if (queue.length > 0) {
        showCutIn(queue.shift()!);
      } else {
        active = null;
        if (pendingDrawVoice) {
          pendingDrawVoice = false;
          if (!opts?.silent) void playCallout('draw');
        }
      }
    }, duration);
  };

  const update = (v: View | null): void => {
    if (!v) {
      reset();
      return;
    }

    const events = v.events ?? [];

    // First view, reload, mid-hand join, room switch, or any hand jump: seed without replaying history.
    if (!seeded || v.id !== lastGameId || v.handIndex !== lastHandIndex) {
      clearTimer();
      queue = [];
      pendingDrawVoice = false;
      active = null;
      lastEventId = maxEventId(events);
      lastGameId = v.id;
      lastHandIndex = v.handIndex;
      seeded = true;
      return;
    }

    const unseen = events.filter((ev) => ev.id > lastEventId).sort((a, b) => a.id - b.id);
    if (unseen.length === 0) return;

    // Advance immediately so no event can ever double-fire on subsequent renders.
    lastEventId = unseen[unseen.length - 1].id;

    const batchCutIns: CutIn[] = [];
    let latestWin: CutIn | null = null;
    let sawDraw = false;

    for (const ev of unseen) {
      if (ev.kind === 'draw') {
        sawDraw = true;
        continue;
      }
      const next = eventToCutIn(ev, v.seats, v.handIndex);
      if (!next) continue;
      if (CUTIN_META[next.kind].win) {
        latestWin = next;
      } else {
        batchCutIns.push(next);
      }
    }

    // Wins always preempt tenpai/claims so a win is never swallowed or delayed.
    if (latestWin) {
      queue = [];
      pendingDrawVoice = false;
      showCutIn(latestWin);
      return;
    }

    if (batchCutIns.length > 0) {
      if (sawDraw) pendingDrawVoice = true;
      if (!active) {
        const [first, ...rest] = batchCutIns;
        queue.push(...rest);
        showCutIn(first);
      } else {
        queue.push(...batchCutIns);
      }
      return;
    }

    if (sawDraw) {
      if (active) {
        pendingDrawVoice = true;
      } else if (!opts?.silent) {
        void playCallout('draw');
      }
    }
  };

  return {
    get active(): CutIn | null {
      return active;
    },
    update,
    dismiss,
    destroy: reset,
  };
}
