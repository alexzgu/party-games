import { expect, it } from 'vitest';
import { hint, newBoard, restored, swap } from './logic';
import { DUEL_MOVES, moved, MOVES, newMatch, resolveMove, scored, timeUp, winner } from './match';

it('alone, ends when the moves run out', () => {
  let m = newMatch('moves');
  for (let i = 0; i < MOVES; i++) { expect(m.over).toBe(false); m = moved(scored(m, 30), i === 3); }
  expect(m).toMatchObject({ over: true, scores: [30 * MOVES], left: [0] });
});

it('against the clock, only time ends it', () => {
  let m = newMatch('rush');
  for (let i = 0; i < 200; i++) m = moved(m, false);
  expect(m.over).toBe(false);
  expect(timeUp(m).over).toBe(true);
});

it('in a duel, turns alternate, four in a row goes again for free, and the higher score wins', () => {
  let m = moved(scored(newMatch('duel'), 40), true);
  expect(m).toMatchObject({ turn: 0, left: [DUEL_MOVES, DUEL_MOVES] });
  for (let i = 0; i < DUEL_MOVES * 2; i++) { expect(m.turn).toBe(i % 2); expect(winner(m)).toBeNull(); m = moved(scored(m, 30), false); }
  expect(m).toMatchObject({ over: true, left: [0, 0] });
  expect(winner(m)).toBe(0);
  expect(winner({ ...m, scores: [50, 50] })).toBeNull();
});

it('resolveMove computes full cascade points, move deduction, and a valid settled board atomically', () => {
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const board = newBoard(rand);
  const pair = hint(board)!;
  const steps = swap(board, pair[0], pair[1], rand);
  expect(steps.length).toBeGreaterThan(0);

  const start = newMatch('moves');
  const outcome = resolveMove(board, start, steps, rand);
  const totalPoints = steps.reduce((sum, s) => sum + s.points, 0);

  expect(outcome.match.scores).toEqual([totalPoints]);
  expect(outcome.match.left).toEqual([MOVES - 1]);
  expect(outcome.match.over).toBe(false);
  // Persisting outcome.board immediately always yields a settled, reloadable board with a playable move.
  expect(restored(outcome.board)).not.toBeNull();
  expect(hint(outcome.board)).not.toBeNull();

  // In Duel, creating a special grants a free turn (turn and left unchanged); otherwise turn switches.
  const duel = newMatch('duel');
  const duelOutcome = resolveMove(board, duel, steps, rand);
  expect(duelOutcome.match.scores).toEqual([totalPoints, 0]);
  if (duelOutcome.four) {
    expect(duelOutcome.match.turn).toBe(0);
    expect(duelOutcome.match.left).toEqual([DUEL_MOVES, DUEL_MOVES]);
  } else {
    expect(duelOutcome.match.turn).toBe(1);
    expect(duelOutcome.match.left).toEqual([DUEL_MOVES - 1, DUEL_MOVES]);
  }
});
