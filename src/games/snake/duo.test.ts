import { describe, expect, it } from 'vitest';
import { APPLES, duoScore, duoStepMs, duoTick, duoTurn, newDuo, nextRound, WIN_ROUNDS, type Body, type Duo, type DuoMode } from './duo';
import { read } from './words';
import { COLS, DEFAULT_SETTINGS, ROWS, samePoint, type Dir, type Point } from './state';

const P = (x: number, y: number): Point => ({ x, y });
const body = (dir: Dir, ...snake: Point[]): Body => ({ snake, dir, queue: [], crashed: false, eaten: 0 });
const FAR = body('up', P(14, 10), P(14, 11), P(14, 12));
const duo = (a: Body, b: Body = FAR, over: Partial<Duo> = {}): Duo =>
  ({ ...newDuo('versus', DEFAULT_SETTINGS, 1), phase: 'playing', snakes: [a, b], apples: [P(0, 0), P(0, 1)], ...over });

describe('Snake for two', () => {
  it('starts both apart with apples on free cells, and the first press starts it', () => {
    for (let seed = 0; seed < 50; seed++) {
      const g = newDuo('versus', DEFAULT_SETTINGS, seed);
      const cells = [...g.snakes.flatMap((s) => s.snake), ...g.apples];
      expect(g.apples).toHaveLength(APPLES);
      expect(new Set(cells.map((c) => `${c.x},${c.y}`)).size).toBe(cells.length);
      expect(cells.every((c) => c.x >= 0 && c.y >= 0 && c.x < COLS && c.y < ROWS)).toBe(true);
    }
    const g = newDuo('versus', DEFAULT_SETTINGS, 1);
    expect(duoTurn(g, 0, 'left')).toBe(g); // straight back
    expect(duoTurn(g, 1, 'up')).toMatchObject({ phase: 'playing', snakes: [{ queue: [] }, { queue: ['up'] }] });
  });

  it('moves both at once, and an apple grows only the one that ate it', () => {
    const g = duoTick(duo(body('right', P(4, 4), P(3, 4), P(2, 4)), FAR, { apples: [P(5, 4), P(0, 0)] }));
    expect(g.snakes.map((s) => [s.snake.length, s.eaten])).toEqual([[4, 1], [3, 0]]);
    expect(g.snakes[1].snake[0]).toEqual(P(14, 9));
    expect(g.apples).toHaveLength(APPLES);
    expect(g.apples.some((a) => samePoint(a, P(5, 4)))).toBe(false);
    expect(duoStepMs(g)).toBeLessThan(duoStepMs(duo(FAR)));
  });

  it('gives the round to the one still going: a wall, itself, the other', () => {
    const other = body('down', P(5, 5), P(5, 4), P(5, 3));
    const crashes: [Body, Body][] = [
      [body('left', P(0, 5), P(1, 5), P(2, 5)), FAR],
      [body('left', P(5, 5), P(5, 6), P(4, 6), P(4, 5), P(4, 4)), FAR],
      [body('right', P(4, 4), P(3, 4), P(2, 4)), other],
    ];
    for (const [a, b] of crashes) expect(duoTick(duo(a, b))).toMatchObject({ phase: 'round', took: 1, wins: [0, 1], snakes: [{ crashed: true }, { crashed: false }] });
    // The other's tail tip moves out of the way.
    expect(duoTick(duo(body('right', P(4, 3), P(3, 3), P(2, 3)), other)).phase).toBe('playing');
  });

  it('gives nobody a round when they meet head to head, on one cell or swapping places', () => {
    const right = body('right', P(4, 4), P(3, 4), P(2, 4));
    for (const x of [5, 6]) {
      expect(duoTick(duo(right, body('left', P(x, 4), P(x + 1, 4), P(x + 2, 4))))).toMatchObject({ phase: 'round', took: null, wins: [0, 0] });
    }
  });

  it('is won at three rounds, and a new round keeps the score', () => {
    const lost = body('left', P(0, 5), P(1, 5), P(2, 5));
    const g = duoTick(duo(lost, FAR, { wins: [2, WIN_ROUNDS - 2] }));
    expect(nextRound(g)).toMatchObject({ phase: 'playing', wins: [2, WIN_ROUNDS - 1], took: null });
    expect(duoTick(duo(lost, FAR, { wins: [2, WIN_ROUNDS - 1] }))).toMatchObject({ phase: 'over', wins: [2, WIN_ROUNDS], took: 1 });
  });

  it('Together: one score, and when one crashes the other plays on until it crashes too', () => {
    const mode: DuoMode = 'together';
    const lost = { ...body('left', P(0, 5), P(1, 5), P(2, 5)), eaten: 4 };
    let g = duoTick(duo(lost, { ...FAR, eaten: 3 }, { mode }));
    expect(g).toMatchObject({ phase: 'playing', snakes: [{ crashed: true, snake: [], eaten: 4 }, { crashed: false, snake: [P(14, 9), P(14, 10), P(14, 11)] }] });
    expect(duoTurn(g, 0, 'up')).toBe(g);
    // Where the lost one was is free again.
    expect(duoTick({ ...g, snakes: [g.snakes[0], body('down', P(1, 4), P(1, 3), P(1, 2))] }).phase).toBe('playing');
    while (g.phase === 'playing') g = duoTick(g);
    expect(g.snakes[1]).toMatchObject({ crashed: true });
    expect(g.snakes[1].snake[0].y).toBe(0);
    expect([g.phase, duoScore(g), g.wins]).toEqual(['over', 7 + g.snakes[1].eaten - 3, [0, 0]]);
    // Both at once ends it at once.
    expect(duoTick(duo(lost, body('right', P(COLS - 1, 9), P(COLS - 2, 9)), { mode })).phase).toBe('over');
  });

  it('Wrap goes through the edges', () => {
    const wrapped = duoTick(duo(body('left', P(0, 5), P(1, 5), P(2, 5)), FAR, { settings: { speed: 'classic', wrap: true } }));
    expect(wrapped.snakes[0].snake[0]).toEqual(P(COLS - 1, 5));
  });

  it('reads the board from the other phone, and nothing else', () => {
    const g = duoTick(duo(body('right', P(4, 4), P(3, 4)), FAR));
    expect(read(JSON.parse(JSON.stringify({ t: 'duo', game: g })))).toEqual({ t: 'duo', game: g });
    expect(read({ t: 'turn', dir: 'up' })).toEqual({ t: 'turn', dir: 'up' });
    for (const bad of [{ t: 'turn', dir: 'sideways' }, { t: 'duo', game: null }, { t: 'duo', game: { ...g, snakes: [g.snakes[0]] } }, { t: 'duo', game: { ...g, apples: [{ x: 99, y: 0 }] } }, { t: 'x' }]) expect(read(bad)).toBeNull();
  });
});
