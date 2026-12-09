// "🧙 Add more" on a pack the player made: Fizzwick writes more items on top of the pack, in its
// spirit, never repeating what is there. Each game brings its own system prompt, how an item reads
// in a list and how a streamed line becomes an item; this file builds the request, keeps the stream
// to new items and merges the kept ones into the pack.
import { streamLines, type Turn } from './claude';
import { amountLine, type Amount, type Cap } from './cap';
import { GAMES } from '../app.config';
import { headLines, itemLines, packBlock } from './packText';
import { holdsPrivate, privateTexts } from './privateText';

/** What the player asked for: the cap, the amount sent for it (cap.ts `amountFor`), and an optional steer ("more 90s ones", "harder"). */
export interface MoreAsk {
  count: Cap;
  /** What Fizzwick is told to write and the most handed over; none: exactly `count` (Big Board's one category or level). */
  amount?: Amount;
  steer: string;
}

/** One request from the add-more screen: the ask, plus what the screen already holds. */
export interface MoreRun<T> extends MoreAsk {
  amount: Amount;
  /** Items already written this time, never to come again. */
  avoid: readonly T[];
  onItem: (t: T) => void;
  signal?: AbortSignal;
  /** The reply was cut off by the token limit. */
  onCut?: () => void;
  /** The pack added to is private. */
  isPrivate?: boolean;
}

/** The pack as the prompt sees it. */
export interface MorePack {
  name: string;
  blurb: string;
  /** What the pack was about before sharing renamed its description (content.ts `about`). */
  about?: string;
  /** Items the wizard must not repeat (the pack's, plus any already written this time), one line each. */
  have: readonly string[];
  /** Items other packs of the game already use, for games whose items are unique across packs. */
  others?: readonly string[];
  /** What each listed line is, when not a whole item ("their answers"). */
  listed?: string;
}

/** How many characters of existing items one request lists (the wizard server takes 64 KB in all). */
export const MAX_LISTED_CHARS = 24_000;

/**
 * The most bytes the lists of one request ("Ask for changes") may bring its body to: the wizard
 * server refuses a body over 64 KB (worker/src/validate.ts, MAX_BODY_BYTES); this leaves room for
 * the request's other fields.
 */
export const MAX_REQUEST_BYTES = 56 * 1024;

/** What the add-more screen says when nothing new came back. */
export const EMPTY_HANDED = 'Fizzwick came back empty-handed. Try again, or change the steer.';

/** The lines from the start of `lines` that fit in `budget` characters. */
export function within(lines: readonly string[], budget: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const l of lines) {
    used += l.length + 1;
    if (used > budget) break;
    out.push(l);
  }
  return out;
}

/**
 * A list of what other packs already use, as a request may carry it: never a line that holds the
 * text of a card in one of the player's private packs (privateText.ts), so a private pack's cards
 * reach Fizzwick only in requests about that pack itself. Every such list (first runs' avoid
 * lists, Add more's, a change's, a fix's) goes through here; the game's own duplicate check on the
 * phone still reads every pack, so repeats of private cards are dropped after the reply.
 */
export function sendable(lines: readonly string[]): string[] {
  const texts = privateTexts();
  return texts.length ? lines.filter((l) => !holdsPrivate(l, texts)) : [...lines];
}

/**
 * A first run's avoid list: `head`, then as many of `lines` (`sendable`) as fit MAX_LISTED_CHARS
 * in a block of pack text (`packBlock`: each line cleaned, under "- ", inside in_use tags); none:
 * ''. Every game's make prompt lists what is already in use this way.
 */
export function inUse(lines: readonly string[], head = 'These are already in use, so never use them again or closely rephrase them'): string {
  const used = within(itemLines(sendable(lines)), MAX_LISTED_CHARS);
  return used.length ? packBlock(head, 'in_use', used) : '';
}

/** The neutral descriptions packs are shared with ("A Heads Down. pack", library.ts `neutralDescription`). */
const NEUTRAL = new Set(GAMES.map((g) => `a ${g.name} pack`.toLowerCase()));

/** The theme a pack's description gives: the app's own placeholder blurbs say nothing about it. */
export function aboutOf(blurb: string): string {
  const b = blurb.trim().replace(/^Conjured by Fizzwick:?\s*/i, '');
  return /^(pasted list|(made|pasted) on this phone|conjured by fizzwick|\d+ prompts)$/i.test(b) || NEUTRAL.has(b.toLowerCase()) ? '' : b;
}

/** The request for more `noun` on top of a pack, as many as `ask.amount` says (`tell`: a count with the other lists' share, "23 prompts and 92 answers"). */
export function morePrompt(pack: MorePack, ask: MoreAsk, noun: string, tell?: (n: number) => string): string {
  // Everything from the pack sits in blocks of pack text; the player's steer for this run does not.
  const parts = [packBlock('The pack to add to', 'pack', headLines(pack.name, aboutOf(pack.about ?? pack.blurb)))];
  const spirit = 'for this pack, on its theme and in the same spirit as the ones it already has.';
  parts.push(ask.amount === undefined ? `Write ${ask.count} more ${noun} ${spirit}` : `Write new ${noun} ${spirit} ${amountLine(ask.amount, noun, tell)}`);
  if (ask.steer.trim()) parts.push(`The player asks for: ${ask.steer.trim()}`);
  const what = pack.listed ? ` (${pack.listed})` : '';
  const have = within(itemLines(pack.have), MAX_LISTED_CHARS);
  if (have.length) parts.push(packBlock(`Already in the pack${what}, so never repeat or closely rephrase any of these`, 'in_pack', have));
  const used = have.reduce((n, l) => n + l.length + 1, 0);
  const others = within(itemLines(sendable(pack.others ?? [])), MAX_LISTED_CHARS - used);
  if (others.length) parts.push(packBlock(`Already used in other packs${what}, so never use these either`, 'in_use', others));
  return parts.join('\n\n');
}

export interface MoreStream<T> {
  system: string;
  prompt: string;
  /** The whole conversation in place of `prompt`, when there is one. */
  messages?: readonly Turn[];
  /** The most items to hand over; later lines are ignored. */
  count: number;
  maxTokens?: number;
  /** One streamed line to an item, or null when it is not a usable one. */
  read: (line: string) => T | null;
  keyOf: (t: T) => string;
  /** Keys never to hand over: the pack's, other packs' where the game needs it, earlier batches'. */
  taken: Iterable<string>;
  onItem: (t: T) => void;
  /** The pack name the prompt asked for, lifted out of the stream (never an item). */
  onName?: (name: string) => void;
  signal?: AbortSignal;
  /** The reply was cut off by the token limit. */
  onCut?: () => void;
  /** The request holds a private pack's text. */
  isPrivate: boolean;
}

/**
 * Streams the wizard's answer and hands over each new, unique item, up to `count`: once that many
 * have come the request is stopped, so nothing past the limit is written. Resolves to how many came.
 * Every wizard list (first runs, Add more, changes) streams through here.
 */
export async function streamMore<T>(o: MoreStream<T>): Promise<number> {
  const seen = new Set(o.taken);
  let n = 0;
  // Stopped by the caller, or here once the limit is reached.
  const stop = new AbortController();
  const follow = () => stop.abort();
  if (o.signal?.aborted) stop.abort();
  o.signal?.addEventListener('abort', follow, { once: true });
  try {
    await streamLines({
      system: o.system,
      prompt: o.prompt,
      messages: o.messages,
      signal: stop.signal,
      maxTokens: o.maxTokens,
      onName: o.onName,
      onCut: o.onCut,
      isPrivate: o.isPrivate,
      onLine: (line) => {
        const item = n < o.count ? o.read(line) : null;
        const k = item ? o.keyOf(item) : '';
        if (!item || !k || seen.has(k)) return;
        seen.add(k);
        n++;
        o.onItem(item);
        if (n >= o.count) stop.abort();
      },
    });
  } finally {
    o.signal?.removeEventListener('abort', follow);
  }
  return n;
}

/** `kept` on top of `have`, leaving out any already there or repeated. */
export function mergeOnTop<T>(have: readonly T[], kept: readonly T[], keyOf: (t: T) => string): T[] {
  const seen = new Set(have.map(keyOf));
  const fresh = kept.filter((t) => {
    const k = keyOf(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return [...fresh, ...have];
}
