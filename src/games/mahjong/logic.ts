// Pure immutable 1–4 player Hong Kong Old Style Mahjong engine.
import { botName, isBot } from '../../lib/room/bots';
import { BOT_PID } from '../../lib/room/host-link.svelte';
import * as seat from '../../lib/room/seating';
import type { Joined } from '../../lib/room/seating';
import { basePoints, scoreHand, selfDrawShare, waitingTiles, type HandScore, type Meld } from './scoring';
import {
  fullDeck,
  kindOf,
  sortTiles,
  type TileId,
  type TileKind,
  type Wind,
} from './tiles';

export const SEAT_COUNT = 4;
export const MAX_EVENTS = 6;
export type Seat = number;
export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const MAX_SPECTATORS = 16;
export const NAME_MAX = 18;
export const START_SCORE = 500;
export const DEAD_WALL = 14;
export const MAX_FAN = 10;

export const MIN_HANDS = 1;
export const MAX_HANDS = 99;
export const MIN_TURN_SEC = 5;
export const MAX_TURN_SEC = 300;
export const TURN_STEP_SEC = 15;

export const HAND_COUNTS = [1, 4, 8] as const;
export const MIN_FANS = [0, 1, 3] as const;
export const TURN_TIMES = [0, 25_000, 40_000] as const;
export const PACES = ['normal', 'fast'] as const;

export const CLAIM_MS = 7_000;
export const HAND_OVER_MS = 12_000;

export type HandCount = number;
export type MinFan = (typeof MIN_FANS)[number];
export type TurnTime = number;
export type Pace = (typeof PACES)[number];

export interface Settings {
  hands: HandCount;
  minFan: MinFan;
  turnMs: TurnTime;
  labels: boolean;
  hints: boolean;
  pace?: Pace;
}

export const DEFAULT_SETTINGS: Settings = {
  hands: 4,
  minFan: 0,
  turnMs: 30_000,
  labels: true,
  hints: true,
  pace: 'normal',
};

export function clampHands(n: number): number {
  if (!Number.isFinite(n)) return DEFAULT_SETTINGS.hands;
  return Math.min(MAX_HANDS, Math.max(MIN_HANDS, Math.round(n)));
}

export function clampTurnSec(sec: number): number {
  if (!Number.isFinite(sec)) return Math.round(DEFAULT_SETTINGS.turnMs / 1000);
  const rounded = Math.round(sec);
  if (rounded <= 0) return 0;
  return Math.min(MAX_TURN_SEC, Math.max(MIN_TURN_SEC, rounded));
}

export function isValidHands(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= MIN_HANDS && n <= MAX_HANDS;
}

export function isValidTurnMs(n: unknown): n is number {
  return (
    typeof n === 'number' &&
    Number.isSafeInteger(n) &&
    (n === 0 || (n % 1000 === 0 && n >= MIN_TURN_SEC * 1000 && n <= MAX_TURN_SEC * 1000))
  );
}

export function claimMsFor(settings: Pick<Settings, 'pace'>): number {
  return (settings.pace ?? 'normal') === 'fast' ? 7_000 : 10_000;
}

export type Phase = 'lobby' | 'discard' | 'claim' | 'handOver' | 'over';

export interface Player {
  pid: string;
  name: string;
  score: number;
}

export interface SeatState {
  pid: string;
  hand: TileId[];
  melds: Meld[];
  discards: TileId[];
  drawn: TileId | null;
  tenpai?: boolean;
}

export interface ClaimOptions {
  win: boolean;
  winFan?: number;
  kong: boolean;
  pong: boolean;
  chows: [TileId, TileId][];
}

export type ClaimChoice =
  | 'win'
  | 'kong'
  | 'pong'
  | 'pass'
  | { t: 'chow'; pair: [TileId, TileId] };

export interface PendingClaim {
  tile: TileId;
  from: number;
  robKong?: boolean;
  options: Record<string, ClaimOptions>;
  choices: Record<string, ClaimChoice>;
  deadline: number;
}

export interface HandOutcome {
  handIndex: number;
  roundWind: Wind;
  dealer: number;
  kind: 'win' | 'draw';
  winnerPid?: string;
  winnerSeat?: number;
  fromSeat?: number;
  selfDraw?: boolean;
  robKong?: boolean;
  winTile?: TileId;
  score?: Extract<HandScore, { valid: true }>;
  deltas: Record<string, number>;
  hands: Record<string, TileId[]>;
}

export type ActionKind =
  | 'discard'
  | 'chow'
  | 'pong'
  | 'kong'
  | 'ckong'
  | 'akong'
  | 'tenpai'
  | 'win'
  | 'tsumo'
  | 'robKong'
  | 'draw';

export interface ActionEvent {
  id: number;
  kind: ActionKind;
  seat: Seat;
  tile?: TileId;
}

export interface LastAction {
  id: number;
  kind: ActionKind;
  seat: number;
  tile?: TileId;
}

export interface DiscardEntry {
  seat: number;
  tile: TileId;
}

export interface LastDiscard {
  seq: number;
  seat: Seat;
  tile: TileId;
}

export interface Game {
  id: string;
  code: string;
  phase: Phase;
  at: number;
  handIndex: number;
  roundWind: Wind;
  dealer: number;
  turn: number;
  turnCount: number;
  afterKong: boolean;
  deadline: number | null;
  paused: number | null;
  settings: Settings;
  players: Player[];
  kicked: string[];
  left: string[];
  seats: SeatState[];
  wall: TileId[];
  deadWall: TileId[];
  pending: PendingClaim | null;
  discardPool?: DiscardEntry[];
  discardSeq?: number;
  lastDiscard?: LastDiscard | null;
  lastAction?: LastAction | null;
  events?: ActionEvent[];
  nextEventId?: number;
  lastOutcome: HandOutcome | null;
  history: HandOutcome[];
  recorded?: boolean;
}

export interface ActionResult {
  game: Game;
  refused: boolean;
}

/** Counter-clockwise wind of seat `seatIdx` given `dealer` seat (`0..3`). Dealer is always East (`0`). */
export const seatWindOf = (seatIdx: number, dealer: number): Wind =>
  (((seatIdx - dealer) % 4) + 4) % 4 as Wind;

/** Round wind for 0-based `handIndex`, cycling East (0) → South (1) → West (2) → North (3) → East (0) every 4 hands for any round count. */
export const roundWindOf = (handIndex: number): Wind =>
  (Math.floor(handIndex / 4) % 4) as Wind;

const ccwDist = (from: number, to: number): number => (((to - from) % 4) + 4) % 4;

function shuffle(deck: TileId[], rng: () => number): TileId[] {
  const a = [...deck];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function appendEvent(
  g: Pick<Game, 'events' | 'nextEventId'>,
  ev: Omit<ActionEvent, 'id'>,
): { events: ActionEvent[]; nextEventId: number } {
  const id = g.nextEventId ?? 1;
  const events = [...(g.events ?? []), { id, ...ev }].slice(-MAX_EVENTS);
  return { events, nextEventId: id + 1 };
}

function computeSeatTenpai(
  s: SeatState,
  seatIdx: number,
  dealer: number,
  roundWind: Wind,
  minFan: MinFan,
): boolean {
  if (s.hand.length % 3 !== 1) return false;
  return (
    waitingTiles(
      s.hand,
      s.melds,
      { seatWind: seatWindOf(seatIdx, dealer), roundWind, selfDraw: false },
      minFan,
      MAX_FAN,
      true,
    ).length > 0
  );
}

export function newGame(id: string, code: string, settings: Settings): Game {
  return {
    id,
    code,
    phase: 'lobby',
    at: 0,
    handIndex: 0,
    roundWind: 0,
    dealer: 0,
    turn: 0,
    turnCount: 0,
    afterKong: false,
    deadline: null,
    paused: null,
    settings: { ...settings, pace: settings.pace ?? DEFAULT_SETTINGS.pace },
    players: [],
    kicked: [],
    left: [],
    seats: [],
    wall: [],
    deadWall: [],
    pending: null,
    discardPool: [],
    discardSeq: 0,
    lastDiscard: null,
    lastAction: null,
    events: [],
    nextEventId: 1,
    lastOutcome: null,
    history: [],
  };
}

export const activePlayers = (g: Game): Player[] =>
  g.players.filter((p) => !g.kicked.includes(p.pid));

export const isActive = (g: Game, pid: string): boolean =>
  g.players.some((p) => p.pid === pid) && !g.kicked.includes(pid);

export const canStart = (g: Game): boolean =>
  g.phase === 'lobby' && activePlayers(g).length >= MIN_PLAYERS && activePlayers(g).length <= MAX_PLAYERS;

export function join(g: Game, pid: string, name: string, online: ReadonlySet<string>): Joined<Game> {
  const res = seat.join(g, pid, name, online, MAX_PLAYERS, NAME_MAX);
  if (res.error !== undefined) {
    if (g.phase !== 'lobby' && res.error === 'This room is full.' && !g.left.includes(pid)) {
      return { error: 'Game already started.' };
    }
    return res;
  }
  if (g.phase !== 'lobby') {
    const existing = g.players.some((p) => p.pid === res.pid);
    if (!existing) return { error: 'Game already started.' };
    if (res.pid !== pid && isBot(res.pid)) return { error: 'That name is already in use.' };
  }
  const players = res.game.players.map((p) => ({
    pid: p.pid,
    name: p.name,
    score: (p as Partial<Player>).score ?? START_SCORE,
  }));
  return { pid: res.pid, game: { ...res.game, players } };
}

function handleSeatOut(g: Game, now: number): Game {
  if (g.phase === 'claim' && g.pending) {
    // Auto-pass any kicked seat with a pending claim
    let choices = g.pending.choices;
    let changed = false;
    for (const pid of Object.keys(g.pending.options)) {
      if (g.kicked.includes(pid) && choices[pid] === undefined) {
        if (!changed) {
          choices = { ...choices };
          changed = true;
        }
        choices[pid] = 'pass';
      }
    }
    if (changed) {
      const updated = { ...g, pending: { ...g.pending, choices } };
      if (canResolveClaims(updated.pending!, updated.seats)) {
        return resolveClaims(updated, now);
      }
      return updated;
    }
  }
  return g;
}

export function kick(g: Game, pid: string, now: number): Game {
  if (!g.players.some((p) => p.pid === pid) || g.kicked.includes(pid)) return g;
  return seat.kick(g, pid, (next) => handleSeatOut(next, now));
}

export function leave(g: Game, pid: string, now: number): Game {
  if (!isActive(g, pid)) return g;
  return seat.leave(g, pid, (next) => handleSeatOut(next, now));
}

export function standings(g: Game): Player[] {
  return [...g.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** Auto-pads remaining seats up to 4 with `BOT_PID` bots when starting with `< 4` players. */
function padToFourSeats(g: Game): Player[] {
  const active = activePlayers(g).slice(0, SEAT_COUNT).map((p) => ({ ...p, score: START_SCORE }));
  const names = active.map((p) => p.name);
  let idx = 1;
  while (active.length < SEAT_COUNT) {
    const name = botName(names);
    names.push(name);
    let botPid = `${BOT_PID}auto-${idx++}`;
    while (active.some((p) => p.pid === botPid)) botPid = `${BOT_PID}auto-${idx++}`;
    active.push({ pid: botPid, name, score: START_SCORE });
  }
  return active;
}

function dealHand(
  g: Game,
  handIndex: number,
  dealer: number,
  now: number,
  rng: () => number,
): Game {
  const deck = shuffle(fullDeck(), rng);
  const deadWall = deck.slice(deck.length - DEAD_WALL);
  const live = deck.slice(0, deck.length - DEAD_WALL);

  let cursor = 0;
  const seats: SeatState[] = g.players.slice(0, SEAT_COUNT).map((p) => {
    const hand = sortTiles(live.slice(cursor, cursor + 13));
    cursor += 13;
    return { pid: p.pid, hand, melds: [], discards: [], drawn: null, tenpai: false };
  });

  // Dealer draws the 14th tile to open the hand
  const firstTile = live[cursor++];
  seats[dealer] = {
    ...seats[dealer],
    hand: sortTiles([...seats[dealer].hand, firstTile]),
    drawn: firstTile,
  };

  const wall = live.slice(cursor);
  return {
    ...g,
    phase: 'discard',
    at: g.at + 1,
    handIndex,
    roundWind: roundWindOf(handIndex),
    dealer,
    turn: dealer,
    turnCount: 0,
    afterKong: false,
    deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
    paused: null,
    seats,
    wall,
    deadWall,
    pending: null,
    discardPool: [],
    discardSeq: 0,
    lastDiscard: null,
    lastAction: null,
    events: [],
    nextEventId: 1,
    lastOutcome: null,
  };
}

export function start(g: Game, now: number, rng: () => number = Math.random): Game {
  if (!canStart(g)) return g;
  const players = padToFourSeats(g);
  const base: Game = {
    ...g,
    players,
    kicked: [],
    left: [],
    history: [],
    recorded: false,
  };
  return dealHand(base, 0, 0, now, rng);
}

/** Lists all tile kinds the active seat can declare as a Concealed Kong or Add-to-Pong Kong. */
export function legalSelfKongs(g: Game, seatIdx: number): TileKind[] {
  if (
    g.phase !== 'discard' ||
    g.turn !== seatIdx ||
    g.wall.length === 0 ||
    g.deadWall.length <= DEAD_WALL - 4
  ) {
    return [];
  }
  const s = g.seats[seatIdx];
  if (!s) return [];

  const counts = new Map<TileKind, number>();
  for (const t of s.hand) {
    const k = kindOf(t);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const kinds: TileKind[] = [];
  for (const [k, c] of counts) {
    if (c === 4) kinds.push(k);
  }
  for (const m of s.melds) {
    if (m.kind === 'pong') {
      const k = kindOf(m.tiles[0]);
      if ((counts.get(k) ?? 0) >= 1 && !kinds.includes(k)) kinds.push(k);
    }
  }
  return kinds.sort((a, b) => a - b);
}

/** Scores a self-draw win for the active seat, or `{ valid: false }` if invalid / below `minFan`. */
export function checkSelfWin(g: Game, seatIdx: number): HandScore {
  if (g.phase !== 'discard' || g.turn !== seatIdx) return { valid: false };
  const s = g.seats[seatIdx];
  if (!s || s.hand.length !== 14 - s.melds.length * 3) return { valid: false };

  const heavenly = g.turnCount === 0 && seatIdx === g.dealer && s.melds.length === 0 && !g.afterKong;
  const earthly =
    g.turnCount >= 1 &&
    g.turnCount <= 3 &&
    seatIdx !== g.dealer &&
    s.discards.length === 0 &&
    g.seats.every((x) => x.melds.length === 0) &&
    !g.afterKong;
  const winTileKind = kindOf(s.drawn ?? s.hand[s.hand.length - 1]);
  const res = scoreHand(
    s.hand.map(kindOf),
    s.melds,
    {
      seatWind: seatWindOf(seatIdx, g.dealer),
      roundWind: g.roundWind,
      selfDraw: true,
      lastTile: g.wall.length === 0 && !g.afterKong,
      kongDraw: g.afterKong,
      heavenly,
      earthly,
      winTileKind,
    },
    MAX_FAN,
  );
  if (!res.valid || res.fan < g.settings.minFan) return { valid: false };
  return res;
}

function findChows(hand: readonly TileId[], discardKind: TileKind): [TileId, TileId][] {
  if (discardKind >= 27) return [];
  const rank = discardKind % 9;
  const firstOfKind = (k: TileKind): TileId | undefined => hand.find((t) => kindOf(t) === k);

  const pairs: [TileId, TileId][] = [];
  const patterns: [number, number][] = [];
  if (rank >= 2) patterns.push([discardKind - 2, discardKind - 1]);
  if (rank >= 1 && rank <= 7) patterns.push([discardKind - 1, discardKind + 1]);
  if (rank <= 6) patterns.push([discardKind + 1, discardKind + 2]);

  for (const [a, b] of patterns) {
    const ta = firstOfKind(a);
    const tb = firstOfKind(b);
    if (ta !== undefined && tb !== undefined) pairs.push([ta, tb]);
  }
  return pairs;
}

function computeClaimOptions(
  g: Game,
  tile: TileId,
  from: number,
  robKong: boolean,
): Record<string, ClaimOptions> {
  const k = kindOf(tile);
  const options: Record<string, ClaimOptions> = {};
  const earthly = !robKong && g.turnCount === 1 && from === g.dealer && g.seats.every((s) => s.melds.length === 0);

  for (let i = 0; i < SEAT_COUNT; i++) {
    if (i === from) continue;
    const s = g.seats[i];
    if (g.kicked.includes(s.pid)) continue;

    // Check Ron / Rob-the-Kong win
    const winRes = scoreHand(
      [...s.hand.map(kindOf), k],
      s.melds,
      {
        seatWind: seatWindOf(i, g.dealer),
        roundWind: g.roundWind,
        selfDraw: false,
        lastTile: !robKong && g.wall.length === 0,
        robKong,
        earthly,
        winTileKind: k,
      },
      MAX_FAN,
    );
    const canWin = winRes.valid && winRes.fan >= g.settings.minFan;

    if (robKong || g.wall.length === 0) {
      if (canWin) {
        options[s.pid] = { win: true, winFan: winRes.fan, kong: false, pong: false, chows: [] };
      }
      continue;
    }

    const sameCount = s.hand.reduce((n, t) => n + (kindOf(t) === k ? 1 : 0), 0);
    const canPong = sameCount >= 2;
    const canKong = sameCount >= 3 && g.deadWall.length > DEAD_WALL - 4;
    const canChow = i === (from + 1) % SEAT_COUNT ? findChows(s.hand, k) : [];

    if (canWin || canKong || canPong || canChow.length > 0) {
      options[s.pid] = {
        win: canWin,
        ...(canWin ? { winFan: winRes.fan } : {}),
        kong: canKong,
        pong: canPong,
        chows: canChow,
      };
    }
  }
  return options;
}

function choicePriority(choice: ClaimChoice, from: number, seatIdx: number): number {
  if (choice === 'pass') return 0;
  if (choice === 'win') return 10 - ccwDist(from, seatIdx);
  if (choice === 'kong' || choice === 'pong') return 2;
  return 1; // chow
}

function maxOptionPriority(opt: ClaimOptions, from: number, seatIdx: number): number {
  if (opt.win) return 10 - ccwDist(from, seatIdx);
  if (opt.kong || opt.pong) return 2;
  if (opt.chows.length > 0) return 1;
  return 0;
}

function canResolveClaims(pending: PendingClaim, seats: readonly SeatState[]): boolean {
  let bestChosen = 0;
  let maxPending = 0;
  let allAnswered = true;

  for (let i = 0; i < seats.length; i++) {
    const pid = seats[i].pid;
    const opt = pending.options[pid];
    if (!opt) continue;
    const ch = pending.choices[pid];
    if (ch === undefined) {
      allAnswered = false;
      const p = maxOptionPriority(opt, pending.from, i);
      if (p > maxPending) maxPending = p;
    } else {
      const p = choicePriority(ch, pending.from, i);
      if (p > bestChosen) bestChosen = p;
    }
  }

  return allAnswered || (bestChosen > 0 && bestChosen > maxPending);
}

function finishHandDraw(g: Game, now: number): Game {
  const deltas: Record<string, number> = {};
  const hands: Record<string, TileId[]> = {};
  for (const s of g.seats) {
    deltas[s.pid] = 0;
    hands[s.pid] = sortTiles(s.hand);
  }
  const outcome: HandOutcome = {
    handIndex: g.handIndex,
    roundWind: g.roundWind,
    dealer: g.dealer,
    kind: 'draw',
    deltas,
    hands,
  };
  return {
    ...g,
    phase: 'handOver',
    at: g.at + 1,
    pending: null,
    deadline: now + HAND_OVER_MS,
    paused: null,
    lastAction: { id: g.at + 1, kind: 'draw', seat: g.turn },
    ...appendEvent(g, { kind: 'draw', seat: g.turn }),
    lastOutcome: outcome,
    history: [...g.history, outcome],
  };
}

function finishHandWin(
  g: Game,
  winnerSeat: number,
  fromSeat: number | undefined,
  winTile: TileId,
  score: Extract<HandScore, { valid: true }>,
  robKong: boolean,
  now: number,
): Game {
  const selfDraw = fromSeat === undefined;
  const winnerPid = g.seats[winnerSeat].pid;
  const deltas: Record<string, number> = {};
  const hands: Record<string, TileId[]> = {};

  if (selfDraw) {
    const share = selfDrawShare(score.fan, MAX_FAN);
    for (let i = 0; i < SEAT_COUNT; i++) {
      const pid = g.seats[i].pid;
      deltas[pid] = i === winnerSeat ? share * 3 : -share;
    }
  } else {
    const base = basePoints(score.fan, MAX_FAN);
    for (let i = 0; i < SEAT_COUNT; i++) {
      const pid = g.seats[i].pid;
      deltas[pid] = i === winnerSeat ? base : i === fromSeat ? -base : 0;
    }
  }

  for (const s of g.seats) hands[s.pid] = sortTiles(s.hand);

  const players = g.players.map((p) => ({
    ...p,
    score: p.score + (deltas[p.pid] ?? 0),
  }));

  const outcome: HandOutcome = {
    handIndex: g.handIndex,
    roundWind: g.roundWind,
    dealer: g.dealer,
    kind: 'win',
    winnerPid,
    winnerSeat,
    ...(fromSeat !== undefined ? { fromSeat } : {}),
    selfDraw,
    ...(robKong ? { robKong: true } : {}),
    winTile,
    score,
    deltas,
    hands,
  };

  const kind: ActionKind = robKong ? 'robKong' : selfDraw ? 'tsumo' : 'win';
  return {
    ...g,
    phase: 'handOver',
    at: g.at + 1,
    players,
    pending: null,
    deadline: now + HAND_OVER_MS,
    paused: null,
    lastAction: {
      id: g.at + 1,
      kind,
      seat: winnerSeat,
      tile: winTile,
    },
    ...appendEvent(g, { kind, seat: winnerSeat, tile: winTile }),
    lastOutcome: outcome,
    history: [...g.history, outcome],
  };
}

function advanceTurnDraw(g: Game, nextSeat: number, now: number): Game {
  if (g.wall.length === 0) return finishHandDraw(g, now);

  const drawn = g.wall[0];
  const wall = g.wall.slice(1);
  const seats = g.seats.map((s, i) =>
    i === nextSeat ? { ...s, hand: sortTiles([...s.hand, drawn]), drawn } : { ...s, drawn: null },
  );

  return {
    ...g,
    phase: 'discard',
    at: g.at + 1,
    turn: nextSeat,
    afterKong: false,
    deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
    paused: null,
    seats,
    wall,
    pending: null,
  };
}

function completeAddedKong(g: Game, seatIdx: number, tile: TileId, now: number): Game {
  const k = kindOf(tile);
  const rep = g.deadWall[g.deadWall.length - 1];
  const deadWall = g.deadWall.slice(0, -1);

  const seats = g.seats.map((s, i) => {
    if (i !== seatIdx) return { ...s, drawn: null };
    let upgraded = false;
    const melds = s.melds.map((m) => {
      if (!upgraded && m.kind === 'pong' && kindOf(m.tiles[0]) === k) {
        upgraded = true;
        return { ...m, kind: 'kong' as const, tiles: sortTiles([...m.tiles, tile]) };
      }
      return m;
    });
    return {
      ...s,
      hand: sortTiles([...s.hand, rep]),
      melds,
      drawn: rep,
      tenpai: false,
    };
  });

  return {
    ...g,
    phase: 'discard',
    at: g.at + 1,
    turn: seatIdx,
    turnCount: g.turnCount + 1,
    afterKong: true,
    deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
    paused: null,
    seats,
    deadWall,
    pending: null,
    lastAction: { id: g.at + 1, kind: 'kong', seat: seatIdx, tile },
    ...appendEvent(g, { kind: 'akong', seat: seatIdx, tile }),
  };
}

function resolveClaims(g: Game, now: number): Game {
  const pending = g.pending;
  if (!pending) return g;

  let bestSeat = -1;
  let bestChoice: ClaimChoice = 'pass';
  let bestPrio = 0;

  for (let i = 0; i < SEAT_COUNT; i++) {
    const pid = g.seats[i].pid;
    const ch = pending.choices[pid] ?? 'pass';
    const prio = choicePriority(ch, pending.from, i);
    if (prio > bestPrio) {
      bestPrio = prio;
      bestSeat = i;
      bestChoice = ch;
    }
  }

  // Nobody claimed -> all pass
  if (bestSeat === -1 || bestChoice === 'pass') {
    if (pending.robKong) {
      return completeAddedKong(g, pending.from, pending.tile, now);
    }
    const seats = g.seats.map((s, i) =>
      i === pending.from ? { ...s, discards: [...s.discards, pending.tile] } : s,
    );
    const discardPool = [...(g.discardPool ?? []), { seat: pending.from, tile: pending.tile }];
    return advanceTurnDraw({ ...g, seats, discardPool, pending: null }, (pending.from + 1) % SEAT_COUNT, now);
  }

  const claimer = g.seats[bestSeat];

  if (bestChoice === 'win') {
    const k = kindOf(pending.tile);
    const earthly =
      !pending.robKong &&
      g.turnCount === 1 &&
      pending.from === g.dealer &&
      g.seats.every((s) => s.melds.length === 0);
    const score = scoreHand(
      [...claimer.hand.map(kindOf), k],
      claimer.melds,
      {
        seatWind: seatWindOf(bestSeat, g.dealer),
        roundWind: g.roundWind,
        selfDraw: false,
        lastTile: !pending.robKong && g.wall.length === 0,
        robKong: !!pending.robKong,
        earthly,
        winTileKind: k,
      },
      MAX_FAN,
    );
    if (!score.valid) {
      // Should never occur since options were pre-validated, fallback to pass
      const seats = g.seats.map((s, i) =>
        i === pending.from ? { ...s, discards: [...s.discards, pending.tile] } : s,
      );
      return advanceTurnDraw({ ...g, seats, pending: null }, (pending.from + 1) % SEAT_COUNT, now);
    }
    const seats = g.seats.map((s, i) =>
      i === bestSeat ? { ...s, hand: sortTiles([...s.hand, pending.tile]), drawn: pending.tile } : s,
    );
    return finishHandWin({ ...g, seats }, bestSeat, pending.from, pending.tile, score, !!pending.robKong, now);
  }

  if (bestChoice === 'kong') {
    const k = kindOf(pending.tile);
    const matching = claimer.hand.filter((t) => kindOf(t) === k).slice(0, 3);
    const used = new Set(matching);
    const rep = g.deadWall[g.deadWall.length - 1];
    const deadWall = g.deadWall.slice(0, -1);
    const meld: Meld = { kind: 'kong', tiles: sortTiles([...matching, pending.tile]), from: pending.from };
    const seats = g.seats.map((s, i) =>
      i === bestSeat
        ? {
            ...s,
            hand: sortTiles([...s.hand.filter((t) => !used.has(t)), rep]),
            melds: [...s.melds, meld],
            drawn: rep,
            tenpai: false,
          }
        : { ...s, drawn: null },
    );
    return {
      ...g,
      phase: 'discard',
      at: g.at + 1,
      turn: bestSeat,
      turnCount: g.turnCount + 1,
      afterKong: true,
      deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
      paused: null,
      seats,
      deadWall,
      pending: null,
      lastAction: { id: g.at + 1, kind: 'kong', seat: bestSeat, tile: pending.tile },
      ...appendEvent(g, { kind: 'kong', seat: bestSeat, tile: pending.tile }),
    };
  }

  if (bestChoice === 'pong') {
    const k = kindOf(pending.tile);
    const matching = claimer.hand.filter((t) => kindOf(t) === k).slice(0, 2);
    const used = new Set(matching);
    const meld: Meld = { kind: 'pong', tiles: sortTiles([...matching, pending.tile]), from: pending.from };
    const seats = g.seats.map((s, i) =>
      i === bestSeat
        ? {
            ...s,
            hand: sortTiles(s.hand.filter((t) => !used.has(t))),
            melds: [...s.melds, meld],
            drawn: null,
            tenpai: false,
          }
        : { ...s, drawn: null },
    );
    return {
      ...g,
      phase: 'discard',
      at: g.at + 1,
      turn: bestSeat,
      turnCount: g.turnCount + 1,
      afterKong: false,
      deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
      paused: null,
      seats,
      pending: null,
      lastAction: { id: g.at + 1, kind: 'pong', seat: bestSeat, tile: pending.tile },
      ...appendEvent(g, { kind: 'pong', seat: bestSeat, tile: pending.tile }),
    };
  }

  // Chow
  const [a, b] = bestChoice.pair;
  const used = new Set([a, b]);
  const meld: Meld = { kind: 'chow', tiles: sortTiles([a, b, pending.tile]), from: pending.from };
  const seats = g.seats.map((s, i) =>
    i === bestSeat
      ? {
          ...s,
          hand: sortTiles(s.hand.filter((t) => !used.has(t))),
          melds: [...s.melds, meld],
          drawn: null,
          tenpai: false,
        }
      : { ...s, drawn: null },
  );
  return {
    ...g,
    phase: 'discard',
    at: g.at + 1,
    turn: bestSeat,
    turnCount: g.turnCount + 1,
    afterKong: false,
    deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
    paused: null,
    seats,
    pending: null,
    lastAction: { id: g.at + 1, kind: 'chow', seat: bestSeat, tile: pending.tile },
    ...appendEvent(g, { kind: 'chow', seat: bestSeat, tile: pending.tile }),
  };
}

/** Active player discards `tileId` during `'discard'` phase. Skips `'claim'` completely if nobody can claim. */
export function discard(g: Game, pid: string, at: number, tileId: TileId, now: number): ActionResult {
  if (g.phase !== 'discard' || g.paused !== null || at !== g.at) return { game: g, refused: true };
  const active = g.seats[g.turn];
  if (!active || active.pid !== pid || !active.hand.includes(tileId)) return { game: g, refused: true };

  const from = g.turn;
  const wasTenpai = Boolean(active.tenpai);
  const discardedSeat: SeatState = {
    ...active,
    hand: active.hand.filter((t) => t !== tileId),
    drawn: null,
  };
  const nowTenpai = computeSeatTenpai(discardedSeat, from, g.dealer, g.roundWind, g.settings.minFan);
  const updatedActive: SeatState = { ...discardedSeat, tenpai: nowTenpai };

  const seatsWithoutTile = g.seats.map((s, i) => (i === from ? updatedActive : { ...s, drawn: null }));

  const nextDiscardSeq = (g.discardSeq ?? 0) + 1;
  const lastDiscard: LastDiscard = { seq: nextDiscardSeq, seat: from, tile: tileId };

  const mid: Game = {
    ...g,
    seats: seatsWithoutTile,
    turnCount: g.turnCount + 1,
    afterKong: false,
    discardSeq: nextDiscardSeq,
    lastDiscard,
    ...(!wasTenpai && nowTenpai ? appendEvent(g, { kind: 'tenpai', seat: from }) : {}),
  };

  const options = computeClaimOptions(mid, tileId, from, false);
  const eligiblePids = Object.keys(options);

  // Zero legal claims -> skip claim phase completely (0ms) and immediately draw for next seat!
  if (eligiblePids.length === 0) {
    const seatsWithDiscard = seatsWithoutTile.map((s, i) =>
      i === from ? { ...s, discards: [...s.discards, tileId] } : s,
    );
    const discardPool = [...(g.discardPool ?? []), { seat: from, tile: tileId }];
    return {
      game: advanceTurnDraw(
        {
          ...mid,
          seats: seatsWithDiscard,
          discardPool,
          lastAction: { id: g.at + 1, kind: 'discard', seat: from, tile: tileId },
        },
        (from + 1) % SEAT_COUNT,
        now,
      ),
      refused: false,
    };
  }

  const deadline = now + claimMsFor(g.settings);
  return {
    game: {
      ...mid,
      phase: 'claim',
      at: g.at + 1,
      deadline,
      lastAction: { id: g.at + 1, kind: 'discard', seat: from, tile: tileId },
      pending: {
        tile: tileId,
        from,
        options,
        choices: {},
        deadline,
      },
    },
    refused: false,
  };
}

function validChowChoice(hand: readonly TileId[], discardTile: TileId, pair: [TileId, TileId]): boolean {
  const [a, b] = pair;
  if (a === b || !hand.includes(a) || !hand.includes(b)) return false;
  const dk = kindOf(discardTile);
  if (dk >= 27) return false;
  const ka = kindOf(a);
  const kb = kindOf(b);
  if (ka >= 27 || kb >= 27) return false;
  const suitBase = Math.floor(dk / 9) * 9;
  if (Math.floor(ka / 9) * 9 !== suitBase || Math.floor(kb / 9) * 9 !== suitBase) return false;
  const sorted = [ka, kb, dk].sort((x, y) => x - y);
  return sorted[1] === sorted[0] + 1 && sorted[2] === sorted[1] + 1;
}

/** Eligible player submits a claim choice during `'claim'` phase. */
export function claim(g: Game, pid: string, at: number, choice: ClaimChoice, now: number): ActionResult {
  if (g.phase !== 'claim' || g.paused !== null || !g.pending || at !== g.at) return { game: g, refused: true };
  const opt = g.pending.options[pid];
  if (!opt || g.pending.choices[pid] !== undefined) return { game: g, refused: true };

  const seatIdx = g.seats.findIndex((s) => s.pid === pid);
  if (seatIdx === -1) return { game: g, refused: true };

  if (choice === 'win' && !opt.win) return { game: g, refused: true };
  if (choice === 'kong' && !opt.kong) return { game: g, refused: true };
  if (choice === 'pong' && !opt.pong) return { game: g, refused: true };
  if (typeof choice === 'object') {
    if (opt.chows.length === 0 || !validChowChoice(g.seats[seatIdx].hand, g.pending.tile, choice.pair)) {
      return { game: g, refused: true };
    }
  }

  const pending: PendingClaim = {
    ...g.pending,
    choices: { ...g.pending.choices, [pid]: choice },
  };
  const next: Game = { ...g, pending };

  if (canResolveClaims(pending, next.seats)) {
    return { game: resolveClaims(next, now), refused: false };
  }
  return { game: next, refused: false };
}

/** Active player declares Mahjong on self-draw (Tsumo) during `'discard'` phase. */
export function selfWin(g: Game, pid: string, at: number, now: number): ActionResult {
  if (g.phase !== 'discard' || g.paused !== null || at !== g.at) return { game: g, refused: true };
  const active = g.seats[g.turn];
  if (!active || active.pid !== pid) return { game: g, refused: true };

  const score = checkSelfWin(g, g.turn);
  if (!score.valid) return { game: g, refused: true };

  const winTile = active.drawn ?? active.hand[active.hand.length - 1];
  return {
    game: finishHandWin(g, g.turn, undefined, winTile, score, false, now),
    refused: false,
  };
}

/** Active player declares a Concealed Kong (`ckong`) or Add-to-Pong Kong (`kong`) during `'discard'` phase. */
export function selfKong(g: Game, pid: string, at: number, kind: TileKind, now: number): ActionResult {
  if (
    g.phase !== 'discard' ||
    g.paused !== null ||
    at !== g.at ||
    g.wall.length === 0 ||
    g.deadWall.length <= DEAD_WALL - 4
  ) {
    return { game: g, refused: true };
  }
  const seatIdx = g.turn;
  const active = g.seats[seatIdx];
  if (!active || active.pid !== pid) return { game: g, refused: true };

  const matching = active.hand.filter((t) => kindOf(t) === kind);

  // Case 1: Concealed Kong (4 matching in hand)
  if (matching.length === 4) {
    const used = new Set(matching);
    const rep = g.deadWall[g.deadWall.length - 1];
    const deadWall = g.deadWall.slice(0, -1);
    const meld: Meld = { kind: 'ckong', tiles: sortTiles(matching) };
    const seats = g.seats.map((s, i) =>
      i === seatIdx
        ? {
            ...s,
            hand: sortTiles([...s.hand.filter((t) => !used.has(t)), rep]),
            melds: [...s.melds, meld],
            drawn: rep,
            tenpai: false,
          }
        : { ...s, drawn: null },
    );
    return {
      game: {
        ...g,
        phase: 'discard',
        at: g.at + 1,
        turnCount: g.turnCount + 1,
        afterKong: true,
        deadline: g.settings.turnMs > 0 ? now + g.settings.turnMs : null,
        seats,
        deadWall,
        lastAction: { id: g.at + 1, kind: 'ckong', seat: seatIdx },
        ...appendEvent(g, { kind: 'ckong', seat: seatIdx }),
      },
      refused: false,
    };
  }

  // Case 2: Add-to-Pong Kong (1 matching in hand + existing exposed pong)
  const hasPong = active.melds.some((m) => m.kind === 'pong' && kindOf(m.tiles[0]) === kind);
  if (matching.length >= 1 && hasPong) {
    const tile = matching[0];
    const seatsWithoutTile = g.seats.map((s, i) =>
      i === seatIdx ? { ...s, hand: s.hand.filter((t) => t !== tile), drawn: null } : { ...s, drawn: null },
    );
    const mid: Game = { ...g, seats: seatsWithoutTile };
    const robOptions = computeClaimOptions(mid, tile, seatIdx, true);

    if (Object.keys(robOptions).length > 0) {
      const deadline = now + claimMsFor(g.settings);
      return {
        game: {
          ...mid,
          phase: 'claim',
          at: g.at + 1,
          deadline,
          pending: {
            tile,
            from: seatIdx,
            robKong: true,
            options: robOptions,
            choices: {},
            deadline,
          },
        },
        refused: false,
      };
    }

    return { game: completeAddedKong(mid, seatIdx, tile, now), refused: false };
  }

  return { game: g, refused: true };
}

/** Advances from `'handOver'` to the next hand, or ends the match if all hands are played. */
export function nextHand(g: Game, now: number, rng: () => number = Math.random): Game {
  if (g.phase !== 'handOver') return g;
  const nextIdx = g.handIndex + 1;
  if (nextIdx >= g.settings.hands) {
    return {
      ...g,
      phase: 'over',
      at: g.at + 1,
      deadline: null,
      paused: null,
      pending: null,
    };
  }
  const nextDealer = (g.dealer + 1) % SEAT_COUNT;
  return dealHand(g, nextIdx, nextDealer, now, rng);
}

function autoDiscard(g: Game, now: number): Game {
  const s = g.seats[g.turn];
  if (!s || s.hand.length === 0) return g;
  const tile = s.drawn !== null && s.hand.includes(s.drawn) ? s.drawn : s.hand[s.hand.length - 1];
  return discard(g, s.pid, g.at, tile, now).game;
}

export function tick(g: Game, now: number, _online?: ReadonlySet<string>, rng: () => number = Math.random): Game {
  if (g.paused !== null || g.phase === 'lobby' || g.phase === 'over') return g;

  if (g.phase === 'discard') {
    const active = g.seats[g.turn];
    if (active && g.kicked.includes(active.pid)) {
      return autoDiscard(g, now);
    }
    if (g.deadline !== null && now >= g.deadline) {
      return autoDiscard(g, now);
    }
    return g;
  }

  if (g.phase === 'claim' && g.pending) {
    if (now >= g.pending.deadline) {
      return resolveClaims(g, now);
    }
    return g;
  }

  if (g.phase === 'handOver') {
    if (g.deadline !== null && now >= g.deadline) {
      return nextHand(g, now, rng);
    }
    return g;
  }

  return g;
}

/** Host / phone-leader Skip or Next button. */
export function step(g: Game, now: number, rng: () => number = Math.random): Game {
  if (g.paused !== null) return g;
  if (g.phase === 'discard') return autoDiscard(g, now);
  if (g.phase === 'claim' && g.pending) return resolveClaims(g, now);
  if (g.phase === 'handOver') return nextHand(g, now, rng);
  return g;
}

export function pause(g: Game, now: number): Game {
  if (g.phase === 'lobby' || g.phase === 'over' || g.paused !== null) return g;
  const left = g.deadline === null ? 0 : Math.max(0, g.deadline - now);
  return { ...g, paused: left, deadline: null };
}

export function resume(g: Game, now: number): Game {
  if (g.paused === null) return g;
  const untimedDiscard = g.phase === 'discard' && g.settings.turnMs === 0;
  const deadline = untimedDiscard ? null : now + Math.max(500, g.paused);
  return {
    ...g,
    paused: null,
    deadline,
    pending: g.pending && deadline !== null ? { ...g.pending, deadline } : g.pending,
  };
}

export function afterReload(g: Game, now: number): Game {
  return pause(g, now);
}

export function quiet(g: Game, now: number): Game {
  return pause(g, now);
}

export function rematch(g: Game, id: string, settings: Settings): Game {
  // Keep non-kicked players (including humans and bots), reset scores to START_SCORE.
  const players = activePlayers(g).map((p) => ({ pid: p.pid, name: p.name, score: START_SCORE }));
  return {
    ...newGame(id, g.code, settings),
    players,
  };
}

/** Helper for checking whether a seat is controlled by a bot. */
export const isSeatBot = (pid: string): boolean => isBot(pid);
