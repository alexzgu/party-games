// A wooden tock per hit, higher as the rally goes on.
import { hiss, play } from '../../lib/sound';

export const hit = (rally: number): void => {
  const f = 330 * 2 ** (Math.min(rally, 24) / 12);
  play([{ f, to: f * 0.8, t: 0, d: 0.07, type: 'triangle', g: 0.32 }]);
  hiss([{ f: 1800, t: 0, d: 0.025, g: 0.2 }]);
};
export const wall = (): void => play([{ f: 210, t: 0, d: 0.05, type: 'triangle', g: 0.14 }]);
