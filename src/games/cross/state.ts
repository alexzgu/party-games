// Jaywalkers: the shapes of a game and its fixed numbers. Rules live in logic.ts. Lengths are in
// cells, times in seconds; row 0 is the far bank, the last row the near one.
import type { Dir } from '../snake/state';

export type { Dir };
export type Mode = 'solo' | 'together' | 'versus';
export const MODES: readonly Mode[] = ['solo', 'together', 'versus'];

export const COLS = 9;
/** Far bank, river, middle strip, road, near bank. */
export const LANES = ['bank', 'water', 'water', 'water', 'strip', 'road', 'road', 'road', 'road', 'bank'] as const;
export const ROWS = LANES.length;
export const STRIP = LANES.indexOf('strip');

/** Solo: how many times the duck may go down. */
export const HEARTS = 3;
/** Versus: crossings to win. */
export const WIN = 5;
/** Seconds a duck stays down before it is back on its bank (Solo, Versus). */
export const DOWN_FOR = 0.9;
/** Seconds after coming back in which nothing can hurt it (it is on a safe row anyway; no shoving). */
export const SAFE_FOR = 0.6;
/** Seconds a hop is drawn over; the duck counts as landed at once. */
export const HOP = 0.11;

/** Traffic runs this much faster with every crossing, up to a limit. */
export const FASTER = 0.05;
export const FASTEST = 1.7;

/** Half a duck's width, for traffic; and how far past a log's end its feet still hold. */
export const HALF = 0.28;
export const TOES = 0.2;

export interface Thing {
  /** Where its left end is when the clock is 0. */
  at: number;
  len: number;
  /** Which of the vehicle colours it wears. */
  look: number;
}

export interface Lane {
  /** Cells a second, below 0 to the left. */
  speed: number;
  /** Things come round again after this many cells, always out of sight. */
  span: number;
  things: Thing[];
}

export interface Duck {
  /** The left edge of its cell: whole on land, anywhere on a log. */
  x: number;
  row: number;
  /** The bank it is heading for. */
  goal: 'far' | 'near';
  crossings: number;
  /** Seconds until it gets up; null while it is up. Infinity: waiting for its friend (Together). */
  down: number | null;
  safe: number;
  facing: Dir;
  /** Where its last hop began and how long ago, for drawing. */
  from: { x: number; row: number };
  hop: number;
  /** One hop pressed while another was still in the air. */
  next: Dir | null;
}

export type Phase = 'ready' | 'playing' | 'paused' | 'over';

/** What happened in a step, for sounds. */
export type Happening = 'hop' | 'cross' | 'down' | 'help' | 'shove';

export interface Game {
  mode: Mode;
  phase: Phase;
  /** By row; null for the banks and the strip. */
  lanes: (Lane | null)[];
  /** Runs faster as crossings add up; every lane's place comes from it. */
  clock: number;
  ducks: Duck[];
  hearts: number;
  /** Versus: the duck that won. */
  winner: number | null;
  happened: Happening[];
}

/** All crossings together: Solo's and Together's score. */
export const crossings = (g: Pick<Game, 'ducks'>): number => g.ducks.reduce((n, d) => n + d.crossings, 0);
