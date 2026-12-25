// Snake for two, on one phone or a phone each. Together: one score; a snake that crashes is gone and
// the other plays on, until it crashes too. Versus: a crash gives the other snake the round, first
// to WIN_ROUNDS. Pure like logic.ts, whose turns, steps and
// random numbers it uses.
import { emptyCells, nextRand } from './logic';
import { COLS, DELTA, FOOD_POINTS, MAX_QUEUE, MIN_STEP_MS, OPPOSITE, ROWS, START_LENGTH, STEP_DROP_MS, STEP_MS, samePoint, type Dir, type Point, type Settings } from './state';

export type DuoMode = 'together' | 'versus';
export const WIN_ROUNDS = 3;
/** Apples out at once. */
export const APPLES = 2;

export interface Body {
  /** snake[0] is the head. Empty: it crashed in Together and is off the board. */
  snake: Point[];
  dir: Dir;
  queue: Dir[];
  crashed: boolean;
  eaten: number;
}

export interface Duo {
  mode: DuoMode;
  settings: Settings;
  /** `round`: a Versus round just ended and nobody has won yet. */
  phase: 'ready' | 'playing' | 'paused' | 'round' | 'over';
  snakes: [Body, Body];
  apples: Point[];
  /** Versus: rounds won. */
  wins: [number, number];
  /** Who took the last round; null when both crashed at once. */
  took: 0 | 1 | null;
  seed: number;
}

/** Fills up the apples on cells nobody is in. */
function serve(snakes: readonly Body[], apples: readonly Point[], seed: number): { apples: Point[]; seed: number } {
  const out = [...apples];
  while (out.length < APPLES) {
    const free = emptyCells(snakes.flatMap((s) => s.snake), out);
    if (!free.length) break;
    const r = nextRand(seed);
    seed = r.seed;
    out.push(free[Math.floor(r.value * free.length)]);
  }
  return { apples: out, seed };
}

/** Two rows apart from the middle, each starting from its own side and facing the other's. */
function lineUp(): [Body, Body] {
  const body = (x: number, y: number, dir: Dir): Body => ({
    snake: Array.from({ length: START_LENGTH }, (_, i) => ({ x: x - DELTA[dir].x * i, y })), dir, queue: [], crashed: false, eaten: 0,
  });
  return [body(START_LENGTH, ROWS / 2 + 2, 'right'), body(COLS - 1 - START_LENGTH, ROWS / 2 - 3, 'left')];
}

export function newDuo(mode: DuoMode, settings: Settings, seed: number = (Math.random() * 4294967296) >>> 0, wins: [number, number] = [0, 0]): Duo {
  const snakes = lineUp();
  return { mode, settings, phase: 'ready', snakes, ...serve(snakes, [], seed), wins, took: null };
}

/** The next Versus round, scores kept. */
export const nextRound = (g: Duo): Duo => ({ ...newDuo(g.mode, g.settings, g.seed, g.wins), phase: 'playing' });

/** Apples eaten by both: Together's score. */
export const duoScore = (g: Duo): number => (g.snakes[0].eaten + g.snakes[1].eaten) * FOOD_POINTS;

/** Faster with every apple either eats, never under the speed's floor (as in Solo, at half the rate: there are two eaters). */
export const duoStepMs = (g: Duo): number => Math.max(MIN_STEP_MS[g.settings.speed], STEP_MS[g.settings.speed] - (STEP_DROP_MS * duoScore(g)) / 2);

/** Queues a turn for snake `i`, as Solo's `turn` does; the first press starts the game. */
export function duoTurn(g: Duo, i: number, next: Dir): Duo {
  if (g.phase !== 'playing' && g.phase !== 'ready') return g;
  const me = g.snakes[i];
  if (me.crashed) return g;
  const last = me.queue.at(-1) ?? me.dir;
  if (next === OPPOSITE[last]) return g;
  const queue = next === last || me.queue.length >= MAX_QUEUE ? me.queue : [...me.queue, next];
  return { ...g, phase: 'playing', snakes: g.snakes.map((s, j) => (j === i ? { ...s, queue } : s)) as [Body, Body] };
}

/** Every snake still on the board moves one cell at the same moment. */
export function duoTick(g: Duo): Duo {
  if (g.phase !== 'playing') return g;
  const plans = g.snakes.map((s) => {
    if (!s.snake.length) return null;
    const [queued, ...queue] = s.queue;
    const dir = queued ?? s.dir;
    let x = s.snake[0].x + DELTA[dir].x, y = s.snake[0].y + DELTA[dir].y;
    if (g.settings.wrap) { x = (x + COLS) % COLS; y = (y + ROWS) % ROWS; }
    const head: Point = { x, y };
    const eats = g.apples.some((a) => samePoint(a, head));
    // A tail tip moves out of its cell in the same moment, unless its snake grows.
    return { dir, queue, head, eats, out: x < 0 || y < 0 || x >= COLS || y >= ROWS, rest: eats ? s.snake : s.snake.slice(0, -1) };
  });
  const crash = plans.map((p, i) => {
    const other = plans[1 - i];
    return !!p && (p.out || (!!other && samePoint(p.head, other.head)) || plans.some((q) => q?.rest.some((c) => samePoint(c, p.head))));
  });
  const over = g.mode === 'together' && plans.every((p, i) => !p || crash[i]);
  if (over || (g.mode === 'versus' && (crash[0] || crash[1]))) {
    // The crash is shown where they were: neither moves.
    const snakes = g.snakes.map((s, i) => ({ ...s, dir: plans[i]?.dir ?? s.dir, queue: [] as Dir[], crashed: s.crashed || crash[i] })) as [Body, Body];
    if (over) return { ...g, snakes, phase: 'over', took: null };
    const took = crash[0] && crash[1] ? null : crash[0] ? 1 : 0;
    const wins = g.wins.map((n, i) => n + (took === i ? 1 : 0)) as [number, number];
    return { ...g, snakes, took, wins, phase: Math.max(...wins) >= WIN_ROUNDS ? 'over' : 'round' };
  }
  const snakes = g.snakes.map((s, i) => {
    const p = plans[i];
    if (!p) return s;
    if (crash[i]) return { ...s, snake: [], queue: [], crashed: true };
    return { ...s, snake: [p.head, ...p.rest], dir: p.dir, queue: p.queue, eaten: s.eaten + (p.eats ? 1 : 0) };
  }) as [Body, Body];
  return { ...g, snakes, ...serve(snakes, g.apples.filter((a) => !plans.some((p, i) => p && !crash[i] && samePoint(p.head, a))), g.seed) };
}
