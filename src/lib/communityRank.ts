// The order "For you" lists Community packs in, worked out on the phone from the whole catalog of a
// game: packs it does not have come first, the newer the higher with a lift for stars; packs that
// are mostly things it already has, and near-copies of a better listed pack, go under them; packs
// it has go last. A search (fuzzy.ts) keeps that order among equally good finds. Pure: the phone's own
// packs never leave it.
import type { LibraryPack } from './library';
import { searchScore, SLIP } from './fuzzy';
import { containment, overlap, plain, readSketch } from './packSketch';

/** Why a pack is further down: mostly things this phone has, or nearly the same as another listed pack (its name). */
export type Why = { kind: 'mine' } | { kind: 'like'; name: string };

export interface RankInput {
  packs: readonly LibraryPack[];
  owned: ReadonlySet<string>;
  /** Skipped packs: never what another one is called a copy of. */
  skipped?: (id: string) => boolean;
  /** The numbers of everything in this phone's packs of the game, built-in ones too (`itemHashes`). */
  known: ReadonlySet<number>;
}

/** A pack counts as mostly had from this share of its items. */
export const MOSTLY = 0.6;
/** Two packs are near-copies from this overlap, or when the smaller is mostly inside the other. */
export const ALIKE = 0.4;
const INSIDE = 0.75;
/** Packs with the same name need this overlap only. */
const SAME_NAME = 0.15;
/** A sketch with fewer numbers says too little. */
const FEWEST = 5;

const DAY = 86_400_000;
/** Newness in days, each doubling of the stars worth a week. */
const freshness = (p: LibraryPack): number => p.updated / DAY + 7 * Math.log2(1 + p.stars);

interface Read { pack: LibraryPack; name: string; sketch: number[] }

function alike(a: Read, b: Read): boolean {
  const sameName = a.name === b.name;
  // An older server lists no sketches: only the name is left to go by.
  if (a.sketch.length < FEWEST || b.sketch.length < FEWEST) return sameName;
  const shared = overlap(a.sketch, b.sketch);
  return shared >= ALIKE || (sameName && shared >= SAME_NAME) || containment(shared, a.pack.count, b.pack.count) >= INSIDE;
}

const mostlyKnown = (sketch: readonly number[], known: ReadonlySet<number>): boolean =>
  sketch.length >= FEWEST && sketch.filter((n) => known.has(n)).length >= MOSTLY * sketch.length;

/** The packs in "For you" order, with why some are further down. */
export function rankForYou({ packs, owned, skipped = () => false, known }: RankInput): { packs: LibraryPack[]; why: Record<string, Why> } {
  const tier = new Map<string, number>();
  const why: Record<string, Why> = {};
  const open: Read[] = [];
  for (const pack of packs) {
    if (owned.has(pack.id)) { tier.set(pack.id, 2); continue; }
    const sketch = readSketch(pack.sketch);
    if (mostlyKnown(sketch, known)) { tier.set(pack.id, 1); why[pack.id] = { kind: 'mine' }; continue; }
    open.push({ pack, name: plain(pack.name), sketch });
  }
  // The copy to keep: not skipped, more stars, then the bigger, then the newer.
  open.sort((a, b) => Number(skipped(a.pack.id)) - Number(skipped(b.pack.id)) || b.pack.stars - a.pack.stars
    || b.pack.count - a.pack.count || b.pack.updated - a.pack.updated || (a.pack.id < b.pack.id ? -1 : 1));
  const kept: Read[] = [];
  for (const p of open) {
    const like = kept.find((k) => alike(k, p));
    tier.set(p.pack.id, like ? 1 : 0);
    if (like) why[p.pack.id] = { kind: 'like', name: like.pack.name };
    else if (!skipped(p.pack.id)) kept.push(p);
  }
  const place = (p: LibraryPack) => tier.get(p.id) ?? 0;
  return {
    packs: [...packs].sort((a, b) => place(a) - place(b) || freshness(b) - freshness(a) || (a.id < b.id ? -1 : 1)),
    why,
  };
}

/** The packs a search finds, best finds first; equal finds keep the order given. An empty search finds all. */
export function searchPacks(packs: readonly LibraryPack[], query: string): LibraryPack[] {
  if (!query.trim()) return [...packs];
  const found = packs.map((pack) => ({ pack, score: matchScore(pack, query) }));
  // A name found as typed leaves out what only a slip of the keys would find.
  const least = Math.max(0, ...found.map((f) => f.score)) >= NAME * 0.75 ? NAME * SLIP : 0;
  const step = (score: number) => Math.round(score * 5);
  return found.filter((f) => f.score > least).sort((a, b) => step(b.score) - step(a.score)).map((f) => f.pack);
}

/** The packs with a word of `request` (free text) in their name first, the rest as they were. */
export function leaning(packs: readonly LibraryPack[], request: string): LibraryPack[] {
  const words = request.split(/\s+/).filter((w) => w.length > 3);
  const near = (p: LibraryPack) => words.some((w) => matchScore({ name: p.name, blurb: '' }, w) > 0);
  return [...packs.filter(near), ...packs.filter((p) => !near(p))];
}

/** What a find in the name counts, against 1 in the description. */
const NAME = 2;

/** How well a listed pack answers a search: its name counts double, its description and sharer once. */
export const matchScore = (p: Pick<LibraryPack, 'name' | 'blurb' | 'username'>, query: string): number =>
  searchScore(query, [{ text: p.name, weight: NAME }, { text: p.blurb, weight: 1 }, { text: p.username ?? '', weight: 1 }]);
