import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const voiceMocks = vi.hoisted(() => ({
  playCallout: vi.fn(async () => true),
  playTileCallout: vi.fn(async () => true),
}));

vi.mock('./voice', () => ({
  calloutForAction: (kind: string) => {
    if (kind === 'discard') return null;
    if (kind === 'ckong' || kind === 'akong') return 'kong';
    return kind;
  },
  playCallout: voiceMocks.playCallout,
  playTileCallout: voiceMocks.playTileCallout,
}));

import { createCutInTracker, eventToCutIn } from './cutin.svelte';
import type { ActionEvent, LastDiscard, Pace } from './logic';
import { kindOf } from './tiles';
import type { SeatView, View } from './view';

const SEATS: SeatView[] = [
  { seat: 0, pid: 'p0', name: 'Alice', score: 0, seatWind: 0, isDealer: true, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 1, pid: 'p1', name: 'Bob', score: 0, seatWind: 1, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 2, pid: 'p2', name: 'Carol', score: 0, seatWind: 2, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 3, pid: 'p3', name: 'Dan', score: 0, seatWind: 3, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
];

function makeView(
  opts: {
    id?: string;
    handIndex?: number;
    events?: ActionEvent[];
    lastDiscard?: LastDiscard | null;
    pace?: Pace;
  } = {},
): View {
  return {
    id: opts.id ?? 'game-1',
    code: 'ABCD',
    phase: 'discard',
    at: 0,
    paused: false,
    left: null,
    total: null,
    handIndex: opts.handIndex ?? 0,
    totalHands: 4,
    roundWind: 0,
    dealer: 0,
    turn: 0,
    wallLeft: 50,
    deadWallLeft: 14,
    settings: {
      hands: 4,
      minFan: 3,
      turnMs: 25_000,
      labels: true,
      hints: true,
      pace: opts.pace ?? 'normal',
    },
    players: [],
    seats: SEATS,
    pending: null,
    discardPool: [],
    lastDiscard: opts.lastDiscard ?? null,
    lastAction: null,
    events: opts.events ?? [],
    lastOutcome: null,
    history: [],
    me: 'p0',
    mySeat: 0,
    myTurn: true,
    spectator: false,
    spectators: 0,
    hostPid: 'p0',
    canStart: false,
    myHand: [],
    myDrawn: null,
    canSelfWin: false,
    selfWinFan: null,
    selfKongKinds: [],
    claimOptions: null,
    myClaim: null,
    waiting: [],
    tenpaiMap: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  voiceMocks.playCallout.mockClear();
  voiceMocks.playTileCallout.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('eventToCutIn', () => {
  it('sets unique key using handIndex:id and omits tile for concealed kong', () => {
    const pong = eventToCutIn({ id: 7, kind: 'pong', seat: 1, tile: 12 }, SEATS, 2);
    expect(pong?.key).toBe('2:7');
    expect(pong?.tile).toBe(12);

    const ckong = eventToCutIn({ id: 8, kind: 'ckong', seat: 0, tile: 33 }, SEATS, 2);
    expect(ckong?.key).toBe('2:8');
    expect(ckong?.tile).toBeUndefined();

    expect(eventToCutIn({ id: 9, kind: 'discard', seat: 0, tile: 1 }, SEATS, 2)).toBeNull();
    expect(eventToCutIn({ id: 10, kind: 'draw', seat: 0 }, SEATS, 2)).toBeNull();
  });

  it('populates normal and fast pace timings with backwards-compatible normal default', () => {
    const stdDefault = eventToCutIn({ id: 1, kind: 'pong', seat: 0 }, SEATS);
    expect(stdDefault).toMatchObject({ durationMs: 1350, outDelayMs: 1090, outDurMs: 260 });

    const stdNormal = eventToCutIn({ id: 1, kind: 'chow', seat: 0 }, SEATS, 0, 'normal');
    expect(stdNormal).toMatchObject({ durationMs: 1350, outDelayMs: 1090, outDurMs: 260 });

    const winNormal = eventToCutIn({ id: 2, kind: 'win', seat: 0 }, SEATS, 0, 'normal');
    expect(winNormal).toMatchObject({ durationMs: 2100, outDelayMs: 1800, outDurMs: 300 });

    const stdFast = eventToCutIn({ id: 3, kind: 'kong', seat: 0 }, SEATS, 0, 'fast');
    expect(stdFast).toMatchObject({ durationMs: 1000, outDelayMs: 760, outDurMs: 240 });

    const winFast = eventToCutIn({ id: 4, kind: 'tsumo', seat: 0 }, SEATS, 0, 'fast');
    expect(winFast).toMatchObject({ durationMs: 1600, outDelayMs: 1340, outDurMs: 260 });
  });
});

describe('createCutInTracker', () => {
  it('seeds without replaying history on initial load and on any handIndex jump', () => {
    const tracker = createCutInTracker();

    // Initial mid-hand load with existing events
    tracker.update(makeView({ handIndex: 0, events: [{ id: 1, kind: 'pong', seat: 0 }, { id: 2, kind: 'tenpai', seat: 1 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Fresh event in same hand plays normally
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'pong', seat: 0 },
        { id: 2, kind: 'tenpai', seat: 1 },
        { id: 3, kind: 'chow', seat: 2 },
      ],
    }));
    expect(tracker.active?.kind).toBe('chow');
    expect(tracker.active?.key).toBe('0:3');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('chow');

    voiceMocks.playCallout.mockClear();

    // Jump forward (e.g. reconnect to hand 2 with existing events) -> seed without replay
    tracker.update(makeView({ handIndex: 2, events: [{ id: 1, kind: 'win', seat: 3 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Jump back to hand 0 (e.g. rematch/reset) -> seed without replay
    tracker.update(makeView({ handIndex: 0, events: [{ id: 1, kind: 'pong', seat: 0 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Fresh event on reset hand 0 plays with key 0:2
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'pong', seat: 0 },
        { id: 2, kind: 'kong', seat: 1 },
      ],
    }));
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('kong');

    tracker.destroy();
  });

  it('shows win immediately when win/tsumo/robKong arrives alongside tenpai in the same tick', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'tsumo', seat: 1 },
      ],
    }));
    expect(tracker.active?.kind).toBe('tsumo');
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('tsumo');

    // No tenpai flashes after win expires
    vi.advanceTimersByTime(2100);
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);

    // Even if win precedes tenpai in the batch, win still wins
    voiceMocks.playCallout.mockClear();
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 3, kind: 'robKong', seat: 2 },
        { id: 4, kind: 'tenpai', seat: 3 },
      ],
    }));
    expect(tracker.active?.kind).toBe('robKong');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('robKong');

    tracker.destroy();
  });

  it('shows tenpai cut-in AND still plays draw voice when both arrive in one tick', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'draw', seat: 0 },
      ],
    }));

    expect(tracker.active?.kind).toBe('tenpai');
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('tenpai');

    // Once tenpai finishes, draw voice fires without dropping
    vi.advanceTimersByTime(1349);
    expect(tracker.active?.kind).toBe('tenpai');
    vi.advanceTimersByTime(1);
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(2);
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(2, 'draw');

    tracker.destroy();
  });

  it('queues multiple non-win cut-ins arriving in one tick in order without dropping', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'pong', seat: 1 },
      ],
    }));

    expect(tracker.active?.kind).toBe('tenpai');
    expect(tracker.active?.key).toBe('0:1');
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(1, 'tenpai');

    vi.advanceTimersByTime(1350);
    expect(tracker.active?.kind).toBe('pong');
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(2, 'pong');

    vi.advanceTimersByTime(1350);
    expect(tracker.active).toBeNull();

    tracker.destroy();
  });

  it('uses fast pace durations (1000ms standard, 1600ms win)', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, pace: 'fast', events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      pace: 'fast',
      events: [{ id: 1, kind: 'pong', seat: 1 }],
    }));
    expect(tracker.active?.durationMs).toBe(1000);
    expect(tracker.active?.outDelayMs).toBe(760);
    expect(tracker.active?.outDurMs).toBe(240);

    vi.advanceTimersByTime(999);
    expect(tracker.active?.kind).toBe('pong');
    vi.advanceTimersByTime(1);
    expect(tracker.active).toBeNull();

    tracker.update(makeView({
      handIndex: 0,
      pace: 'fast',
      events: [
        { id: 1, kind: 'pong', seat: 1 },
        { id: 2, kind: 'win', seat: 2 },
      ],
    }));
    expect(tracker.active?.durationMs).toBe(1600);
    expect(tracker.active?.outDelayMs).toBe(1340);
    expect(tracker.active?.outDurMs).toBe(260);

    vi.advanceTimersByTime(1599);
    expect(tracker.active?.kind).toBe('win');
    vi.advanceTimersByTime(1);
    expect(tracker.active).toBeNull();

    tracker.destroy();
  });

  it('fires playTileCallout on new lastDiscard.seq and allows discard-only events', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, lastDiscard: null, events: [] }));

    const tile = 124; // Red Dragon (kind 31)
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: { seq: 1, seat: 0, tile },
      events: [{ id: 1, kind: 'discard', seat: 0, tile }],
    }));

    expect(tracker.active).toBeNull();
    expect(voiceMocks.playTileCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playTileCallout).toHaveBeenCalledWith(kindOf(tile));

    // Re-rendering with the same seq does not repeat
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: { seq: 1, seat: 0, tile },
      events: [{ id: 1, kind: 'discard', seat: 0, tile }],
    }));
    expect(voiceMocks.playTileCallout).toHaveBeenCalledTimes(1);

    tracker.destroy();
  });

  it('suppresses tile discard callout on simultaneous tenpai/claim/win/draw without firing late', () => {
    const simultaneousKinds = ['tenpai', 'pong', 'win', 'draw'] as const;
    for (const kind of simultaneousKinds) {
      voiceMocks.playCallout.mockClear();
      voiceMocks.playTileCallout.mockClear();

      const tracker = createCutInTracker();
      tracker.update(makeView({ handIndex: 0, lastDiscard: null, events: [] }));

      tracker.update(makeView({
        handIndex: 0,
        lastDiscard: { seq: 1, seat: 0, tile: 12 },
        events: [{ id: 1, kind, seat: 1 }],
      }));
      expect(voiceMocks.playTileCallout, kind).not.toHaveBeenCalled();

      // Advance past any cut-in and send another update with same seq -> still suppressed (never late)
      vi.advanceTimersByTime(3000);
      tracker.update(makeView({
        handIndex: 0,
        lastDiscard: { seq: 1, seat: 0, tile: 12 },
        events: [{ id: 1, kind, seat: 1 }],
      }));
      expect(voiceMocks.playTileCallout, `${kind} next tick`).not.toHaveBeenCalled();

      tracker.destroy();
    }
  });

  it('suppresses tile discard callout while a cut-in is active and does not replay it afterwards', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, lastDiscard: null, events: [] }));

    // Trigger pong cut-in
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: null,
      events: [{ id: 1, kind: 'pong', seat: 1 }],
    }));
    expect(tracker.active?.kind).toBe('pong');

    // Discard arrives mid-cut-in -> suppressed
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: { seq: 1, seat: 1, tile: 20 },
      events: [{ id: 1, kind: 'pong', seat: 1 }],
    }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();

    // After cut-in finishes, same discard seq must NOT fire late
    vi.advanceTimersByTime(1500);
    expect(tracker.active).toBeNull();
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: { seq: 1, seat: 1, tile: 20 },
      events: [{ id: 1, kind: 'pong', seat: 1 }],
    }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();

    // Next fresh discard fires normally
    tracker.update(makeView({
      handIndex: 0,
      lastDiscard: { seq: 2, seat: 2, tile: 44 },
      events: [{ id: 1, kind: 'pong', seat: 1 }],
    }));
    expect(voiceMocks.playTileCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playTileCallout).toHaveBeenCalledWith(kindOf(44));

    tracker.destroy();
  });

  it('never replays lastDiscard on initial load, room switch, or hand jump, and honors silent mode', () => {
    const tracker = createCutInTracker();

    // Initial load with existing discard
    tracker.update(makeView({ id: 'g1', handIndex: 0, lastDiscard: { seq: 5, seat: 0, tile: 8 } }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();

    // Reconnect / switch to another game with higher seq
    tracker.update(makeView({ id: 'g2', handIndex: 0, lastDiscard: { seq: 9, seat: 1, tile: 16 } }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();

    // Jump to hand 2 with fresh discard seq 1
    tracker.update(makeView({ id: 'g2', handIndex: 2, lastDiscard: { seq: 1, seat: 2, tile: 24 } }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();

    // Fresh discard on hand 2 fires
    tracker.update(makeView({ id: 'g2', handIndex: 2, lastDiscard: { seq: 2, seat: 3, tile: 28 } }));
    expect(voiceMocks.playTileCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playTileCallout).toHaveBeenCalledWith(kindOf(28));
    tracker.destroy();

    // Silent tracker never calls playTileCallout
    voiceMocks.playTileCallout.mockClear();
    const silentTracker = createCutInTracker({ silent: true });
    silentTracker.update(makeView({ id: 'g3', handIndex: 0, lastDiscard: null }));
    silentTracker.update(makeView({ id: 'g3', handIndex: 0, lastDiscard: { seq: 1, seat: 0, tile: 4 } }));
    expect(voiceMocks.playTileCallout).not.toHaveBeenCalled();
    silentTracker.destroy();
  });

  it('plays draw voice immediately when draw arrives alone', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [{ id: 1, kind: 'draw', seat: 0 }],
    }));

    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('draw');

    tracker.destroy();
  });
});
