// Texas Hold'em state on the host, and shared constants/reads.
import type { Card } from '../../lib/cards/deck';
import { active, isActive, type Player } from '../../lib/room/seating';
import * as T from '../../lib/room/table';

export { RECONNECT_MS, left, reconnecting, pause, resume, quiet, afterReload } from '../../lib/room/table';
export { active, isActive, type Player } from '../../lib/room/seating';

export const NAME_MAX = 20;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const STACK_CHOICES = [500, 1000, 2000] as const;
export const BLIND_CHOICES = [5, 10, 25] as const;
export const TURN_TIMES = [20, 30, 45, 0] as const;
export const SHOWDOWN_MS = 10_000;
export const LOG_SIZE = 8;

/** Hands between one rise of the blinds and the next; 0: they stay as they start. */
export const RISE_CHOICES = [0, 5, 10] as const;
/** `rise`: absent (a game saved before it) as 0. */
export type Settings = { chips: number; blind: number; seconds: number; rise?: number };
export const DEFAULT_SETTINGS: Settings = { chips: 1000, blind: 10, seconds: 30, rise: 5 };
/** The small blind in hand `hand` (from 1): it doubles every `rise` hands, so a full table comes to an end. */
export const blindAt = ({ blind, rise = 0 }: Settings, hand: number): number =>
  rise > 0 ? blind * 2 ** Math.floor(Math.max(0, hand - 1) / rise) : blind;

export type Phase = 'lobby' | 'bet' | 'showdown' | 'over';
export type Street = 'preflop' | 'flop' | 'turn' | 'river';

export type NewEvent =
  | { k: 'hand'; hand: number }
  | { k: 'blinds'; sb: string; bb: string; amount: number }
  | { k: 'fold'; by: string }
  | { k: 'check'; by: string }
  | { k: 'call'; by: string; amount: number }
  | { k: 'raise'; by: string; to: number; allin?: true }
  | { k: 'street'; street: Street }
  | { k: 'win'; winners: { pid: string; amount: number; label: string }[] }
  | { k: 'gone'; by: string };
export type Event = NewEvent & { n: number };

export interface ShowdownRow {
  pid: string;
  won: number;
  label: string;
  /** Revealed hole cards (only for players who reached showdown, never for fold-wins). */
  cards?: [Card, Card];
}

export interface Showdown {
  pot: number;
  byFold: boolean;
  rows: ShowdownRow[];
}

export type Game = T.Clocked & T.Logged<NewEvent> & {
  id: string;
  code: string;
  settings: Settings;
  phase: Phase;
  players: Player[];
  kicked: string[];
  left: string[];
  /** Seats in clockwise order, fixed at game start. */
  roster: string[];
  /** Players dealt into the current hand (clockwise order). */
  seats: string[];
  /** Remaining chip stacks by pid. */
  chips: Record<string, number>;
  /** Hand counter, from 1. */
  handNum: number;
  /** Index into `roster` of the current dealer button. */
  dealerIdx: number;
  /** Current betting street. */
  street: Street;
  /** Community cards face-up on the board (0, 3, 4, or 5). */
  board: Card[];
  /** Remaining undealt deck (never sent in any view). */
  deck: Card[];
  /** Private 2-card hole hands by pid. */
  holes: Record<string, [Card, Card]>;
  /** Current street bets by pid. */
  bets: Record<string, number>;
  /** Total chips committed by each pid across the entire hand (for side pots). */
  contrib: Record<string, number>;
  /** Players who folded this hand. */
  folded: string[];
  /** Players who have acted on the current street since the last full raise. */
  acted: string[];
  /** Current street bet to match. */
  currentBet: number;
  /** Minimum raise increment on this street (starts at big blind). */
  minRaise: number;
  /** Whose turn it is to act in `'bet'`, or null. */
  turn: string | null;
  /** Showdown summary for the hand that just finished. */
  showdown: Showdown | null;
};

export const newGame = (id: string, code: string, settings: Settings): Game => ({
  id, code, settings, phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null,
  players: [], kicked: [], left: [], roster: [], seats: [], chips: {}, handNum: 0, dealerIdx: -1,
  street: 'preflop', board: [], deck: [], holes: {}, bets: {}, contrib: {}, folded: [], acted: [],
  currentBet: 0, minRaise: settings.blind * 2, turn: null, showdown: null, log: [], count: 0,
});

export const stack = (g: Game, pid: string): number => g.chips[pid] ?? 0;
export const potTotal = (g: Game): number => Object.values(g.contrib).reduce((a, b) => a + b, 0);
export const canStart = (g: Game): boolean => g.phase === 'lobby' && active(g).length >= MIN_PLAYERS;

/** Active players ranked by chips descending (ties keep seat order). */
export const standings = (g: Game): Player[] =>
  g.roster
    .filter((pid) => isActive(g, pid))
    .map((pid) => g.players.find((p) => p.pid === pid)!)
    .sort((a, b) => stack(g, b.pid) - stack(g, a.pid));

export const enter = (g: Game, phase: Phase, now: number, ms?: number): Game => T.enter(g, phase, now, ms);
export const note = (g: Game, events: readonly NewEvent[]): Game => T.note(g, events, LOG_SIZE).game;
