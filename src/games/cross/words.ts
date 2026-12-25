// What two phones in one Jaywalkers game tell each other. Each phone plays its own duck and only
// reports it, so nobody's hops wait for the network; the rows come from the seed they share.
import { COLS, MODES, type Dir, type Mode } from './state';
import type { Word } from './logic';
import type { Note } from '../../lib/room/duet.svelte';

export type Msg =
  /** Guest, on arrival: the run it knows (0: none). */
  | { t: 'hi'; run: number }
  /** Host, before a run: the way to play. */
  | { t: 'mode'; mode: Mode }
  /** Host: a run starts now. */
  | { t: 'go'; run: number; seed: number; mode: Mode }
  /** One's own duck, and the sender's clock. */
  | { t: 'duck'; run: number; clock: number; duck: Word }
  /** The sender's duck hopped into the reader's. */
  | { t: 'shove'; run: number; dir: Dir }
  | { t: 'pause' } | { t: 'resume' }
  /** Guest: another run, please. */
  | { t: 'again' };

const num = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max;
const whole = (x: unknown, max: number): x is number => num(x, 0, max) && Number.isInteger(x);
const isMode = (x: unknown): x is Mode => MODES.includes(x as Mode) && x !== 'solo';
const isDir = (x: unknown): x is Dir => x === 'up' || x === 'down' || x === 'left' || x === 'right';
/** Higher than anyone gets; keeps a broken message from asking for endless rows. */
const ROW_MAX = 20_000;

/** A message from the other phone, or null when it is not one. */
export function read(m: Note): Msg | null {
  switch (m.t) {
    case 'pause': case 'resume': case 'again': return { t: m.t };
    case 'hi': return whole(m.run, 1e9) ? { t: 'hi', run: m.run } : null;
    case 'mode': return isMode(m.mode) ? { t: 'mode', mode: m.mode } : null;
    case 'go': return whole(m.run, 1e9) && whole(m.seed, 4294967295) && isMode(m.mode) ? { t: 'go', run: m.run, seed: m.seed, mode: m.mode } : null;
    case 'shove': return whole(m.run, 1e9) && isDir(m.dir) ? { t: 'shove', run: m.run, dir: m.dir } : null;
    case 'duck': {
      const d = m.duck as Partial<Word> | null;
      if (!whole(m.run, 1e9) || !num(m.clock, 0, 1e6) || !d || typeof d !== 'object') return null;
      const { x, row, top, out, facing } = d;
      if (!num(x, -2, COLS + 2) || !whole(row, ROW_MAX) || !whole(top, ROW_MAX) || !isDir(facing)) return null;
      if (out !== null && out !== 'hit' && out !== 'splash' && out !== 'behind') return null;
      return { t: 'duck', run: m.run, clock: m.clock, duck: { x, row, top, out, facing } };
    }
    default: return null;
  }
}
