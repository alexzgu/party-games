// Host state. Only view.ts projects this state onto phones.
import { newDeck, type Card } from '../../lib/cards/deck';
import { active, type Player } from '../../lib/room/seating';
import * as T from '../../lib/room/table';

export { active, isActive, type Player } from '../../lib/room/seating';
export { RECONNECT_MS, left, reconnecting, quiet } from '../../lib/room/table';

export const NAME_MAX = 20;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const ROUND_CHOICES = [3, 5, 7] as const;
export const MAX_BEATS = 40;
export const RESULT_MS = 8_000;

export type Settings = { rounds: number; speed: 'normal' | 'chill' };
export const DEFAULT_SETTINGS: Settings = { rounds: 5, speed: 'normal' };
export const beatMs = (settings: Settings) => settings.speed === 'chill' ? 10_000 : 6_000;
export const grabMs = (settings: Settings) => settings.speed === 'chill' ? 7_000 : 5_000;

export type Phase = 'lobby' | 'passing' | 'grab' | 'result' | 'over';
export type Grab = { pid: string; at: number; rank: number };
export type GrabReason = 'four' | 'timeout';
export type RoundResult = {
  round: number;
  opener: string | null;
  reason: GrabReason;
  grabs: Grab[];
  losers: string[];
  hands: Record<string, Card[]>;
};

export type Game = T.Clocked & {
  id: string;
  code: string;
  settings: Settings;
  phase: Phase;
  players: Player[];
  kicked: string[];
  left: string[];
  roster: string[];
  /** Current seats clockwise, with the stock inlet first. */
  seats: string[];
  dealerIdx: number;
  round: number;
  beat: number;
  /** Changes on a redeal without advancing the scoring round. */
  deal: number;
  beatAt: number | null;
  grabAt: number | null;
  nextAt: number | null;
  hands: Record<string, Card[]>;
  picks: Record<string, Card>;
  stock: Card[];
  discard: Card[];
  seed: number;
  opener: string | null;
  reason: GrabReason | null;
  grabs: Grab[];
  score: Record<string, number>;
  misses: Record<string, number>;
  lastRound: RoundResult | null;
};

export const newGame = (id: string, code: string, settings: Settings = DEFAULT_SETTINGS): Game => ({
  id, code, settings: { speed: settings.speed, rounds: ROUND_CHOICES.some((n) => n === settings.rounds) ? settings.rounds : DEFAULT_SETTINGS.rounds },
  phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null,
  players: [], kicked: [], left: [], roster: [], seats: [], dealerIdx: -1,
  round: 0, beat: 0, deal: 0, beatAt: null, grabAt: null, nextAt: null,
  hands: {}, picks: {}, stock: newDeck(), discard: [], seed: 0,
  opener: null, reason: null, grabs: [], score: {}, misses: {}, lastRound: null,
});

export const canStart = (g: Game): boolean => g.phase === 'lobby' && active(g).length >= MIN_PLAYERS;

// Named deadlines are aliases for the shared table clock, synchronized even on resume.
export function timed(g: Game): Game {
  return {
    ...g,
    beatAt: g.phase === 'passing' ? g.deadline : null,
    grabAt: g.phase === 'grab' ? g.deadline : null,
    nextAt: g.phase === 'result' ? g.deadline : null,
  };
}

export const enter = (g: Game, phase: Phase, now: number, ms?: number): Game => timed(T.enter(g, phase, now, ms));
export const pause = T.pause<Game>;
export const resume = (g: Game, now: number): Game => g.paused === null ? g : timed(T.resume(g, now));
