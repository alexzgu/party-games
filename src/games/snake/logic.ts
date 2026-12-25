// Solo Snake rules. Every function is pure: it returns a new Game and never touches the old one,
// and all randomness comes from the game's own seed, so a seed replays the same game exactly.
import {
  BONUS_EVERY,
  BONUS_POINTS,
  BONUS_TICKS,
  COLS,
  DEFAULT_SETTINGS,
  DELTA,
  FOOD_POINTS,
  MAX_QUEUE,
  MIN_STEP_MS,
  OPPOSITE,
  ROWS,
  START_LENGTH,
  STEP_DROP_MS,
  STEP_MS,
  samePoint,
  type Dir,
  type Game,
  type Point,
  type Settings,
} from './state';

/** One step of mulberry32: a number in [0, 1) and the seed for the next one. */
export function nextRand(seed: number): { value: number; seed: number } {
  const next = (seed + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, seed: next };
}

const randomSeed = (): number => (Math.floor(Math.random() * 4294967296) ^ Date.now()) >>> 0;

/** Every cell not covered by the snake or any of `also`. */
export function emptyCells(snake: readonly Point[], also: readonly (Point | null)[] = []): Point[] {
  const taken = new Set<number>();
  for (const p of snake) taken.add(p.y * COLS + p.x);
  for (const p of also) if (p) taken.add(p.y * COLS + p.x);
  const out: Point[] = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (!taken.has(y * COLS + x)) out.push({ x, y });
  return out;
}

/** A random cell from `cells` (null when there are none) and the next seed. */
function pick(cells: Point[], seed: number): { at: Point | null; seed: number } {
  if (cells.length === 0) return { at: null, seed };
  const r = nextRand(seed);
  return { at: cells[Math.floor(r.value * cells.length)], seed: r.seed };
}

export function newGame(settings: Settings = DEFAULT_SETTINGS, seed: number = randomSeed()): Game {
  const y = Math.floor(ROWS / 2);
  const headX = Math.floor((COLS + START_LENGTH) / 2) - 1;
  const snake: Point[] = Array.from({ length: START_LENGTH }, (_, i) => ({ x: headX - i, y }));
  const placed = pick(emptyCells(snake), seed >>> 0);
  return {
    phase: 'ready',
    settings: { speed: settings.speed, wrap: settings.wrap },
    snake,
    dir: 'right',
    queue: [],
    food: placed.at,
    bonus: null,
    score: 0,
    eaten: 0,
    ticks: 0,
    seed: placed.seed,
    won: false,
  };
}

export const start = (g: Game): Game => (g.phase === 'ready' ? { ...g, phase: 'playing' } : g);
export const pause = (g: Game): Game => (g.phase === 'playing' ? { ...g, phase: 'paused' } : g);
export const resume = (g: Game): Game => (g.phase === 'paused' ? { ...g, phase: 'playing' } : g);

/**
 * Queues a turn. It is checked against the last queued turn (or the current direction), so a
 * quick Up→Left while going right runs on two ticks and can never fold the snake back on itself.
 * Reversals, repeats and turns past a full queue are dropped. From 'ready', any non-reverse
 * press starts the game (pressing the current direction just starts it).
 */
export function turn(g: Game, next: Dir): Game {
  if (g.phase !== 'playing' && g.phase !== 'ready') return g;
  const last = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
  if (next === OPPOSITE[last]) return g;
  const g2 = start(g);
  if (next === last || g2.queue.length >= MAX_QUEUE) return g2;
  return { ...g2, queue: [...g2.queue, next] };
}

/** The current step interval in ms: quicker with each apple, never under its speed's MIN_STEP_MS. */
export function stepMs(g: Game): number {
  return Math.max(MIN_STEP_MS[g.settings.speed], STEP_MS[g.settings.speed] - STEP_DROP_MS * g.eaten);
}

/** Advances one grid step. Does nothing unless the game is being played. */
export function tick(g: Game): Game {
  if (g.phase !== 'playing') return g;
  const [queued, ...queue] = g.queue;
  const dir = queued ?? g.dir;
  const head = g.snake[0];
  let nx = head.x + DELTA[dir].x;
  let ny = head.y + DELTA[dir].y;
  const ticks = g.ticks + 1;

  if (g.settings.wrap) {
    nx = (nx + COLS) % COLS;
    ny = (ny + ROWS) % ROWS;
  } else if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
    return { ...g, dir, queue, ticks, phase: 'over' };
  }
  const next: Point = { x: nx, y: ny };

  const eatsFood = !!g.food && samePoint(next, g.food);
  const eatsBonus = !!g.bonus && samePoint(next, g.bonus.at);
  const grows = eatsFood || eatsBonus;

  // The tail tip moves away this tick unless the snake grows, so the head may take its cell.
  const body = grows ? g.snake : g.snake.slice(0, -1);
  if (body.some((p) => samePoint(p, next))) return { ...g, dir, queue, ticks, phase: 'over' };

  const snake = [next, ...body];
  let { score, eaten, seed, food } = g;
  let bonus = g.bonus;

  if (eatsBonus) {
    score += BONUS_POINTS;
    bonus = null;
  } else if (bonus) {
    bonus = bonus.left > 1 ? { at: bonus.at, left: bonus.left - 1 } : null;
  }

  if (eatsFood) {
    score += FOOD_POINTS;
    eaten += 1;
    food = null;
  }

  if (snake.length >= COLS * ROWS) {
    return { ...g, phase: 'over', won: true, snake, dir, queue, food: null, bonus: null, score, eaten, ticks, seed };
  }

  // A new apple whenever there is none: after eating one, or once a golden apple frees the last cell.
  if (!food) {
    const placed = pick(emptyCells(snake, [bonus?.at ?? null]), seed);
    food = placed.at;
    seed = placed.seed;
  }

  if (eatsFood && eaten % BONUS_EVERY === 0 && !bonus) {
    const placed = pick(emptyCells(snake, [food]), seed);
    seed = placed.seed;
    if (placed.at) bonus = { at: placed.at, left: BONUS_TICKS };
  }

  return { ...g, snake, dir, queue, food, bonus, score, eaten, ticks, seed };
}

/**
 * Classifies a swipe (screen pixels, +y is down) by its stronger axis.
 * Null when it is shorter than `threshold` or exactly diagonal.
 */
export function swipeDir(dx: number, dy: number, threshold = 18): Dir | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null;
  if (Math.max(ax, ay) < threshold || ax === ay) return null;
  if (ax > ay) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}
