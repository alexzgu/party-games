import { describe, expect, it } from 'vitest';
import { cardOf, type Card, type Suit } from '../../lib/cards/deck';
import { nextRand } from '../snake/logic';
import { best, canFinish, finishStep, hint, move, newGame, turnStock, valid, won, type Column, type Game } from './logic';

const seeded = (seed: number) => () => { const r = nextRand(seed); seed = r.seed; return r.value; };
const c = (rank: number, suit: Suit): Card => cardOf(rank, suit);
const game = (g: Partial<Game> & { cols?: Partial<Column>[] }): Game => {
  const { cols = [], ...rest } = g;
  return { draw: 1, stock: [], waste: [], home: [0, 0, 0, 0], moves: 0, columns: Array.from({ length: 7 }, (_, i) => ({ down: [], up: [], ...cols[i] })), ...rest };
};

it('deals one to seven cards, the last of each face up, and 24 to the stock', () => {
  const g = newGame(1, seeded(1));
  expect(g.columns.map((x) => [x.down.length, x.up.length])).toEqual([0, 1, 2, 3, 4, 5, 6].map((n) => [n, 1]));
  expect(g.stock).toHaveLength(24);
  expect(valid(g)).toBe(g);
});

describe('the stock', () => {
  it('turns three at a time and comes back in the same order', () => {
    let g: Game = newGame(3, seeded(2));
    const first = g.stock;
    g = turnStock(g)!;
    expect(g.waste).toEqual(first.slice(-3).reverse());
    while (g.stock.length) g = turnStock(g)!;
    expect(turnStock(g)).toMatchObject({ stock: first, waste: [] });
  });
  it('does nothing when there are no cards left in it', () => expect(turnStock(game({}))).toBeNull());
});

describe('moves', () => {
  it('go down by one in the other colour, with everything on top, and turn over the card beneath', () => {
    const g = game({ cols: [{ down: [c(2, 'clubs')], up: [c(9, 'hearts'), c(8, 'spades')] }, { up: [c(10, 'spades')] }, { up: [c(10, 'diamonds')] }] });
    expect(move(g, c(9, 'hearts'), 2)).toBeNull();
    const next = move(g, c(9, 'hearts'), 1)!;
    expect(next.columns[1].up).toEqual([c(10, 'spades'), c(9, 'hearts'), c(8, 'spades')]);
    expect(next.columns[0]).toEqual({ down: [], up: [c(2, 'clubs')] });
    expect(next.moves).toBe(1);
  });
  it('only a king takes an empty column', () => {
    const g = game({ waste: [c(12, 'hearts')], cols: [{ up: [c(13, 'spades')] }] });
    expect(move(g, c(12, 'hearts'), 1)).toBeNull();
    expect(move(g, c(13, 'spades'), 1)).not.toBeNull();
    expect(best(g, c(13, 'spades'))).toBeNull(); // from one empty column to another gains nothing
  });
  it('home goes up from the ace by suit, one card at a time, and can come back', () => {
    const g = game({ home: [1, 0, 0, 0], waste: [c(2, 'spades')], cols: [{ up: [c(3, 'hearts')] }] });
    expect(move(g, c(3, 'hearts'), 'home')).toBeNull();
    const next = move(g, c(2, 'spades'), 'home')!;
    expect(next.home).toEqual([2, 0, 0, 0]);
    expect(move(next, c(2, 'spades'), 0)).toMatchObject({ home: [1, 0, 0, 0] });
  });
  it('a tap prefers home, then a card, then an empty column', () => {
    const g = game({ home: [0, 0, 0, 0], waste: [c(1, 'spades')], cols: [{ up: [c(2, 'hearts')] }] });
    expect(best(g, c(1, 'spades'))).toBe('home');
    expect(best(game({ waste: [c(13, 'clubs')], cols: [{ up: [c(2, 'hearts')] }] }), c(13, 'clubs'))).toBe(1);
  });
});

describe('hints', () => {
  it('point at the stock when something in it helps, and say so when nothing does', () => {
    const cols = [{ down: [c(1, 'clubs')], up: [c(6, 'hearts')] }];
    expect(hint(game({ stock: [c(9, 'clubs'), c(5, 'spades')], cols }))).toBe('stock');
    expect(hint(game({ stock: [c(9, 'clubs')], cols }))).toBeNull();
  });
  it('are always moves the rules allow, over whole games', () => {
    let wins = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let g = newGame(1, seeded(seed));
      for (let n = 0; n < 600 && !won(g); n++) {
        const h = hint(g);
        if (!h) break;
        const next: Game | null = h === 'stock' ? turnStock(g) : move(g, h.card, h.to);
        expect(next).not.toBeNull();
        g = next!;
        expect(valid(g)).toBe(g);
      }
      if (won(g)) wins++;
    }
    expect(wins).toBeGreaterThan(5);
  });
});

it('with nothing face down, the rest plays itself to the end', () => {
  const red = (r: number) => c(r, r % 2 ? 'hearts' : 'spades'), black = (r: number) => c(r, r % 2 ? 'spades' : 'hearts');
  const run = (f: (r: number) => Card) => Array.from({ length: 13 }, (_, i) => f(13 - i));
  const rest = Array.from({ length: 13 }, (_, i) => [c(i + 1, 'clubs'), c(13 - i, 'diamonds')]).flat();
  let g: Game = game({ stock: rest, cols: [{ up: run(red) }, { up: run(black) }] });
  expect(valid(g)).toBe(g);
  expect(canFinish(g)).toBe(true);
  for (let n = 0; n < 1000 && !won(g); n++) g = finishStep(g)!;
  expect(won(g)).toBe(true);
  expect(canFinish(g)).toBe(false);
});

it('turns away a saved game with cards missing or twice', () => {
  const g = newGame(1, seeded(3));
  expect(valid({ ...g, stock: g.stock.slice(1) })).toBeNull();
  expect(valid({ ...g, stock: [...g.stock.slice(1), g.stock[1]] })).toBeNull();
  expect(valid(null)).toBeNull();
});
