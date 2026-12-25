// Where Sweet Tooth keeps its last mode and best scores (localStorage via lib/storage).
import { load, remove, save } from '../../lib/storage';
import { restored, type Board } from './logic';
import { MODES, newMatch, RUSH_SECONDS, type Match, type Mode } from './match';

const MODE = 'sweet:mode', BEST = 'sweet:best';

export const loadMode = (): Mode => { const m = load<unknown>(MODE, null); return MODES.find((x) => x === m) ?? 'moves'; };
export const saveMode = (m: Mode): void => save(MODE, m);

const GAME = 'sweet:game';
export interface Saved { board: Board; match: Match; seconds: number }
/** The game going on, kept through a reload; null forgets it. Rush has no count of moves to keep. */
export const saveGame = (g: Saved | null): void => (g ? save(GAME, { board: g.board, seconds: g.seconds, match: { ...g.match, left: g.match.mode === 'rush' ? [] : g.match.left } }) : remove(GAME));
export function loadGame(): Saved | null {
  const g = load<Saved | null>(GAME, null);
  const board = restored(g?.board), m = g?.match;
  if (!g || !board || !m || typeof m !== 'object' || !MODES.includes(m.mode) || m.over) return null;
  const blank = newMatch(m.mode), n = blank.scores.length;
  const whole = (l: unknown, max: number): l is number[] => Array.isArray(l) && l.length === n && l.every((x) => Number.isInteger(x) && x >= 0 && x <= max);
  if (!whole(m.scores, Infinity) || !Number.isInteger(m.turn) || m.turn < 0 || m.turn >= n) return null;
  if (m.mode !== 'rush' && (!whole(m.left, blank.left[0]) || !m.left[m.turn])) return null;
  if (m.mode === 'rush' && !(g.seconds > 0 && g.seconds <= RUSH_SECONDS)) return null;
  return { board, seconds: m.mode === 'rush' ? g.seconds : RUSH_SECONDS, match: { mode: m.mode, scores: m.scores, left: m.mode === 'rush' ? blank.left : m.left, turn: m.turn, over: false } };
}

const bests = (): Partial<Record<Mode, number>> => {
  const raw = load<Record<string, unknown> | null>(BEST, null);
  return Object.fromEntries(MODES.flatMap((m) => { const n = raw?.[m]; return Number.isInteger(n) && (n as number) > 0 ? [[m, n]] : []; }));
};
/** A duel has none. */
export const loadBest = (m: Mode): number => bests()[m] ?? 0;
export function recordBest(m: Mode, score: number): boolean {
  if (m === 'duel' || score <= loadBest(m)) return false;
  save(BEST, { ...bests(), [m]: score });
  return true;
}
