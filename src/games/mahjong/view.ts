// Per-player / spectator projection for Hong Kong Mahjong.
// Privacy invariant: during active play ('discard' | 'claim'), NEVER leak any other seat's
// concealed tile IDs (hands or concealed kong tiles) to another player or spectator.
import { isBot } from '../../lib/room/bots';
import {
  HAND_OVER_MS,
  MAX_FAN,
  canStart,
  checkSelfWin,
  claimMsFor,
  legalSelfKongs,
  seatWindOf,
  type ActionEvent,
  type ActionKind,
  type ClaimChoice,
  type ClaimOptions,
  type DiscardEntry,
  type Game,
  type HandOutcome,
  type LastDiscard,
  type Phase,
  type Settings,
} from './logic';
import { tenpaiDiscards, waitingTiles, type Meld } from './scoring';
import { sortTiles, type TileId, type TileKind, type Wind } from './tiles';

export type { ActionEvent };

export interface SeatView {
  seat: number;
  pid: string;
  name: string;
  score: number;
  seatWind: Wind;
  isDealer: boolean;
  isBot: boolean;
  online: boolean;
  left: boolean;
  handCount: number;
  melds: Meld[];
  discards: TileId[];
  tenpai?: boolean;
  /** Populated only at `'handOver'` and `'over'`; strictly omitted during active play. */
  revealedHand?: TileId[];
}

export interface PendingView {
  tile: TileId;
  from: number;
  robKong?: boolean;
}

export interface LastActionView {
  id: number;
  kind: ActionKind;
  seat: number;
  name: string;
  tile?: TileId;
}

export interface LobbyPlayerView {
  pid: string;
  name: string;
  score: number;
  isBot: boolean;
  online: boolean;
}

export interface View {
  id: string;
  code: string;
  phase: Phase;
  at: number;
  paused: boolean;
  /** Remaining time on the current phase timer in ms, or null if untimed (BotView contract). */
  left: number | null;
  total: number | null;
  handIndex: number;
  totalHands: number;
  roundWind: Wind;
  dealer: number;
  turn: number;
  wallLeft: number;
  deadWallLeft: number;
  settings: Settings;
  players: LobbyPlayerView[];
  seats: SeatView[];
  pending: PendingView | null;
  discardPool: DiscardEntry[];
  lastDiscard?: LastDiscard | null;
  lastAction: LastActionView | null;
  events?: ActionEvent[];
  lastOutcome: HandOutcome | null;
  history: HandOutcome[];

  // Requesting client / role metadata
  me: string | null;
  mySeat: number | null;
  myTurn: boolean;
  spectator: boolean;
  spectators: number;
  hostPid: string | null;
  canStart: boolean;

  // Private fields (strictly for `me`; empty/null for spectators and other seats)
  myHand: TileId[];
  myDrawn: TileId | null;
  canSelfWin: boolean;
  selfWinFan: number | null;
  selfKongKinds: TileKind[];
  claimOptions: ClaimOptions | null;
  myClaim: ClaimChoice | null;
  waiting: { kind: number; fan: number }[];
  tenpaiMap: Record<number, number[]> | null;
}

export interface ViewOpts {
  spectator?: boolean;
  spectators?: number;
  online?: ReadonlySet<string>;
  hostPid?: string | null;
}

function timerWindow(g: Game, now: number): { left: number | null; total: number | null } {
  const total =
    g.phase === 'discard'
      ? g.settings.turnMs > 0
        ? g.settings.turnMs
        : null
      : g.phase === 'claim'
        ? claimMsFor(g.settings)
        : g.phase === 'handOver'
          ? HAND_OVER_MS
          : null;

  if (g.paused !== null) {
    return { left: total === null ? null : g.paused, total };
  }
  if (g.deadline === null) {
    return { left: null, total };
  }
  return { left: Math.max(0, g.deadline - now), total };
}

function projectMelds(melds: readonly Meld[], isOwner: boolean, revealAll: boolean): Meld[] {
  return melds.map((m) => {
    if (m.kind === 'ckong' && !isOwner && !revealAll) {
      return { kind: 'ckong', tiles: [-1, -1, -1, -1] };
    }
    return { ...m, tiles: [...m.tiles] };
  });
}

export function view(g: Game, now: number, pid?: string, opts: ViewOpts = {}): View {
  const spectator = opts.spectator ?? false;
  const online = opts.online ?? new Set<string>();
  const hostPid = opts.hostPid ?? null;
  const me = !spectator && pid ? pid : null;
  const mySeatIdx = me ? g.seats.findIndex((s) => s.pid === me) : -1;
  const mySeat = mySeatIdx >= 0 ? mySeatIdx : null;
  const mySeatObj = mySeat !== null ? g.seats[mySeat] : null;
  const revealAll = g.phase === 'handOver' || g.phase === 'over';

  const { left, total } = timerWindow(g, now);

  const playerMap = new Map(g.players.map((p) => [p.pid, p]));
  const players: LobbyPlayerView[] = g.players
    .filter((p) => !g.kicked.includes(p.pid) || g.phase !== 'lobby')
    .map((p) => ({
      pid: p.pid,
      name: p.name,
      score: p.score,
      isBot: isBot(p.pid),
      online: isBot(p.pid) || online.has(p.pid),
    }));

  const seats: SeatView[] = g.seats.map((s, idx) => {
    const p = playerMap.get(s.pid);
    const bot = isBot(s.pid);
    const isOwner = me !== null && s.pid === me;
    return {
      seat: idx,
      pid: s.pid,
      name: p?.name ?? 'Player',
      score: p?.score ?? 0,
      seatWind: seatWindOf(idx, g.dealer),
      isDealer: idx === g.dealer,
      isBot: bot,
      online: bot || online.has(s.pid),
      left: g.kicked.includes(s.pid) || g.left.includes(s.pid),
      handCount: s.hand.length,
      melds: projectMelds(s.melds, isOwner, revealAll),
      discards: [...s.discards],
      tenpai: Boolean(s.tenpai),
      ...(revealAll ? { revealedHand: sortTiles(s.hand) } : {}),
    };
  });

  const pending: PendingView | null = g.pending
    ? {
        tile: g.pending.tile,
        from: g.pending.from,
        ...(g.pending.robKong ? { robKong: true } : {}),
      }
    : null;

  const myTurn = mySeat !== null && g.phase === 'discard' && g.turn === mySeat;
  const myHand = mySeatObj ? sortTiles(mySeatObj.hand) : [];
  const myDrawn = mySeatObj ? mySeatObj.drawn : null;

  let canSelfWin = false;
  let selfWinFan: number | null = null;
  let selfKongKinds: TileKind[] = [];
  if (myTurn && mySeat !== null) {
    const winRes = checkSelfWin(g, mySeat);
    if (winRes.valid) {
      canSelfWin = true;
      selfWinFan = winRes.fan;
    }
    selfKongKinds = legalSelfKongs(g, mySeat);
  }

  const claimOptions =
    me && g.phase === 'claim' && g.pending && g.pending.options[me]
      ? {
          ...g.pending.options[me],
          chows: g.pending.options[me].chows.map((pair): [TileId, TileId] => [pair[0], pair[1]]),
        }
      : null;

  const myClaim = me && g.phase === 'claim' && g.pending ? (g.pending.choices[me] ?? null) : null;

  let waiting: { kind: number; fan: number }[] = [];
  let tenpaiMap: Record<number, number[]> | null = null;

  if (mySeat !== null && mySeatObj && (g.phase === 'discard' || g.phase === 'claim')) {
    const ctxBase = {
      seatWind: seatWindOf(mySeat, g.dealer),
      roundWind: g.roundWind,
      selfDraw: false,
    };
    if (mySeatObj.hand.length % 3 === 1) {
      waiting = waitingTiles(mySeatObj.hand, mySeatObj.melds, ctxBase, g.settings.minFan, MAX_FAN, true);
    } else if (myTurn && g.settings.hints && mySeatObj.hand.length % 3 === 2) {
      tenpaiMap = tenpaiDiscards(mySeatObj.hand, mySeatObj.melds, ctxBase, g.settings.minFan, MAX_FAN, true);
    }
  }

  const discardPool: DiscardEntry[] = (g.discardPool ?? []).map((d) => ({ seat: d.seat, tile: d.tile }));
  const lastAction: LastActionView | null = g.lastAction
    ? {
        id: g.lastAction.id,
        kind: g.lastAction.kind,
        seat: g.lastAction.seat,
        name: seats[g.lastAction.seat]?.name ?? 'Player',
        ...(g.lastAction.tile !== undefined && g.lastAction.kind !== 'ckong'
          ? { tile: g.lastAction.tile }
          : {}),
      }
    : null;

  const events: ActionEvent[] = (g.events ?? []).map((ev) =>
    ev.kind === 'ckong'
      ? { id: ev.id, kind: ev.kind, seat: ev.seat }
      : ev.tile !== undefined
        ? { id: ev.id, kind: ev.kind, seat: ev.seat, tile: ev.tile }
        : { id: ev.id, kind: ev.kind, seat: ev.seat },
  );

  return {
    id: g.id,
    code: g.code,
    phase: g.phase,
    at: g.at,
    paused: g.paused !== null,
    left,
    total,
    handIndex: g.handIndex,
    totalHands: g.settings.hands,
    roundWind: g.roundWind,
    dealer: g.dealer,
    turn: g.turn,
    wallLeft: g.wall.length,
    deadWallLeft: g.deadWall.length,
    settings: { ...g.settings },
    players,
    seats,
    pending,
    discardPool,
    lastDiscard: g.lastDiscard ? { ...g.lastDiscard } : null,
    lastAction,
    events,
    lastOutcome: g.lastOutcome,
    history: g.history,
    me,
    mySeat,
    myTurn,
    spectator,
    spectators: opts.spectators ?? 0,
    hostPid,
    canStart: me !== null && me === hostPid && canStart(g),
    myHand,
    myDrawn,
    canSelfWin,
    selfWinFan,
    selfKongKinds,
    claimOptions,
    myClaim,
    waiting,
    tenpaiMap,
  };
}
