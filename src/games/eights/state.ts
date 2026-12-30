// Last Card's game state on the host, and the small reads every other module shares.
import { rankOf, SUITS, type Card, type Suit } from '../../lib/cards/deck';
import { active, isActive, type Player } from '../../lib/room/seating';
import * as T from '../../lib/room/table';

export { RECONNECT_MS, left, reconnecting, pause, resume, quiet, afterReload } from '../../lib/room/table';
export { active, isActive, type Player } from '../../lib/room/seating';

export const NAME_MAX = 20;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

/** Target score options: 0 is a single hand; otherwise first player to reach the target wins. */
export const TARGETS = [0, 50, 100, 150] as const;
/** Seconds per turn; 0 is no limit (the host's Play for them button moves the turn on). */
export const TURN_TIMES = [20, 30, 45, 0] as const;
/** How long a deal's result stays up before the next deal. */
export const RESULT_MS = 10_000;
/** Events the views carry. */
export const LOG_SIZE = 10;

export type Settings = {
  /** Points to win (0 = single hand). */
  target: number;
  /** Whether action cards (2 = +2 stackable, J = Skip, Q = Reverse) are active. */
  specials: boolean;
  /** Seconds per turn (0 = no limit). */
  seconds: number;
};

export const DEFAULT_SETTINGS: Settings = { target: 100, specials: true, seconds: 30 };

/** `turn`: waiting for a player's play, draw or pass; `result`: deal score before the next deal. */
export type Phase = 'lobby' | 'turn' | 'result' | 'over';

/** Number of 52-card decks for `playerCount` players: 1 deck for 2–5, 2 decks for 6–8. */
export const decksFor = (playerCount: number): number => (playerCount >= 6 ? 2 : 1);
/** Starting hand size for `playerCount` players: 7 cards for 2–5, 5 cards for 6–8. */
export const handSizeFor = (playerCount: number): number => (playerCount >= 6 ? 5 : 7);

/** Point value of one card left in an opponent's hand: 8 = 50, A/J/Q/K = 10, 2–10 = face value. */
export function cardPoints(c: Card): number {
  const r = rankOf(c);
  if (r === 8) return 50;
  if (r === 1 || r >= 11) return 10;
  return r;
}

/** Total points of all cards in a hand. */
export const handPoints = (cards: readonly Card[]): number => cards.reduce((sum, c) => sum + cardPoints(c), 0);

/** Sorts a hand by suit then rank, with Wild 8s grouped at the right end. */
export const sortHandEights = (cards: readonly Card[]): Card[] =>
  [...cards].sort((a, b) => {
    const aw = rankOf(a) === 8 ? 1 : 0;
    const bw = rankOf(b) === 8 ? 1 : 0;
    if (aw !== bw) return aw - bw;
    return Math.floor(a / 13) - Math.floor(b / 13) || rankOf(a) - rankOf(b);
  });

export const isSuit = (x: unknown): x is Suit => typeof x === 'string' && (SUITS as readonly string[]).includes(x);

/**
 * What happened, in order; `n` counts the game's events from 1.
 */
export type NewEvent =
  | { k: 'deal'; deal: number; top: Card }
  | { k: 'play'; by: string; card: Card; suit?: Suit; stack?: number; skipped?: string; reversed?: true }
  | { k: 'draw'; by: string; count: number; penalty?: true }
  | { k: 'pass'; by: string }
  | { k: 'reshuffle' }
  | { k: 'last'; by: string }
  | { k: 'done'; by: string }
  | { k: 'gone'; by: string };
export type Event = NewEvent & { n: number };

/** A finished deal: who went out (or won a deadlock), and each player's remaining cards and points won. */
export type Result = {
  out: string;
  deadlock?: true;
  rows: { pid: string; cards: number; leftPoints: number; points: number }[];
};

export type GoneHand = { cards: number; points: number };

export type Game = T.Clocked & T.Logged<NewEvent> & {
  id: string;
  code: string;
  settings: Settings;
  phase: Phase;
  players: Player[];
  kicked: string[];
  /** Players out by their own choice ("Leave room"), among `kicked` until they come back. */
  left: string[];
  /** The game's players in seat order, fixed at the first deal; late joiners wait for the next game. */
  roster: string[];
  /** The players dealt in this deal, in seat order. */
  seats: string[];
  hands: Record<string, Card[]>;
  /** Cards & points each player held when they left/were removed mid-deal. */
  gone: Record<string, GoneHand>;
  /** Cumulative points won across deals. */
  totals: Record<string, number>;
  /** Current deal number, from 1. */
  deal: number;
  /** How many deals have been scored. */
  scored: number;
  /** Face-down draw pile (`stock[0]` is the top card). */
  stock: Card[];
  /** Face-up discard pile (`discard[discard.length - 1]` is the top card). */
  discard: Card[];
  /** Current active suit to match (may differ from top card's suit after an 8). */
  activeSuit: Suit;
  /** Play direction around `seats`: 1 = clockwise, -1 = counter-clockwise. */
  dir: 1 | -1;
  /** Whose turn it is. */
  turn: string | null;
  /** Active stacked +2 draw penalty (0 when none). */
  pendingDraw: number;
  /** True when the current player drew 1 playable card this turn and may play or pass. */
  drew: boolean;
  /** The card drawn this turn (when `drew` is true). */
  drawnCard: Card | null;
  /** Who played the top discard card (null right after the opening flip). */
  lastPlay: { by: string; card: Card; suit: Suit } | null;
  /** Consecutive passes when no cards remain to draw (breaks deadlocks). */
  stalePasses: number;
  /** Last deal's result. */
  result: Result | null;
};

export const newGame = (id: string, code: string, settings: Settings): Game => ({
  id,
  code,
  settings,
  phase: 'lobby',
  at: 0,
  deadline: null,
  paused: null,
  frozen: null,
  quiet: null,
  players: [],
  kicked: [],
  left: [],
  roster: [],
  seats: [],
  hands: {},
  gone: {},
  totals: {},
  deal: 0,
  scored: 0,
  stock: [],
  discard: [],
  activeSuit: 'spades',
  dir: 1,
  turn: null,
  pendingDraw: 0,
  drew: false,
  drawnCard: null,
  lastPlay: null,
  stalePasses: 0,
  result: null,
  log: [],
  count: 0,
});

/** Dealt in this deal and still in the game. */
export const playing = (g: Game, pid: string) => g.seats.includes(pid) && isActive(g, pid);
export const hand = (g: Game, pid: string): Card[] => g.hands[pid] ?? [];
export const total = (g: Game, pid: string) => g.totals[pid] ?? 0;
export const topDiscard = (g: Game): Card | undefined => g.discard[g.discard.length - 1];

/** Active game players ordered by highest total points (ties keep seat order). */
export const standings = (g: Game) =>
  g.roster
    .filter((pid) => isActive(g, pid))
    .map((pid) => g.players.find((p) => p.pid === pid)!)
    .sort((a, b) => total(g, b.pid) - total(g, a.pid));

export const canStart = (g: Game) => g.phase === 'lobby' && active(g).length >= MIN_PLAYERS;

export const enter = (g: Game, phase: Phase, now: number, ms?: number): Game => T.enter(g, phase, now, ms);
export const note = (g: Game, events: readonly NewEvent[]): Game => T.note(g, events, LOG_SIZE).game;
