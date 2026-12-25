import { expect, it } from 'vitest';
import * as L from './logic';
import { rescored } from './store';

it('a game saved while points still counted against you goes on with everyone at nothing', () => {
  const g = { ...L.newGame('g', 'BCDF', L.DEFAULT_SETTINGS), totals: { a: 12, b: 0 }, deal: 2, result: { out: 'b', rows: [{ pid: 'a', cards: 12, points: 24 }, { pid: 'b', cards: 0, points: 0 }] } };
  const { scoring: _, ...old } = g;
  expect(rescored(old as unknown as L.Game)).toMatchObject({ scoring: 2, totals: {}, deal: 2, result: { out: 'b', rows: [{ cards: 12, points: 0 }, { cards: 0, points: 0 }] } });
  expect(rescored(g)).toBe(g);
});
