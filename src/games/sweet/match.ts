// Whose go it is, what it scored and when it is over; the board itself is in logic.ts.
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
