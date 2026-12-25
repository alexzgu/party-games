// Solo Snake: the shapes of a game and its fixed numbers. Rules live in logic.ts.

export const COLS = 16;
export const ROWS = 16;

/** Turns waiting to run, one per tick, so quick Right→Down→Left combos are never lost. */
export const MAX_QUEUE = 2;

export const START_LENGTH = 3;

/** A golden apple appears after every this many regular apples. */
export const BONUS_EVERY = 5;
/** Ticks a golden apple stays on the board. */
export const BONUS_TICKS = 28;
export const BONUS_POINTS = 3;
export const FOOD_POINTS = 1;

export type Dir = 'up' | 'down' | 'left' | 'right';
export type Speed = 'chill' | 'classic' | 'turbo';
export type Phase = 'ready' | 'playing' | 'paused' | 'over';

export const SPEEDS: readonly Speed[] = ['chill', 'classic', 'turbo'];
export const DIRS: readonly Dir[] = ['up', 'down', 'left', 'right'];

/** Starting step interval per speed, in ms. */
export const STEP_MS: Record<Speed, number> = { chill: 165, classic: 120, turbo: 85 };
/** Each regular apple eaten shortens the step by this much… */
export const STEP_DROP_MS = 1.5;
/** …down to this floor; Chill's keeps it slower than Classic starts. */
export const MIN_STEP_MS: Record<Speed, number> = { chill: 125, classic: 65, turbo: 65 };

export interface Settings {
  speed: Speed;
  /** true: leaving one edge comes back on the opposite one; false: the walls kill. */
  wrap: boolean;
}

export const DEFAULT_SETTINGS: Settings = { speed: 'classic', wrap: false };

export interface Point {
  x: number;
  y: number;
}

export interface Bonus {
  at: Point;
  /** Ticks left before it disappears. */
  left: number;
}

export interface Game {
  phase: Phase;
  settings: Settings;
  /** snake[0] is the head. */
  snake: Point[];
  /** The direction the head moved on the last tick (or will move on the first). */
  dir: Dir;
  /** Turns waiting to run, oldest first, at most MAX_QUEUE. */
  queue: Dir[];
  food: Point | null;
  bonus: Bonus | null;
  score: number;
  /** Regular apples eaten (golden ones do not count). */
  eaten: number;
  ticks: number;
  /** PRNG state: the next random number comes from here. */
  seed: number;
  /** The snake filled the whole board. */
  won: boolean;
}

export const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

export const DELTA: Record<Dir, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

export const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/** Key for best scores: one record per speed and edge rule. */
export const bestKey = (s: Settings): string => `${s.speed}:${s.wrap ? 'wrap' : 'walls'}`;
