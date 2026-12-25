// Jaywalkers: the shapes of a game and its fixed numbers. Rules live in logic.ts. Lengths are in
// cells, times in seconds. Rows count upwards without end from 0, where the ducks set out.
import type { Dir } from '../snake/state';

export type { Dir };
export type Mode = 'solo' | 'together' | 'versus';
export const MODES: readonly Mode[] = ['solo', 'together', 'versus'];

export const COLS = 9;
/** Rows on screen. */
export const VIEW = 10;
/** Where the screen's bottom edge starts: a little grass shows behind the ducks. */
export const CAM = -2;
/** Seconds a hop is drawn over; the duck counts as landed at once. */
export const HOP = 0.11;
/** Rows between two little fanfares. */
export const MILE = 25;

/** Things run this much faster with every row, up to a limit. */
export const FASTER = 0.008;
export const FASTEST = 2.4;
/** Rows a second the screen climbs by itself: at the start, and at the most. */
export const CREEP = 0.28;
export const CREEP_MOST = 0.9;
/** The screen starts climbing with the first hop, or by itself after this many seconds. */
export const CREEP_AFTER = 3;

/** Half a duck's width, for traffic; and how far past a log's end its feet still hold. */
export const HALF = 0.28;
export const TOES = 0.2;
/** Seconds a crossing's lamp blinks before its train shows. */
export const WARN = 1.3;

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
  /** How far left of the board they come round: at least as long as the longest. */
  margin: number;
  things: Thing[];
}

export type Kind = 'grass' | 'road' | 'water' | 'rail';
export interface Row {
  kind: Kind;
  /** What moves along it; null on grass. */
  lane: Lane | null;
  /** Columns nobody can stand in (grass). */
  bushes: number[];
}

/** Why a duck is out: hit, in the water, or left behind by the screen. */
export type Out = 'hit' | 'splash' | 'behind';

export interface Duck {
  /** The left edge of its cell: whole on land, anywhere on a log. */
  x: number;
  row: number;
  /** The highest row it has reached: its score. */
  top: number;
  out: Out | null;
  facing: Dir;
  /** Where its last hop began and how long ago, for drawing. */
  from: { x: number; row: number };
  hop: number;
  /** One hop pressed while another was still in the air. */
  next: Dir | null;
}

export type Phase = 'ready' | 'playing' | 'paused' | 'over';

/** What happened in a step, for sounds. */
export type Happening = 'hop' | 'mile' | 'out' | 'shove';

export interface Game {
  mode: Mode;
  phase: Phase;
  /** The rows made so far, from 0 up; `makeRows` adds more from `made`. */
  rows: Row[];
  made: Made;
  clock: number;
  /** The row at the screen's bottom edge. */
  cam: number;
  ducks: Duck[];
  /** With a phone each: the duck played here (the other one's phone says where that is). Null: all are. */
  mine: number | null;
  /** Versus, when over: the duck that got higher; null is a draw. */
  winner: number | null;
  happened: Happening[];
}

/** Where the making of rows stands: the random seed, which way the last lane ran, and the kind of the last stretch. */
export interface Made { seed: number; way: 1 | -1; last: Kind }

/** Rows climbed by everyone: Solo's and Together's score. */
export const climbed = (g: Pick<Game, 'ducks'>): number => g.ducks.reduce((n, d) => n + d.top, 0);
