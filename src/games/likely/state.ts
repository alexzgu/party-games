// Most Likely To's game state on the host, and the small reads every other module shares. The
// clock is the shared room clock (lib/room/table.ts), the seats the shared ones (lib/room/seating.ts).
import * as T from '../../lib/room/table';
import { active, isActive, type Player } from '../../lib/room/seating';

export { active, isActive, type Player };
export { afterReload, left, pause, quiet, reconnecting, resume, RECONNECT_MS } from '../../lib/room/table';

export const NAME_MAX = 20;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;
/** Prompts in one game. */
export const COUNTS = [10, 15, 20] as const;
/** Seconds to vote; 0 is no limit (the host's advance button reveals). */
export const VOTE_TIMES = [15, 20, 30, 0] as const;
export const REVEAL_MS = 10_000;

export type Settings = { count: number; seconds: number; packs: string[] };
export const DEFAULT_SETTINGS: Settings = { count: 10, seconds: 20, packs: ['classic'] };

export type Phase = 'lobby' | 'vote' | 'reveal' | 'over';
export type Scored = Player & { score: number };
/** One player's votes on a prompt. */
export type Count = { pid: string; votes: number };
/**
 * A prompt's outcome, counts only: every player still in the game with the votes for them (most
 * first, seat order among equals) and the top-voted (ties share the top; none when nobody voted).
 */
export type Tally = { counts: Count[]; top: string[] };
export type Round = {
  /** The prompt's number in this game, from 1. */
  n: number; prompt: string;
  /** Each voter's latest pick (a pid); only votes from and for players still in the game count. Never sent to a phone. */
  votes: Record<string, string>;
  tally: Tally | null;
};
/** A prompt already revealed, for History: the top-voted players' names and their votes each. */
export type Past = { prompt: string; top: string[]; votes: number };
export type Game = {
  id: string; code: string; settings: Settings; phase: Phase; at: number;
  deadline: number | null; paused: number | null; frozen: number | null; quiet: number | null;
  players: Player[]; kicked: string[];
  /** Players out by their own choice ("Leave room"), among `kicked` until they come back. */
  left: string[];
  /** Points by pid; one who left keeps theirs for when they come back. */
  scores: Record<string, number>;
  /** This game's prompts, in the order asked. */
  prompts: string[];
  round: Round | null; results: Past[];
  /** The keys (`likelyKey`) of the prompts this room has asked, never their text. */
  asked: string[];
};

export const newGame = (id: string, code: string, settings: Settings): Game => ({
  id, code, settings, phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null,
  players: [], kicked: [], left: [], scores: {}, prompts: [], round: null, results: [], asked: [],
});

export const scoreOf = (g: Game, pid: string): number => Object.hasOwn(g.scores, pid) ? g.scores[pid] : 0;
export const standings = (g: Game): Scored[] =>
  active(g).map((p) => ({ ...p, score: scoreOf(g, p.pid) })).sort((a, b) => b.score - a.score);
export const canStart = (g: Game) => g.phase === 'lobby' && active(g).length >= MIN_PLAYERS;

/** A new phase; it always runs, as Would You Rather's does (the host's step is a resume). */
export const enter = (g: Game, phase: Phase, now: number, ms?: number): Game =>
  ({ ...T.enter(g, phase, now, ms), paused: null, frozen: null });
