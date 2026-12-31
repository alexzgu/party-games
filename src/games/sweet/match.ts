// Whose go it is, what it scored and when it is over; the board itself is in logic.ts.
import { hint, reshuffle, type Board, type Rand, type Step } from './logic';

export const MODES = ['moves', 'rush', 'duel'] as const;
export type Mode = (typeof MODES)[number];
/** Moves to spend: alone, and each in a duel. */
export const MOVES = 25;
export const DUEL_MOVES = 10;
export const RUSH_SECONDS = 90;

export interface Match { mode: Mode; scores: number[]; /** Moves left, each. */ left: number[]; turn: number; over: boolean }

export const newMatch = (mode: Mode): Match =>
  mode === 'duel' ? { mode, scores: [0, 0], left: [DUEL_MOVES, DUEL_MOVES], turn: 0, over: false }
    : { mode, scores: [0], left: [mode === 'rush' ? Infinity : MOVES], turn: 0, over: false };

export const scored = (m: Match, points: number): Match => ({ ...m, scores: m.scores.map((s, i) => (i === m.turn ? s + points : s)) });

/** A move is done. In a duel, `four` (a special sweet made by the swap) is a free one: same player again. */
export function moved(m: Match, four: boolean): Match {
  if (m.over || (m.mode === 'duel' && four)) return m;
  const left = m.left.map((n, i) => (i === m.turn ? n - 1 : n));
  return { ...m, left, turn: m.mode === 'duel' ? 1 - m.turn : 0, over: left.every((n) => n <= 0) };
}

export const timeUp = (m: Match): Match => ({ ...m, over: true });

/** Duel, once over: the higher score, or null for a draw. */
export const winner = (m: Match): number | null => (!m.over || m.scores.length < 2 || m.scores[0] === m.scores[1] ? null : m.scores[0] > m.scores[1] ? 0 : 1);

export interface MoveOutcome {
  /** Whether the opening match created a new special sweet (free extra turn in Duel). */
  four: boolean;
  /** Board once every cascade step has settled, before any reshuffle. */
  settledBoard: Board;
  /** Final playable board (reshuffled if stuck and the match is still going). */
  board: Board;
  /** True when the settled board had no valid swaps and had to be reshuffled. */
  shuffled: boolean;
  /** Authoritative post-move match state (all cascade points applied + move spent / turn switched). */
  match: Match;
}

/**
 * Computes the complete, atomic post-move outcome for a valid swap (`steps.length > 0`) up front,
 * so persistence always writes a settled, consistent snapshot even if the page closes mid-cascade.
 */
export function resolveMove(board: Board, match: Match, steps: readonly Step[], rand: Rand = Math.random): MoveOutcome {
  const old = new Set(board.map((t) => t.id));
  const four = steps[0].left.some((t) => t && !old.has(t.id));
  let nextMatch = match;
  for (const step of steps) nextMatch = scored(nextMatch, step.points);
  nextMatch = moved(nextMatch, four);
  const settledBoard = steps.at(-1)!.board;
  const shuffled = !nextMatch.over && !hint(settledBoard);
  const finalBoard = shuffled ? reshuffle(settledBoard, rand) : settledBoard;
  return { four, settledBoard, board: finalBoard, shuffled, match: nextMatch };
}
