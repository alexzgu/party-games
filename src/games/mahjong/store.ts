// Persistence for Hong Kong Mahjong host room state and settings.
import { isCode } from '../../lib/room/code';
import { keepGameLocal, loadSavedLocal } from '../../lib/room/saved';
import { load, save } from '../../lib/storage';
import {
  clampHands,
  clampTurnSec,
  DEFAULT_SETTINGS,
  isValidHands,
  isValidTurnMs,
  MIN_FANS,
  PACES,
  SEAT_COUNT,
  type ClaimChoice,
  type ClaimOptions,
  type Game,
  type PendingClaim,
  type Phase,
  type SeatState,
  type Settings,
} from './logic';
import type { MeldKind } from './scoring';
import { TOTAL_TILES, validTileId } from './tiles';

const GAME = 'mahjong:host';
const SETTINGS = 'mahjong:settings';

const PHASES: readonly Phase[] = ['lobby', 'discard', 'claim', 'handOver', 'over'];
const MELD_KINDS: readonly MeldKind[] = ['chow', 'pong', 'kong', 'ckong'];

const oneOf = <T>(list: readonly T[], x: unknown, fallback: T): T =>
  list.includes(x as T) ? (x as T) : fallback;

const isFin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isNonNegInt = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

function validSettings(s: unknown): s is Settings {
  if (!s || typeof s !== 'object') return false;
  const cfg = s as Settings;
  return (
    isValidHands(cfg.hands) &&
    MIN_FANS.includes(cfg.minFan) &&
    isValidTurnMs(cfg.turnMs) &&
    typeof cfg.labels === 'boolean' &&
    typeof cfg.hints === 'boolean' &&
    (cfg.pace === undefined || PACES.includes(cfg.pace))
  );
}

function validClaimOptions(x: unknown): x is ClaimOptions {
  if (!x || typeof x !== 'object') return false;
  const o = x as ClaimOptions;
  if (
    typeof o.win !== 'boolean' ||
    typeof o.kong !== 'boolean' ||
    typeof o.pong !== 'boolean' ||
    (o.winFan !== undefined && !isFin(o.winFan)) ||
    !Array.isArray(o.chows)
  ) {
    return false;
  }
  return o.chows.every(
    (pair) =>
      Array.isArray(pair) &&
      pair.length === 2 &&
      validTileId(pair[0]) &&
      validTileId(pair[1]) &&
      pair[0] !== pair[1],
  );
}

function validClaimChoice(x: unknown): x is ClaimChoice {
  if (x === 'win' || x === 'kong' || x === 'pong' || x === 'pass') return true;
  if (!x || typeof x !== 'object') return false;
  const c = x as { t?: unknown; pair?: unknown };
  return (
    c.t === 'chow' &&
    Array.isArray(c.pair) &&
    c.pair.length === 2 &&
    validTileId(c.pair[0]) &&
    validTileId(c.pair[1]) &&
    c.pair[0] !== c.pair[1]
  );
}

function validPending(x: unknown): x is PendingClaim {
  if (!x || typeof x !== 'object') return false;
  const p = x as PendingClaim;
  if (
    !validTileId(p.tile) ||
    !isNonNegInt(p.from) ||
    p.from >= SEAT_COUNT ||
    (p.robKong !== undefined && typeof p.robKong !== 'boolean') ||
    !isFin(p.deadline) ||
    !p.options ||
    typeof p.options !== 'object' ||
    Array.isArray(p.options) ||
    !p.choices ||
    typeof p.choices !== 'object' ||
    Array.isArray(p.choices)
  ) {
    return false;
  }
  return (
    Object.values(p.options).every(validClaimOptions) &&
    Object.values(p.choices).every(validClaimChoice)
  );
}

function validSeat(x: unknown): x is SeatState {
  if (!x || typeof x !== 'object') return false;
  const s = x as SeatState;
  if (
    typeof s.pid !== 'string' ||
    !Array.isArray(s.hand) ||
    !Array.isArray(s.melds) ||
    !Array.isArray(s.discards) ||
    (s.drawn !== null && !validTileId(s.drawn))
  ) {
    return false;
  }
  for (const m of s.melds) {
    if (!m || typeof m !== 'object' || !MELD_KINDS.includes(m.kind) || !Array.isArray(m.tiles)) {
      return false;
    }
    const expected = m.kind === 'kong' || m.kind === 'ckong' ? 4 : 3;
    if (m.tiles.length !== expected) return false;
    if (m.from !== undefined && (!isNonNegInt(m.from) || m.from >= SEAT_COUNT)) return false;
  }
  return true;
}

export function validGame(x: unknown): Game | null {
  if (!x || typeof x !== 'object') return null;
  const g = x as Game;
  const baseOk =
    typeof g.id === 'string' &&
    typeof g.code === 'string' &&
    isCode(g.code) &&
    PHASES.includes(g.phase) &&
    isNonNegInt(g.at) &&
    isNonNegInt(g.handIndex) &&
    isNonNegInt(g.roundWind) &&
    g.roundWind < 4 &&
    isNonNegInt(g.dealer) &&
    g.dealer < SEAT_COUNT &&
    isNonNegInt(g.turn) &&
    g.turn < SEAT_COUNT &&
    isNonNegInt(g.turnCount) &&
    typeof g.afterKong === 'boolean' &&
    (g.paused === null || (isFin(g.paused) && g.paused >= 0)) &&
    (g.deadline === null || isFin(g.deadline)) &&
    validSettings(g.settings) &&
    Array.isArray(g.players) &&
    Array.isArray(g.kicked) &&
    g.kicked.every((k) => typeof k === 'string') &&
    Array.isArray(g.left) &&
    g.left.every((l) => typeof l === 'string') &&
    Array.isArray(g.seats) &&
    Array.isArray(g.wall) &&
    Array.isArray(g.deadWall) &&
    Array.isArray(g.history) &&
    (g.discardPool === undefined || Array.isArray(g.discardPool)) &&
    (g.discardSeq === undefined || isNonNegInt(g.discardSeq)) &&
    (g.lastDiscard === undefined ||
      g.lastDiscard === null ||
      (typeof g.lastDiscard === 'object' &&
        !Array.isArray(g.lastDiscard) &&
        isNonNegInt(g.lastDiscard.seq) &&
        isNonNegInt(g.lastDiscard.seat) &&
        g.lastDiscard.seat < SEAT_COUNT &&
        validTileId(g.lastDiscard.tile))) &&
    g.players.every(
      (p) => p && typeof p.pid === 'string' && typeof p.name === 'string' && isFin(p.score),
    );
  if (!baseOk) return null;

  const normalized: Game =
    g.settings.pace === undefined
      ? { ...g, settings: { ...g.settings, pace: 'normal' } }
      : g;

  if (g.phase === 'lobby') {
    return g.pending === null && g.seats.length === 0 ? normalized : null;
  }

  if (g.seats.length !== SEAT_COUNT) return null;
  if (g.phase === 'claim') {
    if (!validPending(g.pending)) return null;
  } else if (g.pending !== null) {
    return null;
  }

  const seen = new Set<number>();
  const addTile = (t: unknown): boolean => {
    if (!validTileId(t) || seen.has(t)) return false;
    seen.add(t);
    return true;
  };

  for (const t of g.wall) if (!addTile(t)) return null;
  for (const t of g.deadWall) if (!addTile(t)) return null;
  for (const s of g.seats) {
    if (!validSeat(s)) return null;
    for (const t of s.hand) if (!addTile(t)) return null;
    for (const t of s.discards) if (!addTile(t)) return null;
    for (const m of s.melds) {
      for (const t of m.tiles) if (!addTile(t)) return null;
    }
  }
  if (g.pending && !addTile(g.pending.tile)) return null;

  return seen.size === TOTAL_TILES ? normalized : null;
}

export const loadRoom = () => loadSavedLocal(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string, localPid: string | null = null): boolean =>
  keepGameLocal(GAME, g, room, localPid);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  const d = DEFAULT_SETTINGS;
  return {
    hands: typeof s.hands === 'number' && Number.isFinite(s.hands) ? clampHands(s.hands) : d.hands,
    minFan: oneOf(MIN_FANS, s.minFan, d.minFan),
    turnMs:
      typeof s.turnMs === 'number' && Number.isFinite(s.turnMs)
        ? s.turnMs <= 0
          ? 0
          : clampTurnSec(s.turnMs / 1000) * 1000
        : d.turnMs,
    labels: typeof s.labels === 'boolean' ? s.labels : d.labels,
    hints: typeof s.hints === 'boolean' ? s.hints : d.hints,
    pace: oneOf(PACES, s.pace, d.pace ?? 'normal'),
  };
}

export function saveSettings(s: Settings): void {
  save(SETTINGS, s);
}
