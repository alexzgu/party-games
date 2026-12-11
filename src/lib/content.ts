// Built-in packs (bundled JSON, precached for offline play) merged with packs players
// make or edit on the phone (saved in localStorage). An edit of a built-in replaces it in place.
import type { GameId } from '../app.config';
import { load, save, trySave } from './storage';
import { forgetShared, moveShared, stopSending } from './shareLog.svelte';
import { packWrote } from './packWrites.svelte';
import { freshId } from './splitPack';
import { described, madeFromRequest, marksOf, neutralDescription, requestIn } from './packTypes';
import type {
  BrawlPack, GibberishPack, HandPack, LikelyPack, Marks, PackMeta, QuickPack, QuizBoard,
  RatherPack, SaladPack, SketchPack, SnarkPack, SpectrumPack, TabooPack, TriviaPack, WordDeck,
} from './packTypes';

export * from './packTypes';

/**
 * The description and `about` a content save writes: `about` as stored (a save never drops or
 * changes it; a pack not saved yet brings its own), and a description made from the request
 * (`madeFromRequest`) moved into `about`, the neutral description in its place.
 */
function onPhone(game: string, was: PackMeta | undefined, item: PackMeta & { blurb?: unknown }): { blurb?: string; about?: string } {
  const about = was?.about ?? item.about;
  if (typeof item.blurb !== 'string' || !madeFromRequest(item.blurb)) return about ? { about } : {};
  const moved = about ?? (requestIn(item.blurb) || undefined);
  return { blurb: neutralDescription(game as GameId), ...(moved ? { about: moved } : {}) };
}

const wordFiles = import.meta.glob<WordDeck>('../content/forehead/*.json', { eager: true, import: 'default' });
const gibberishFiles = import.meta.glob<GibberishPack>('../content/gibberish/*.json', { eager: true, import: 'default' });
const quizFiles = import.meta.glob<QuizBoard>('../content/quiz/*.json', { eager: true, import: 'default' });
// A dial file holds one pack, or several under `packs` (the original spectra.json).
const dialFiles = import.meta.glob<SpectrumPack | { packs: SpectrumPack[] }>('../content/dial/*.json', { eager: true, import: 'default' });

const BUILTIN_DECK_ORDER = [
  'movies', 'tv', 'celebs', 'music', 'characters', 'animals', 'food', 'charades',
  'places', 'everyday', 'jobs', 'sports', 'games', 'throwback', 'internet', 'after-dark',
];

function ordered<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return items.slice().sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

const builtinDecks = ordered(Object.values(wordFiles), BUILTIN_DECK_ORDER);
const builtinGibberish = ordered(Object.values(gibberishFiles), ['classic', 'pop', 'sayings', 'after-dark']);
const builtinQuiz = ordered(Object.values(quizFiles), ['pop-culture-mix', 'totally-random-trivia', 'throwback-2000s-2010s']);
const builtinSpectra = ordered(Object.values(dialFiles).flatMap((f) => ('packs' in f ? f.packs : [f])), ['classic', 'deep', 'nerdy', 'after-dark']);

/**
 * Packs saved on this phone. A pack whose id matches a built-in is an edit of that built-in:
 * it replaces it everywhere until restored. Any other id is the player's own pack (`custom`).
 */
function customStore<T extends { id: string } & PackMeta>(key: string, builtin: T[], game: string) {
  const builtinIds = new Set(builtin.map((b) => b.id));
  // An own pack (custom: true) whose id a later built-in also uses stays the player's own,
  // under a new id, so it is never mistaken for an edit and "restored" away. Reading only shows it
  // under that id, writing nothing (it happens while pages render); `settle` stores the move.
  const clashes = (x: T) => !!x.custom && builtinIds.has(x.id);
  const renamed = (items: T[]): T[] => {
    const taken = new Set([...builtinIds, ...items.map((x) => x.id)]);
    return items.map((x) => {
      if (!clashes(x)) return x;
      const id = freshId('my-' + x.id, (t) => taken.has(t));
      taken.add(id);
      return { ...x, id };
    });
  };
  const stored = (): T[] => renamed(load<T[]>(key, []));
  /** Writes the packs (false: no room), counted (packWrites.svelte.ts) so a screen comparing with them reads them again. */
  const write = (items: T[]): boolean => {
    const ok = trySave(key, items);
    if (ok) packWrote();
    return ok;
  };
  // Runs as the app starts, before anything renders, and before each write. What the Community
  // library knows of a moved pack goes with it (shareLog.svelte.ts), so a later share updates the
  // same entry.
  function settle(): T[] {
    const items = load<T[]>(key, []);
    const moved = renamed(items);
    if (items.some(clashes)) save(key, moved);
    items.forEach((x, i) => { if (clashes(x)) moveShared(game, x.id, moved[i].id); });
    return moved;
  }
  settle();
  return {
    settle,
    /** The player's own packs (not edits of built-ins). */
    all: (): T[] => stored().filter((x) => !builtinIds.has(x.id)),
    /** Everything saved, own packs and edits, for merging over the built-ins. */
    saved: stored,
    /**
     * Saves one pack's content (`putAll`): its `shared` and `private` marks are never taken from
     * `item`; `fresh` gives the marks of a pack not saved before.
     */
    put(item: T, fresh?: (p: T) => Marks): boolean {
      return this.putAll([item], fresh);
    },
    /**
     * Saves the packs on top, in this order, in one write: all of them, or (no room: false) none.
     * Every content save goes through here, and it never changes what only this phone keeps of a
     * pack: a pack already saved keeps the `shared` and `private` marks and the `about` stored at
     * this moment, whatever the copy handed in says (it may be a stale one from another tab, or an
     * editor's copy from before a share wrote `about`); a pack not saved yet gets only the marks
     * `fresh` gives it (a pack file's Private, a split-off part's source's marks) and its own
     * `about`. The marks change only through `markShared`, `unshare` and `setPrivate`. Only the
     * player's own pack can carry them, never an edit of a built-in, and a private pack is never
     * marked shared. A description made from the request (`madeFromRequest`) is moved to `about`.
     */
    putAll(packs: readonly T[], fresh: (p: T) => Marks = () => ({})): boolean {
      const ids = new Set(packs.map((p) => p.id));
      const all = settle();
      const stored = new Map(all.map((x) => [x.id, x]));
      const items = all.filter((x) => !ids.has(x.id));
      const saved = packs.map((item) => {
        const own = !builtinIds.has(item.id);
        const added = item.added ?? (own ? new Date().toISOString() : undefined);
        const { shared: _s, private: _p, about: _a, ...rest } = item;
        const was = stored.get(item.id);
        const marks = own ? marksOf(was ?? fresh(item)) : {};
        return { ...rest, custom: own, ...(added ? { added } : {}), ...marks, ...onPhone(game, was, item) } as unknown as T;
      });
      return write([...saved, ...items]);
    },
    /**
     * Marks the player's own saved pack as shared to the Community library, in place, with the
     * description it was shared with (`blurb`) and nothing else changed (a description it had
     * before is kept as `about`, for the wizard); false when there is no such pack (deleted
     * meanwhile, or a built-in) or it was made private meanwhile.
     */
    markShared(id: string, blurb?: string): boolean {
      const items = settle();
      if (builtinIds.has(id) || !items.some((x) => x.id === id && x.private !== true)) return false;
      write(items.map((x) => (x.id === id ? { ...x, shared: true, ...(blurb === undefined ? {} : described(x, blurb)) } : x)));
      return true;
    },
    /** Takes the shared mark off the player's own saved pack, in place, Private and everything else untouched; false when there is no such pack or no room. */
    unshare(id: string): boolean {
      const items = settle();
      if (builtinIds.has(id) || !items.some((x) => x.id === id)) return false;
      return write(items.map((x) => {
        if (x.id !== id) return x;
        const { shared: _s, ...rest } = x;
        return rest as T;
      }));
    },
    /**
     * Makes the player's own saved pack private (its shared mark goes with it) or not, in place and
     * with nothing else changed; false when there is no such pack or no room to write. Once it is
     * saved private, any upload of it on its way is aborted (`stopSending`), whatever started it.
     */
    setPrivate(id: string, on: boolean): boolean {
      const items = settle();
      if (builtinIds.has(id) || !items.some((x) => x.id === id)) return false;
      const ok = write(items.map((x) => {
        if (x.id !== id) return x;
        const { shared: _s, private: _p, ...rest } = x;
        return (on ? { ...rest, private: true } : rest) as T;
      }));
      if (ok && on) stopSending(game, id);
      return ok;
    },
    remove(id: string) {
      // A pack that could not be deleted (no room to write) keeps its share record.
      if (write(settle().filter((x) => x.id !== id))) forgetShared(game, id);
    },
    isBuiltin: (id: string) => builtinIds.has(id),
    /** The built-in packs as shipped. */
    builtins: (): readonly T[] => builtin,
    /** Every pack name in use for this game: the built-ins' and the packs saved here. */
    names: (): string[] => [...builtin, ...stored()].map((x) => String((x as { name?: unknown }).name ?? '')),
    /** True when a built-in pack has been edited on this phone. */
    isEdited: (id: string) => builtinIds.has(id) && stored().some((x) => x.id === id),
    /** The pack as shipped, for "Restore original". */
    original: (id: string): T | undefined => builtin.find((b) => b.id === id),
    /** Drops this phone's edit of a built-in pack. */
    restore(id: string) {
      if (builtinIds.has(id)) write(settle().filter((x) => x.id !== id));
    },
  };
}

function merged<T extends { id: string }>(saved: T[], builtin: T[]): T[] {
  const byId = new Map(saved.map((c) => [c.id, c]));
  const own = saved.filter((c) => !builtin.some((b) => b.id === c.id));
  return [...own, ...builtin.map((b) => byId.get(b.id) ?? b)];
}

export const customDecks = customStore<WordDeck>('custom:decks', builtinDecks, 'forehead');
export const customSpectra = customStore<SpectrumPack>('custom:spectra', builtinSpectra, 'dial');
export const customGibberish = customStore<GibberishPack>('custom:gibberish', builtinGibberish, 'gibberish');
export const customQuiz = customStore<QuizBoard>('custom:quiz', builtinQuiz, 'quiz');

/** Every pack: the player's own first, then built-ins (edited versions where edited), in order. */
export const wordDecks = (): WordDeck[] => merged(customDecks.saved(), builtinDecks);
export const spectrumPacks = (): SpectrumPack[] => merged(customSpectra.saved(), builtinSpectra);
export const gibberishPacks = (): GibberishPack[] => merged(customGibberish.saved(), builtinGibberish);
export const quizBoards = (): QuizBoard[] => merged(customQuiz.saved(), builtinQuiz);

const stores = { decks: customDecks, spectra: customSpectra, gibberish: customGibberish, quiz: customQuiz };

export function isBuiltin(id: string, kind: keyof typeof stores): boolean {
  return stores[kind].isBuiltin(id);
}

const tabooFiles = import.meta.glob<TabooPack>('../content/taboo/*.json', { eager: true, import: 'default' });
const builtinTaboo = ordered(Object.values(tabooFiles), ['classic', 'pop-culture', 'after-dark']);
export const customTaboo = customStore<TabooPack>('custom:taboo', builtinTaboo, 'taboo');
export const tabooPacks = (): TabooPack[] => merged(customTaboo.saved(), builtinTaboo);

const quickFiles = import.meta.glob<QuickPack>('../content/quick/*.json', { eager: true, import: 'default' });
const builtinQuick = ordered(Object.values(quickFiles), ['classic', 'pop-culture', 'after-dark']);
export const customQuick = customStore<QuickPack>('custom:quick', builtinQuick, 'quick');
export const quickPacks = (): QuickPack[] => merged(customQuick.saved(), builtinQuick);

const snarkFiles = import.meta.glob<SnarkPack>('../content/snark/*.json', { eager: true, import: 'default' });
const builtinSnark = ordered(Object.values(snarkFiles), ['classic', 'after-dark']);
export const customSnark = customStore<SnarkPack>('custom:snark', builtinSnark, 'snark');
export const snarkPacks = (): SnarkPack[] => merged(customSnark.saved(), builtinSnark);

const saladFiles = import.meta.glob<SaladPack>('../content/salad/*.json', { eager: true, import: 'default' });
const builtinSalad = ordered(Object.values(saladFiles), ['classic']);
export const saladPacks = (): SaladPack[] => builtinSalad.slice();

const brawlFiles = import.meta.glob<BrawlPack>('../content/brawl/*.json', { eager: true, import: 'default' });
const builtinBrawl = ordered(Object.values(brawlFiles), ['classic', 'after-dark']);
export const customBrawl = customStore<BrawlPack>('custom:brawl', builtinBrawl, 'brawl');
export const brawlPacks = (): BrawlPack[] => merged(customBrawl.saved(), builtinBrawl);

const sketchFiles = import.meta.glob<SketchPack>('../content/sketch/*.json', { eager: true, import: 'default' });
const builtinSketch = ordered(Object.values(sketchFiles), ['classic', 'after-dark']);
export const customSketch = customStore<SketchPack>('custom:sketch', builtinSketch, 'sketch');
export const sketchPacks = (): SketchPack[] => merged(customSketch.saved(), builtinSketch);

const handFiles = import.meta.glob<HandPack>('../content/hand/*.json', { eager: true, import: 'default' });
const builtinHand = ordered(Object.values(handFiles), ['classic', 'after-dark']);
export const customHand = customStore<HandPack>('custom:hand', builtinHand, 'hand');
export const handPacks = (): HandPack[] => merged(customHand.saved(), builtinHand);

const ratherFiles = import.meta.glob<RatherPack>('../content/rather/*.json', { eager: true, import: 'default' });
const builtinRather = ordered(Object.values(ratherFiles), ['classic', 'after-dark']);
export const customRather = customStore<RatherPack>('custom:rather', builtinRather, 'rather');
export const ratherPacks = (): RatherPack[] => merged(customRather.saved(), builtinRather);

const likelyFiles = import.meta.glob<LikelyPack>('../content/likely/*.json', { eager: true, import: 'default' });
const builtinLikely = ordered(Object.values(likelyFiles), ['classic', 'after-dark']);
export const customLikely = customStore<LikelyPack>('custom:likely', builtinLikely, 'likely');
export const likelyPacks = (): LikelyPack[] => merged(customLikely.saved(), builtinLikely);

const triviaFiles = import.meta.glob<TriviaPack>('../content/trivia/*.json', { eager: true, import: 'default' });
const builtinTrivia = ordered(Object.values(triviaFiles), ['classic']);
export const customTrivia = customStore<TriviaPack>('custom:trivia', builtinTrivia, 'trivia');
export const triviaPacks = (): TriviaPack[] => merged(customTrivia.saved(), builtinTrivia);
