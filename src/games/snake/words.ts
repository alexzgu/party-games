// What two phones in one Snake game tell each other. The phone that opened the room plays the game
// for both and sends the whole board (small) whenever it changes; the other one sends its turns.
import type { Note } from '../../lib/room/duet.svelte';
import type { Body, Duo } from './duo';
import { COLS, MAX_QUEUE, ROWS, SPEEDS, type Dir, type Point } from './state';

export type Msg =
  | { t: 'duo'; game: Duo }
  /** Guest, on arrival: the board, please. */
  | { t: 'hi' }
  | { t: 'turn'; dir: Dir }
  | { t: 'pause' }
  /** Guest: resume, next round or play again. */
  | { t: 'go' };

const whole = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
const isDir = (x: unknown): x is Dir => x === 'up' || x === 'down' || x === 'left' || x === 'right';
const isPoint = (p: Point | null): p is Point => !!p && typeof p === 'object' && whole(p.x, COLS - 1) && whole(p.y, ROWS - 1);
const isCells = (x: unknown): x is Point[] => Array.isArray(x) && x.length <= COLS * ROWS && x.every(isPoint);
const isBody = (b: Body | null): boolean => !!b && typeof b === 'object' && isCells(b.snake) && isDir(b.dir)
  && Array.isArray(b.queue) && b.queue.length <= MAX_QUEUE && b.queue.every(isDir) && typeof b.crashed === 'boolean' && whole(b.eaten, COLS * ROWS);

function isDuo(x: unknown): x is Duo {
  const g = x as Duo | null;
  return !!g && typeof g === 'object' && (g.mode === 'together' || g.mode === 'versus')
    && !!g.settings && SPEEDS.includes(g.settings.speed) && typeof g.settings.wrap === 'boolean'
    && ['ready', 'playing', 'paused', 'round', 'over'].includes(g.phase)
    && Array.isArray(g.snakes) && g.snakes.length === 2 && g.snakes.every(isBody) && isCells(g.apples)
    && Array.isArray(g.wins) && g.wins.length === 2 && g.wins.every((n) => whole(n, 99))
    && (g.took === null || g.took === 0 || g.took === 1) && whole(g.seed, 4294967295);
}

/** A message from the other phone, or null when it is not one. */
export function read(m: Note): Msg | null {
  switch (m.t) {
    case 'hi': case 'pause': case 'go': return { t: m.t };
    case 'turn': return isDir(m.dir) ? { t: 'turn', dir: m.dir } : null;
    case 'duo': return isDuo(m.game) ? { t: 'duo', game: m.game } : null;
    default: return null;
  }
}
