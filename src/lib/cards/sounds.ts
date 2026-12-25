// What a card table sounds like, made on the spot like every other sound in the app (lib/sound.ts):
// noise for card and cloth, short tones for wood, chips and metal.
import { hiss, play, sfx, type Hiss } from '../sound';

const flick = (t: number, g = 0.22): Hiss => ({ f: 3200, to: 1700, t, d: 0.045, g, q: 0.9 });
const many = (n: number, gap: number, from = 0) => Array.from({ length: n }, (_, i) => from + i * gap);

/** Each takes how loud (1: as written) and how many cards, chips or players it is about. */
export const cardSfx = {
  /** One card lifted or put back in the hand. */
  slide: (loud = 1) => hiss([{ f: 4200, to: 5600, t: 0, d: 0.035, g: 0.14 }], loud),
  shuffle: (loud = 1) => hiss([...many(12, 0.028).map((t) => flick(t, 0.12)), ...many(7, 0.075, 0.45).map((t) => flick(t, 0.2))], loud),
  draw: (loud = 1) => hiss([{ f: 1500, to: 4200, t: 0, d: 0.13, g: 0.2 }], loud),
  /** Cards put down on the cloth. */
  slap: (loud = 1, n = 1) => {
    const at = many(Math.min(n, 5), 0.055);
    hiss(at.flatMap((t) => [{ f: 1500, t, d: 0.06, g: 0.4, q: 0.7 }, { f: 260, t, d: 0.07, g: 0.5, type: 'lowpass' as const }]), loud);
    play(at.map((t) => ({ f: 150, to: 70, t, d: 0.08, g: 0.24 })), loud);
  },
  /** A knuckle on the table, twice: pass, check. */
  knock: (loud = 1) => {
    play([0, 0.13].map((t) => ({ f: 230, to: 140, t, d: 0.07, type: 'triangle' as const, g: 0.3 })), loud);
    hiss([0, 0.13].map((t) => ({ f: 700, t, d: 0.03, g: 0.18 })), loud);
  },
  /** The cards swept off the table. */
  sweep: (loud = 1) => hiss([{ f: 900, to: 2600, t: 0, d: 0.28, g: 0.16, q: 0.6 }], loud),
  /** A rare play, or a book laid down. */
  flourish: (loud = 1) => play([659, 784, 988, 1319].map((f, i) => ({ f, t: 0.12 + i * 0.06, d: 0.2, type: 'triangle' as const, g: 0.13 })), loud),
  chips: (loud = 1, n = 3) => play(many(Math.max(2, Math.min(n, 7)), 0.045).flatMap((t, i) => [{ f: 2500 + (i % 3) * 260, t, d: 0.035, type: 'triangle' as const, g: 0.12 }, { f: 4100 + (i % 2) * 300, t, d: 0.025, g: 0.05 }]), loud),
  /** Metal: a spoon off the table. */
  spoon: (loud = 1) => play([[1870, 0.13, 0.5], [3010, 0.09, 0.38], [4720, 0.05, 0.25]].map(([f, g, d]) => ({ f, t: 0, d, g })), loud),
  /** Go fish: a drop into the water. */
  plop: (loud = 1) => { play([{ f: 420, to: 1100, t: 0, d: 0.09, g: 0.2 }, { f: 620, to: 1500, t: 0.1, d: 0.07, g: 0.12 }], loud); hiss([{ f: 900, to: 400, t: 0, d: 0.16, g: 0.12 }], loud); },
  alarm: (loud = 1) => play(many(3, 0.12).flatMap((t) => [{ f: 988, t, d: 0.06, type: 'square' as const, g: 0.08 }, { f: 1319, t: t + 0.06, d: 0.06, type: 'square' as const, g: 0.08 }]), loud),
  /** Your turn. */
  turn: (loud = 1) => play([{ f: 587, t: 0, d: 0.14, type: 'triangle', g: 0.2 }, { f: 880, t: 0.12, d: 0.26, type: 'triangle', g: 0.2 }], loud),
  lose: (loud = 1) => play([{ f: 392, t: 0, d: 0.2, type: 'triangle', g: 0.14 }, { f: 330, t: 0.16, d: 0.34, type: 'triangle', g: 0.14 }], loud),
  win: () => sfx.win(),
} satisfies Record<string, (loud?: number, n?: number) => void>;

/** A sound to make: how many things it is about, and whose doing it was. */
export type Cue = { s: keyof typeof cardSfx; n?: number; by?: string };

/** Someone else's move on a player's own phone: the table's screen, or the players' own, are making noise too. */
const FAINT = 0.35;

/** Plays the sounds in order, a beat apart. `me`: whose phone it is; without `quiet` it stands for the whole table. */
export function sound(cues: readonly Cue[], me?: string, quiet = false): void {
  cues.slice(-3).forEach((c, i) => {
    const make = () => cardSfx[c.s](quiet && c.by !== undefined && c.by !== me ? FAINT : 1, c.n);
    if (i) setTimeout(make, i * 170);
    else make();
  });
}

/** The events of a view that the one before it did not have, for a table that keeps a numbered log. */
export const fresh = <E extends { n: number }>(before: { log: readonly E[] }, now: { log: readonly E[] }): E[] => {
  const last = before.log.at(-1)?.n ?? 0;
  return now.log.filter((e) => e.n > last);
};
