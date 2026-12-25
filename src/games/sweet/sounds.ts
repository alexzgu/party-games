// Sweet Tooth's sounds: each fall in a chain pops a note higher, and specials whoosh.
import { hiss, play } from '../../lib/sound';
import type { Special } from './logic';

const SCALE = [523, 587, 659, 784, 880, 1047, 1175, 1319];
export const pop = (chain: number): void => {
  const f = SCALE[Math.min(chain, SCALE.length - 1)];
  play([{ f, t: 0, d: 0.12, type: 'triangle', g: 0.2 }, { f: f * 1.5, t: 0.05, d: 0.16, type: 'sine', g: 0.12 }]);
};
export const whoosh = (special: Special): void =>
  special === 'rainbow' ? play([0, 1, 2, 3, 4, 5].map((i) => ({ f: SCALE[i], t: i * 0.045, d: 0.2, type: 'sine' as const, g: 0.12 })))
    : hiss([{ f: special === 'burst' ? 300 : 900, to: special === 'burst' ? 120 : 3200, t: 0, d: 0.28, g: 0.35 }]);
export const slide = (): void => hiss([{ f: 1400, to: 2200, t: 0, d: 0.08, g: 0.1 }]);
export const nope = (): void => play([{ f: 220, t: 0, d: 0.1, type: 'triangle', g: 0.14 }, { f: 185, t: 0.09, d: 0.13, type: 'triangle', g: 0.14 }]);
