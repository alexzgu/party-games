// "Ask for changes" on the review of a pack Fizzwick just made, in every game: the player says
// what to change ("only the ones from France") and he writes the whole list again, the same size,
// keeping what still fits and replacing the rest. Each request is one message: the first run's
// prompt, then the change with a part of the list as the player kept it in a block of pack text (in
// the game's own line format; never replayed as his own answer, since the list may hold cards the
// player typed or a pack from anyone brought). A list longer than one run may ask for is changed in parts, one
// request after another, so it never shrinks. Each game brings a `ChangeGame`; this file builds the
// messages, keeps each body under the server's limit, keeps the stream to the asked counts and says
// what changed.
import type { Turn } from './claude';
import { MAX_LISTED_CHARS, MAX_REQUEST_BYTES, sendable, streamMore } from './addMore';
import { NAME_ASK } from './wizardAsk';
import { CARD_MAX, itemLines, packBlock } from './packText';
import { exactly, type Amount } from './cap';
import { SERVER_MAX_TOKENS } from './wizard';

/** The most characters a change may have. */
export const CHANGE_MAX = 200;
/** How many earlier changes a request repeats, newest kept. */
export const EARLIER_MAX = 5;
/** How many characters of removed items a request lists. */
export const REMOVED_CHARS = 4000;

/** What one game tells the change mechanism; `A` is what its avoid list holds (items, or their words). */
export interface ChangeGame<T, A = T> {
  system: string;
  /**
   * Output tokens for each request, as the game's first run asks for: only a game whose first run
   * asks for its own (Big Board, by board size) says so; every other change asks for
   * SERVER_MAX_TOKENS, as every first run, More and Add more does.
   */
  maxTokens?: number;
  /** The first run's prompt for `request` and its `amount` (cap.ts), with no avoid list and no name ask. */
  first: (request: string, amount: Amount) => string;
  /** One item as the line the game's reader reads (`read(line(t))` gives `t` back). */
  line: (t: T) => string;
  /** One streamed line to an item, or null when it is not a usable one. */
  read: (line: string, request: string) => T | null;
  keyOf: (t: T) => string;
  /** Which list an item belongs to (games with several); one list when absent. */
  kindOf?: (t: T) => string;
  /** How many of each list a run of `count` asks for (one list: `{ all: count }`). */
  split?: (count: number) => Record<string, number>;
  /** "30 cards", "10 prompts and 40 answers" (a list with none is left out). */
  describe: (counts: Record<string, number>) => string;
  /** The most a single run on the make screen may ask for: no request asks for more of any list. */
  max: number;
  avoidLine: (a: A) => string;
  avoidKey: (a: A) => string;
  /** Keys never handed over whatever the request (examples in the system prompt). */
  taken?: readonly string[];
}

const ALL = 'all';
const kindOf = <T, A>(g: ChangeGame<T, A>, t: T) => g.kindOf?.(t) ?? ALL;
const split = <T, A>(g: ChangeGame<T, A>, count: number) => g.split?.(count) ?? { [ALL]: count };

/** A change typed over several lines, as one line. */
export const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, CHANGE_MAX);

/** One request of a change: its part of the kept list, and how many of each list it asks for. */
export interface Part<T> { kept: T[]; counts: Record<string, number> }

/**
 * The requests a change takes. Each list asks for as many as are kept, never fewer than the first
 * run asked for, and no request asks for more of a list than one run's largest count. A list is cut
 * into parts of at most that many kept items, the n-th part of every list going into the n-th
 * request, and each request asks for as many as its part holds. What the first-asked count adds
 * fills the last part up to that largest count, then takes as many more parts as it needs, all new.
 */
export function parts<T, A>(g: ChangeGame<T, A>, kept: readonly T[], asked: number): Part<T>[] {
  const floor = split(g, asked);
  const cap = split(g, g.max);
  const kinds = Object.keys(floor);
  const chunks: Record<string, T[][]> = {};
  const counts: Record<string, number[]> = {};
  for (const k of kinds) {
    const mine = kept.filter((t) => kindOf(g, t) === k);
    const size = Math.max(1, cap[k] ?? floor[k]);
    chunks[k] = [];
    for (let i = 0; i < mine.length; i += size) chunks[k].push(mine.slice(i, i + size));
    counts[k] = fill(chunks[k].map((c) => c.length), Math.max(0, floor[k] - mine.length), size);
  }
  const n = Math.max(1, ...kinds.map((k) => counts[k].length));
  return Array.from({ length: n }, (_, i): Part<T> => ({
    kept: kinds.flatMap((k) => chunks[k][i] ?? []),
    counts: Object.fromEntries(kinds.map((k) => [k, counts[k][i] ?? 0])),
  }));
}

/** Each part's count with `short` more spread on: the last part filled up to `size`, then new parts of at most `size`. */
function fill(counts: number[], short: number, size: number): number[] {
  const out = counts.slice();
  if (short && out.length) {
    const add = Math.min(short, size - out[out.length - 1]);
    out[out.length - 1] += add;
    short -= add;
  }
  for (; short > 0; short -= size) out.push(Math.min(size, short));
  return out;
}

export interface ChangeAsk<T, A> {
  /** What the player first asked for, and the least the change writes back (cap.ts `changeFloor`). */
  request: string;
  asked: number;
  /** The first run's amount, so its prompt is repeated as sent; none: exactly `asked`. */
  amount?: Amount;
  /** The list on screen: kept items (in order) and the ones the player removed. */
  kept: readonly T[];
  removed: readonly T[];
  /** Changes already applied, oldest first. */
  earlier: readonly string[];
  /** This change. */
  ask: string;
  /** What a first run avoids (other packs' items, the pack added to). */
  avoid: readonly A[];
  /** Ask for a pack name too. */
  named: boolean;
}

/** A string's size in a JSON body, in bytes. */
const bytes = (s: string) => new TextEncoder().encode(JSON.stringify(s)).length;

/** The lines from the start of `lines` that fit in `budget` bytes (and `chars` characters). */
function fit(lines: readonly string[], budget: number, chars = Infinity): string[] {
  const out: string[] = [];
  let used = 0;
  let count = 0;
  for (const l of lines) {
    used += bytes(l) + 1;
    count += l.length + 1;
    if (used > budget || count > chars) break;
    out.push(l);
  }
  return out;
}

/**
 * What the block of the list as kept is for. The list goes in a block, never as his own answer: the
 * change code cannot tell which cards he wrote in this review from ones the player typed (a Big
 * Board's tiles) or a pack from anyone brought (a Remake), so every card is material.
 */
export const KEPT_INTRO = 'These cards are the list as the player kept it, one per line in the format asked for above';

/** What one block of pack text adds besides its lines: what it is for, the sentence that it is material, its tags. */
const BLOCK_BYTES = 240;

/** Room left for a request's whole body besides its fields: model, token cap and the like. */
const OVERHEAD = 1024;

/**
 * The one message of request `at` of a change (`part` from `parts`): the first run's prompt, then
 * the change, the part of the list as kept (a block of pack text), the earlier changes and the
 * lists to avoid. `written`: what earlier requests of this change brought, never repeated. The
 * lists to avoid are trimmed to keep the body within MAX_REQUEST_BYTES: the avoid list first, then
 * the removed items, then what was written.
 */
export function changeTurns<T, A>(g: ChangeGame<T, A>, o: ChangeAsk<T, A>, part: Part<T>, at = 0, of = 1, written: readonly T[] = []): Turn[] {
  const counts = Object.fromEntries(Object.entries(part.counts).filter(([, n]) => n > 0));
  const head = [`The player asks for a change: ${oneLine(o.ask)}`];
  const earlier = o.earlier.slice(-EARLIER_MAX).map(oneLine);
  // A part past the kept items (the least to write back needs more requests) is all new.
  const fresh = !part.kept.length && o.kept.length > 0;
  const whole = of > 1
    ? fresh
      ? `The list is long, so it is changed in ${of} parts; part ${at + 1} has nothing in it yet. Write it: exactly ${g.describe(counts)}, in the same format, all new and fitting the change.`
      : `The list is long, so it is changed in ${of} parts; the cards above are part ${at + 1}. Write that part again: exactly ${g.describe(counts)}, in the same format. Keep the ones that still fit the change, word for word, and replace the rest.`
    : `Write the whole list again: exactly ${g.describe(counts)}, in the same format. Keep the ones that still fit the change, word for word, and replace the rest.`;
  const tail = [whole];
  if (o.named && at === 0) tail.push(NAME_ASK);
  const first = g.first(o.request, o.amount ?? exactly(o.asked));
  // The kept items in the game's own line format, each line through `packText` (separators such
  // as " | " stay, so the format the reader takes back is the same; tags, line breaks and
  // invisible characters go), each under "- " (the reader drops it).
  const lines = itemLines(part.kept.map(g.line), CARD_MAX);
  const kept = lines.length ? packBlock(KEPT_INTRO, 'kept', lines) : fresh ? '' : 'The player removed every card.';
  if (kept) head.push(kept);
  if (earlier.length) head.push(`Changes already made, oldest first:\n${earlier.map((e) => `- ${e}`).join('\n')}`);
  let room = MAX_REQUEST_BYTES - OVERHEAD - bytes(g.system) - bytes([first, ...head, ...tail].join('\n\n')) - 300 - 3 * BLOCK_BYTES;
  const take = (ls: string[], chars?: number) => {
    const fits = fit(ls, Math.max(0, room), chars);
    room -= fits.reduce((n, l) => n + bytes(l) + 1, 0);
    return fits;
  };
  const done = take(itemLines(written.map(g.line)));
  const removed = take(itemLines(o.removed.map(g.line)), REMOVED_CHARS);
  const avoid = take(itemLines(sendable(o.avoid.map(g.avoidLine))), MAX_LISTED_CHARS);
  const mid: string[] = [];
  if (done.length) mid.push(packBlock('Already written in this change, so never repeat them', 'written', done));
  if (removed.length) mid.push(packBlock('The player removed these, so never bring them back', 'removed', removed));
  if (avoid.length) mid.push(packBlock('These are already in use elsewhere, so never use them either', 'in_use', avoid));
  return [{ role: 'user', content: [first, ...head, ...mid, ...tail].join('\n\n') }];
}

/** How many of `after` were already in `before` (by key), and how many are new. */
export function tally<T>(before: readonly T[], after: readonly T[], keyOf: (t: T) => string): { kept: number; replaced: number } {
  const had = new Set(before.map(keyOf));
  const kept = after.filter((t) => had.has(keyOf(t))).length;
  return { kept, replaced: after.length - kept };
}

/** Fizzwick's line in the thread: "Kept 12 · replaced 28". */
export const resultLine = (t: { kept: number; replaced: number }): string => `Kept ${t.kept} · replaced ${t.replaced}`;

/**
 * Streams the changed list, request after request: each new item within its request's counts,
 * none removed, avoided or already written. Resolves to how many came, or 0 when any request
 * brought nothing (the whole change then counts as failed).
 */
export async function streamChange<T, A>(g: ChangeGame<T, A>, o: ChangeAsk<T, A> & { onItem: (t: T) => void; onName?: (name: string) => void; signal?: AbortSignal; onCut?: () => void; isPrivate: boolean }): Promise<number> {
  // A part that asks for nothing is never sent; a change that asks for nothing sends no request.
  const all = parts(g, o.kept, o.asked).filter((p) => Object.values(p.counts).some((n) => n > 0));
  const written: T[] = [];
  const taken = [...o.removed.map(g.keyOf), ...o.avoid.map(g.avoidKey), ...(g.taken ?? [])];
  for (let at = 0; at < all.length; at++) {
    const turns = changeTurns(g, o, all[at], at, all.length, written);
    const left = { ...all[at].counts };
    const count = Object.values(left).reduce((n, x) => n + x, 0);
    const got = await streamMore<T>({
      system: g.system, prompt: turns[0].content, messages: turns, count, maxTokens: g.maxTokens ?? SERVER_MAX_TOKENS, isPrivate: o.isPrivate,
      read: (line) => { const t = g.read(line, o.request); return t && (left[kindOf(g, t)] ?? 0) > 0 ? t : null; },
      keyOf: g.keyOf,
      taken: [...taken, ...written.map(g.keyOf)],
      onItem: (t) => { left[kindOf(g, t)]--; written.push(t); o.onItem(t); },
      onName: at === 0 ? o.onName : undefined, signal: o.signal, onCut: o.onCut,
    });
    if (got === 0 || o.signal?.aborted) return 0;
  }
  return written.length;
}
