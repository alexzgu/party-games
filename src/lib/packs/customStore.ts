import type { GameId } from '../../app.config';
import { load, save, trySave } from '../storage';
import { forgetShared, moveShared, stopSending } from '../shareLog.svelte';
import { packWrote } from '../packWrites.svelte';
import { freshId } from '../splitPack';
import { described, madeFromRequest, marksOf, neutralDescription, requestIn } from '../packTypes';
import type { Marks, PackMeta, PackTransferGameId } from '../packTypes';
import { builtinsNow } from './builtins';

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

export function ordered<T extends { id: string }>(items: T[], order: string[]): T[] {
  const rank = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return items.slice().sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string';
const strings = (v: unknown) => Array.isArray(v) && v.every(text);
const rows = (v: unknown, valid: (row: Record<string, unknown>) => boolean) =>
  Array.isArray(v) && v.every(row => object(row) && valid(row));

// Structural checks only. A saved pack may predate today's authoring rules.
function readable(game: PackTransferGameId, p: unknown): boolean {
  if (!object(p) || !text(p.id) || !p.id.trim() || !text(p.name) || !text(p.blurb)) return false;
  if (['about', 'added', 'communityId'].some(k => p[k] !== undefined && !text(p[k]))) return false;
  if (['custom', 'private', 'shared', 'fromLibrary'].some(k => p[k] !== undefined && typeof p[k] !== 'boolean')) return false;
  switch (game) {
    case 'forehead': return text(p.emoji) && strings(p.words);
    case 'dial': return rows(p.cards, c => text(c.left) && text(c.right));
    case 'gibberish': return rows(p.cards, c => text(c.phrase) && text(c.answer) && text(c.hint));
    case 'taboo': return rows(p.cards, c => text(c.word) && strings(c.banned));
    case 'quiz': {
      const columns = p.categories;
      return Array.isArray(columns) && columns.length > 0 && rows(columns, c => text(c.name)
        && Array.isArray(c.clues) && c.clues.length > 0 && c.clues.length === columns[0].clues.length
        && rows(c.clues, q => text(q.clue) && text(q.answer)));
    }
    case 'salad': return rows(p.secrets, s => text(s.answer) && text(s.category) && text(s.level)
      && (s.also === undefined || strings(s.also)) && object(s.words) && Object.values(s.words).every(strings));
    case 'snark': return strings(p.prompts)
      && (p.safety === undefined || (object(p.safety) && Object.values(p.safety).every(text)))
      && (p.finals === undefined || rows(p.finals, f => text(f.prompt) && strings(f.house)));
    case 'hand': return strings(p.prompts) && strings(p.answers);
    case 'sketch': return strings(p.words) && strings(p.ideas);
    case 'brawl': return strings(p.titles);
    case 'trivia': return strings(p.questions);
    case 'quick': case 'likely': case 'rather': return strings(p.prompts);
  }
}

/**
 * Packs saved on this phone. A pack whose id matches a built-in is an edit of that built-in:
 * it replaces it everywhere until restored. Any other id is the player's own pack (`custom`).
 */
export function customStore<T extends PackMeta & { id: string }>(key: string, game: PackTransferGameId, index: readonly (readonly [string, string])[]) {
  const builtinIds = new Set(index.map(([id]) => id));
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
  const read = (): T[] => {
    const ids = new Set<string>();
    return load<T[]>(key, []).filter(p => {
      if (!readable(game, p) || ids.has(p.id)) return false;
      ids.add(p.id);
      return true;
    });
  };
  const stored = (): T[] => renamed(read());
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
    const items = read();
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
    builtins: (): readonly T[] => builtinsNow<T>(game),
    /** Every pack name in use for this game: the built-ins' and the packs saved here. */
    names: (): string[] => [...index.map(([, name]) => name), ...stored().map((x) => String((x as { name?: unknown }).name ?? ''))],
    /** True when a built-in pack has been edited on this phone. */
    isEdited: (id: string) => builtinIds.has(id) && stored().some((x) => x.id === id),
    /** The pack as shipped, for "Restore original". */
    original: (id: string): T | undefined => builtinsNow<T>(game).find((b) => b.id === id),
    /** Drops this phone's edit of a built-in pack. */
    restore(id: string) {
      if (builtinIds.has(id)) write(settle().filter((x) => x.id !== id));
    },
  };
}

export function merged<T extends { id: string }>(saved: T[], builtin: T[]): T[] {
  const byId = new Map(saved.map((c) => [c.id, c]));
  const own = saved.filter((c) => !builtin.some((b) => b.id === c.id));
  return [...own, ...builtin.map((b) => byId.get(b.id) ?? b)];
}
