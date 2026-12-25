// A short fingerprint of what is in a pack, so two packs can be compared without their items: the
// wizard server stores one per shared pack (worker/src/libraryObject.ts) and lists it, the phone
// compares them with each other and with its own packs (communityRank.ts). Each item becomes a
// 32-bit number; a pack's sketch is its smallest distinct ones, which are a fair sample of it
// (bottom-k MinHash), so packs sharing half their items share about half their sketch. Pure.
import type { ShapeGame } from './libraryShape';

/** Numbers in a sketch, at most; a pack with fewer items has them all, so comparing it is exact. */
export const SKETCH_SIZE = 32;
/** Characters one number takes. */
const WIDTH = 7;

/** Text as compared: any case, accents, spacing and punctuation alike, without a leading "The". */
export function plain(s: string): string {
  const t = s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/^\s*the\s+(?=\S)/, '');
  return t.replace(/[^\p{L}\p{N}]/gu, '') || t.trim();
}

const str = (x: unknown): string => (typeof x === 'string' ? x : '');
const field = (x: unknown, name: string): string => (x && typeof x === 'object' ? str((x as Record<string, unknown>)[name]) : '');

/** What tells one item from another, by game; '' for one with nothing in it. */
function keysOf(game: ShapeGame, item: unknown): string[] {
  switch (game) {
    case 'dial': return [[plain(field(item, 'left')), plain(field(item, 'right'))].sort().join('|')];
    case 'gibberish': return [plain(field(item, 'answer'))];
    case 'taboo': return [plain(field(item, 'word'))];
    case 'trivia': return [plain(str(item).split('|')[1] ?? '')];
    case 'quiz': {
      const clues = (item as { clues?: unknown } | null)?.clues;
      return Array.isArray(clues) ? clues.map((c) => plain(field(c, 'answer'))) : [];
    }
    default: return [plain(str(item))];
  }
}

/** FNV-1a with a final mix, so the smallest numbers are spread evenly over the items. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The numbers of everything in a pack: its items, and the second list of a Bad Hand or Sketchy pack. */
export function itemHashes(game: ShapeGame, items: readonly unknown[], extra: Record<string, unknown> = {}): Set<number> {
  const second = game === 'hand' ? extra.answers : game === 'sketch' ? extra.ideas : undefined;
  const all = Array.isArray(second) ? [...items, ...second] : items;
  return new Set(all.flatMap((x) => keysOf(game, x)).filter((k) => k && k !== '|').map(hash));
}

/** A pack's sketch as stored and sent. */
export const sketchOf = (game: ShapeGame, items: readonly unknown[], extra: Record<string, unknown> = {}): string =>
  [...itemHashes(game, items, extra)].sort((a, b) => a - b).slice(0, SKETCH_SIZE).map((n) => n.toString(36).padStart(WIDTH, '0')).join('');

/** A sketch's numbers, smallest first; none for anything that is not one. */
export function readSketch(x: unknown): number[] {
  if (typeof x !== 'string' || x.length % WIDTH || x.length > WIDTH * SKETCH_SIZE || !/^[0-9a-z]*$/.test(x)) return [];
  return Array.from({ length: x.length / WIDTH }, (_, i) => parseInt(x.slice(i * WIDTH, (i + 1) * WIDTH), 36));
}

/** Roughly how much of two packs together is in both, 0 to 1 (0 when either has no sketch). */
export function overlap(a: readonly number[], b: readonly number[]): number {
  if (!a.length || !b.length) return 0;
  // Walk the two sorted lists for the smallest SKETCH_SIZE of both together.
  let i = 0, j = 0, seen = 0, both = 0;
  while (seen < SKETCH_SIZE && (i < a.length || j < b.length)) {
    // A full sketch says nothing about numbers past its last one.
    if ((i === a.length && a.length === SKETCH_SIZE) || (j === b.length && b.length === SKETCH_SIZE)) break;
    const x = a[i] ?? Infinity, y = b[j] ?? Infinity;
    if (x === y) { both++; i++; j++; } else if (x < y) i++; else j++;
    seen++;
  }
  return seen ? both / seen : 0;
}

/** Roughly how much of the smaller pack is in the other, 0 to 1, from their `overlap` and sizes. */
export function containment(shared: number, sizeA: number, sizeB: number): number {
  const small = Math.min(sizeA, sizeB);
  return small > 0 ? Math.min(1, (shared * (sizeA + sizeB)) / (1 + shared) / small) : 0;
}
