import { describe, expect, it } from 'vitest';
import { nextRand } from '../snake/logic';
import { COLS, hint, newBoard, reshuffle, restored, ROWS, swap, type Board, type Rand, type Special } from './logic';

const seeded = (seed: number): Rand => () => { const r = nextRand(seed); seed = r.seed; return r.value; };

/** A board with no line anywhere (diagonal stripes of 0–2), with `put` laid over it. */
function board(put: Record<number, [kind: number, special?: Special]> = {}): Board {
  return Array.from({ length: COLS * ROWS }, (_, i) => {
    const [kind, special] = put[i] ?? [(Math.floor(i / COLS) + (i % COLS)) % 3];
    return { id: -1 - i, kind, special: special ?? null };
  });
}
const at = (r: number, c: number) => r * COLS + c;

describe('swap', () => {
  it('gives nothing when no line comes of it, or the sweets are not neighbours', () => {
    expect(swap(board({ [at(0, 0)]: [4] }), at(0, 0), at(0, 1), seeded(1))).toEqual([]);
    expect(swap(board(), at(0, 0), at(4, 4), seeded(1))).toEqual([]);
  });
  it('clears three in a row, drops what was above and fills the top', () => {
    const b = board({ [at(7, 0)]: [5], [at(7, 1)]: [5], [at(6, 2)]: [5] });
    const [step] = swap(b, at(6, 2), at(7, 2), seeded(3));
    expect(step.gone).toHaveLength(3);
    expect(step.points).toBe(30);
    expect(step.board[at(7, 0)].id).toBe(b[at(6, 0)].id);
    expect(step.board.every(Boolean)).toBe(true);
    expect(new Set(step.board.map((t) => t.id)).size).toBe(COLS * ROWS);
  });
  it('leaves a line sweet for four, a rainbow for five, a burst for a corner, where the swap was', () => {
    const four = swap(board({ [at(7, 0)]: [5], [at(7, 1)]: [5], [at(6, 2)]: [5], [at(7, 3)]: [5] }), at(6, 2), at(7, 2), seeded(3))[0];
    expect(four.left[at(7, 2)]).toMatchObject({ kind: 5, special: 'row' });
    const five = swap(board({ [at(7, 0)]: [5], [at(7, 1)]: [5], [at(6, 2)]: [5], [at(7, 3)]: [5], [at(7, 4)]: [5] }), at(6, 2), at(7, 2), seeded(3))[0];
    expect(five.left[at(7, 2)]?.special).toBe('rainbow');
    const corner = swap(board({ [at(7, 0)]: [5], [at(7, 1)]: [5], [at(7, 3)]: [5], [at(6, 2)]: [5], [at(5, 2)]: [5] }), at(7, 3), at(7, 2), seeded(3))[0];
    expect(corner.left[at(7, 2)]?.special).toBe('burst');
  });
  it('sets off specials caught in a line, and those they catch', () => {
    const b = board({ [at(7, 0)]: [5, 'col'], [at(7, 1)]: [5], [at(6, 2)]: [5], [at(3, 0)]: [4, 'row'] });
    const [step] = swap(b, at(6, 2), at(7, 2), seeded(3));
    expect(step.fired.map((f) => f.special).sort()).toEqual(['col', 'row']);
    expect(step.gone).toHaveLength(3 + (ROWS - 1) + (COLS - 1));
  });
  it('clears a whole kind with a rainbow, and everything with two', () => {
    const b = board({ [at(0, 0)]: [0, 'rainbow'] });
    const kind = b[at(0, 1)].kind;
    const [step] = swap(b, at(0, 0), at(0, 1), seeded(3));
    expect(step.gone).toHaveLength(b.filter((t) => t.kind === kind).length + 1);
    expect(swap(board({ [at(0, 0)]: [0, 'rainbow'], [at(0, 1)]: [1, 'rainbow'] }), at(0, 0), at(0, 1), seeded(3))[0].gone).toHaveLength(COLS * ROWS);
  });
  it('pays more for each fall after the first', () => {
    for (let seed = 1; seed < 200; seed++) {
      const rand = seeded(seed), b = newBoard(rand), [a, c] = hint(b)!;
      const steps = swap(b, a, c, rand);
      if (steps.length < 2) continue;
      expect(steps[1].points).toBe(steps[1].gone.length * 20);
      return;
    }
    throw new Error('no cascade in 200 boards');
  });
});

it('every hinted swap works, the board stays full and settles, over many moves', () => {
  const rand = seeded(7);
  let b = newBoard(rand);
  for (let n = 0; n < 400; n++) {
    const h = hint(b);
    if (!h) { b = reshuffle(b, rand); continue; }
    const steps = swap(b, h[0], h[1], rand);
    expect(steps.length).toBeGreaterThan(0);
    b = steps.at(-1)!.board;
    expect(b).toHaveLength(COLS * ROWS);
    expect(new Set(b.map((t) => t.id)).size).toBe(COLS * ROWS);
  }
});

it('takes back a saved board with ids of its own, and nothing broken', () => {
  const b = newBoard(seeded(4)), again = restored(JSON.parse(JSON.stringify(b)))!;
  expect(again.map((t) => t.kind)).toEqual(b.map((t) => t.kind));
  expect(new Set([...b, ...again].map((t) => t.id)).size).toBe(2 * COLS * ROWS);
  expect(restored(b.slice(1))).toBeNull();
  expect(restored(b.map((t) => ({ ...t, kind: 0 })))).toBeNull();
});

it('a stuck board is reshuffled into one with a move', () => {
  // Stripes of three kinds going down a diagonal have no move at all.
  const stuck = Array.from({ length: COLS * ROWS }, (_, i) => ({ id: i, kind: (Math.floor(i / COLS) * 2 + (i % COLS)) % 5, special: null }));
  expect(hint(stuck)).toBeNull();
  const next = reshuffle(stuck, seeded(2));
  expect(hint(next)).not.toBeNull();
});
