// A tone per pad (C, E, G, C), so a pattern can be learnt by ear.
import { play } from '../../lib/sound';
import type { Pad } from './logic';

const TONES = [262, 330, 392, 523];
export const tone = (pad: Pad, secs = 0.32): void =>
  play([{ f: TONES[pad], t: 0, d: secs, type: 'triangle', g: 0.3 }, { f: TONES[pad] * 2, t: 0, d: secs * 0.7, type: 'sine', g: 0.07 }]);
