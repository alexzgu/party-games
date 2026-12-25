import { expect, it } from 'vitest';
import { DUEL_MOVES, moved, MOVES, newMatch, scored, timeUp, winner } from './match';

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
