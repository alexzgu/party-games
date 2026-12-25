import { expect, it } from 'vitest';
import { marksFor, type Mine } from './moments';

const look = (m: Partial<Mine>): Mine => ({ seat: 'BCDF/p1', step: 1, score: 100, ...m });

it('marks a turn when it comes, and again for the next one, but not while it waits', () => {
  expect(marksFor(look({}), look({ need: true }))).toEqual({ turn: true });
  expect(marksFor(look({ need: true }), look({ need: true }))).toEqual({});
  expect(marksFor(look({ need: true }), look({ need: true, step: 2 }))).toEqual({ turn: true });
});

it('marks a move once it is in, and points won, never points lost or a new game starting at zero', () => {
  expect(marksFor(look({ need: true }), look({ done: true }))).toEqual({ sent: true });
  expect(marksFor(look({ done: true }), look({ done: true, step: 2 }))).toEqual({});
  expect(marksFor(look({}), look({ score: 350 }))).toEqual({ won: 250 });
  expect(marksFor(look({}), look({ score: 0 }))).toEqual({});
});

it('stays quiet on the first look, in another seat, and for a watcher', () => {
  const busy = look({ need: true, done: true, score: 900 });
  expect(marksFor(null, busy)).toEqual({});
  expect(marksFor(look({ seat: 'GHJK/p1' }), busy)).toEqual({});
  expect(marksFor(look({ seat: '' }), look({ ...busy, seat: '' }))).toEqual({});
});
