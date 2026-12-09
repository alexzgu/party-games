// "Fix": the player marks one or several cards of a pack and Fizzwick rewrites just those, in one
// request, every game alike. Each game declares only what is particular to it (`FixGame`: its
// system prompt, how one card is written as a line and read back, the place a card holds and what
// keeping its role means); this file builds the request, keeps it inside the wizard server's
// limits, and matches the replacements back to the marked cards by number. A replacement that
// breaks the game's rules, leaves its card's place or repeats a card already in use is never
// offered: that card keeps its original.
import { streamLines } from './claude';
import { aboutOf, MAX_LISTED_CHARS, MAX_REQUEST_BYTES, sendable, within } from './addMore';
import { CARD_MAX, headLines, itemLines, packBlock, packText } from './packText';
import { cleanRequest } from './wizardAsk';
import type { ChangeGame } from './wizardChange';
import { SERVER_MAX_TOKENS } from './wizard';

/** The most characters "What's wrong?" may have. */
export const PROBLEM_MAX = 120;
/** One-word fills for "What's wrong?". */
export const QUICK_FILLS = ['Easier', 'Funnier', 'Clearer'] as const;

/** What keeping a card's role means, unless a game says more. */
export const SAME_ROLE = 'each new card is the same kind of card as the one it replaces and does the same job in the pack';

/** What one game tells the fixer; `A` is what its list of items in other packs holds. */
export interface FixGame<T, A = T> {
  system: string;
  /** One card as the line the game's reader reads (`read(line(t))` gives `t` back). */
  line: (t: T) => string;
  read: (line: string, request: string) => T | null;
  keyOf: (t: T) => string;
  /** Every key a card claims on the pack (Big Board: its clue and its answer); none given: its key. */
  keysOf?: (t: T) => string[];
  /** The place a card holds, which its replacement must hold too (its list; Big Board: its category and row). */
  slotOf?: (t: T) => string;
  /** What keeping its role means in this game, told to Fizzwick. */
  role: string;
  /** Output tokens one replacement may take, its number included. */
  tokens: number;
  avoidLine: (a: A) => string;
  avoidKey: (a: A) => string;
  /** Keys never offered whatever the request (examples in the system prompt). */
  taken?: readonly string[];
}

/** A game's fixer from its "Ask for changes" rules, which already say how its cards read as lines. */
export const fixFrom = <T, A>(g: ChangeGame<T, A>, o: { tokens: number; role?: string; slotOf?: (t: T) => string; keysOf?: (t: T) => string[] }): FixGame<T, A> => ({
  system: g.system, line: g.line, read: g.read, keyOf: g.keyOf, keysOf: o.keysOf, slotOf: o.slotOf ?? g.kindOf,
  role: o.role ?? SAME_ROLE, tokens: o.tokens, avoidLine: g.avoidLine, avoidKey: g.avoidKey, taken: g.taken,
});

/** The pack the cards belong to, for tone: what the player first asked for (if known), its name and description, and a Remake source block. */
/** The pack a fix is for: its name and description (and `about`, what it was about before sharing renamed that), the player's request, a remade pack's source block. */
export interface FixContext { request: string; name: string; blurb: string; about?: string; source?: string; isPrivate: boolean }

export interface FixAsk<T, A> extends FixContext {
  /** The marked cards, in the pack's order. */
  picked: readonly T[];
  /** What is wrong with them, in the player's words; may be empty. */
  problem: string;
  /** Every other card of the pack (the dropped ones aside), listed and never to be repeated. */
  kept: readonly T[];
  /** Cards on screen the player dropped: not listed, but never offered again either. */
  dropped?: readonly T[];
  /** Other packs' items, for games whose items are unique across packs. */
  others: readonly A[];
}

/** The most cards one request may carry: what its output tokens allow. */
export const fixMax = <T, A>(g: FixGame<T, A>): number => Math.max(1, Math.floor((SERVER_MAX_TOKENS - 400) / g.tokens));

/** Output tokens for `n` replacements: in proportion to the count, within the server's cap. */
export const fixTokens = <T, A>(g: FixGame<T, A>, n: number): number => Math.min(SERVER_MAX_TOKENS, 400 + n * g.tokens);

/** A problem as sent: one line, at most PROBLEM_MAX characters. */
export const cleanProblem = (s: string): string => packText(s).slice(0, PROBLEM_MAX).trim();

const bytes = (s: string) => new TextEncoder().encode(JSON.stringify(s)).length;


/**
 * The request: the pack for tone, the source block, the numbered cards and what is wrong, then
 * every card already in use. All pack text is in blocks of pack text (`packBlock`: through
 * `packText`, a pack may come from anyone, inside tags said to hold material only); each card
 * there is under its own number or "- ". The in-use list holds the pack's other cards and, never
 * a private pack's (`sendable`), other packs' items, cut to MAX_LISTED_CHARS and to what keeps
 * the body inside MAX_REQUEST_BYTES.
 */
export function fixPrompt<T, A>(g: FixGame<T, A>, o: FixAsk<T, A>): string {
  const n = o.picked.length;
  const parts = [packBlock('The pack', 'pack', headLines(o.name, aboutOf(o.about ?? o.blurb)))];
  // The player's own request for this pack stays outside the blocks of pack text.
  const request = cleanRequest(o.request);
  if (request) parts.push(`The player first asked for: ${request}`);
  if (o.source) parts.push(o.source);
  const problem = cleanProblem(o.problem);
  parts.push(
    `The player wants ${n === 1 ? 'one card' : `${n} cards`} of this pack rewritten. ${problem ? `What is wrong with ${n === 1 ? 'it' : 'them'}: ${problem}` : `They did not say what is wrong: make ${n === 1 ? 'it' : 'each one'} clearly better for the game.`}`,
    packBlock(`The ${n === 1 ? 'card' : 'cards'} to rewrite, each under its number`, 'cards', o.picked.map((t, i) => `${i + 1}. ${packText(g.line(t), CARD_MAX)}`)),
    `Write exactly one replacement for each numbered card, in the same order, one per line and nothing else. Start each line with its card's number and a full stop ("1. "): that number is the only exception to the output rules above; after it, write the new card exactly as they describe. Each replacement fixes that problem while keeping the card's role in the pack: ${g.role}. Never bring back the card it replaces.`,
  );
  const fixed = parts.join('\n\n');
  const lines = itemLines([...o.kept.map(g.line), ...sendable(o.others.map(g.avoidLine))]);
  const room = MAX_REQUEST_BYTES - 1024 - bytes(g.system) - bytes(fixed) - 300;
  const used = fitBytes(within(lines, MAX_LISTED_CHARS), room);
  return used.length ? `${fixed}\n\n${packBlock('These are already in the pack or in use elsewhere, so never repeat or closely rephrase them', 'in_use', used)}` : fixed;
}

function fitBytes(lines: readonly string[], budget: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const l of lines) {
    used += bytes(l) + 1;
    if (used > budget) break;
    out.push(l);
  }
  return out;
}

/** "3. Card…" (or "**3)** Card…"): the number and the rest; no number: null. */
const NUMBERED = /^\s*(?:\*\*)?\s*(\d{1,3})\s*[.):]\s*(?:\*\*)?\s*(.*)$/;
/** A one-card reply's own number, "1. " (or "**1)** "), and nothing else: "3:10 to Yuma" and "7 Up" stay whole. */
const FIRST = /^\s*(?:\*\*)?\s*1\s*[.)](?:\*\*)?\s+/;

/**
 * Reads the reply's lines into one replacement per marked card. The first line for a card that the
 * game reads is its line (a preamble the reader rejects takes no card's place): with one card, the
 * reply's first readable line, numbered or not ("1. " taken off); with several, line "k. …" is card
 * k's (a reply numbered 0 to n − 1 with no line n counts from 0; otherwise a line 0 is ignored),
 * and lines with no number count, in order, only in a reply that numbers none. That line is kept
 * when it holds its card's place, it differs from the card, and none of its keys is in use: the
 * pack's other cards, the other marked cards, every other pack's items, the examples or an earlier
 * replacement. It may share a key with its own card (a better phrase for the same answer, new
 * banned words for the same word). The lines are matched once the reply is in (`result`).
 */
export function fixReader<T, A>(g: FixGame<T, A>, o: FixAsk<T, A>): { read: (line: string) => void; result: () => (T | null)[] } {
  const n = o.picked.length;
  const out: (T | null)[] = Array.from({ length: n }, () => null);
  const tried = new Array<boolean>(n).fill(false);
  const keys = (t: T) => g.keysOf?.(t) ?? [g.keyOf(t)];
  const taken = new Set([...[...o.kept, ...(o.dropped ?? []), ...o.picked].flatMap(keys), ...o.others.map(g.avoidKey), ...(g.taken ?? [])]);
  const lines: string[] = [];
  /** Card `at`'s line, when it is the first the game reads for it: true when it took the card's place. */
  const take = (at: number, body: string): boolean => {
    if (at < 0 || at >= n || tried[at]) return false;
    const card = g.read(body, o.request);
    if (!card) return false;
    tried[at] = true;
    const was = o.picked[at];
    if (g.line(card) === g.line(was)) return true;
    if (g.slotOf && g.slotOf(card) !== g.slotOf(was)) return true;
    const own = new Set(keys(was));
    const ks = keys(card);
    if (ks.some((k) => !k || (taken.has(k) && !own.has(k)))) return true;
    for (const k of ks) taken.add(k);
    out[at] = card;
    return true;
  };
  const inOrder = (plain: readonly string[]) => {
    let at = 0;
    for (const l of plain) if (at < n && take(at, l)) at++;
  };
  let done = false;
  const result = () => {
    if (done) return out;
    done = true;
    if (n === 1) {
      inOrder(lines.map((l) => l.replace(FIRST, '')));
      return out;
    }
    const numbered = lines.map((l) => NUMBERED.exec(l)).filter((m): m is RegExpExecArray => !!m);
    if (!numbered.length) inOrder(lines);
    const nums = new Set(numbered.map((m) => Number(m[1])));
    const from = nums.has(0) && !nums.has(n) ? 0 : 1;
    for (const m of numbered) take(Number(m[1]) - from, m[2]);
    return out;
  };
  return { read: (line) => { lines.push(line); }, result };
}

/** One request for the marked cards: resolves to one replacement per card, in order, or null where none fits. */
export async function fixCards<T, A>(g: FixGame<T, A>, o: FixAsk<T, A> & { signal?: AbortSignal; onCut?: () => void }): Promise<(T | null)[]> {
  const reader = fixReader(g, o);
  await streamLines({ system: g.system, prompt: fixPrompt(g, o), maxTokens: fixTokens(g, o.picked.length), onLine: reader.read, signal: o.signal, onCut: o.onCut, isPrivate: o.isPrivate });
  return reader.result();
}

/**
 * Whether two lists hold the same cards as written, in the same order. Cards are compared by the
 * game's line, never by key alone: many replacements keep their card's key (Inn Co Hear Ant's
 * answer, Don't Say It's word, Snark Tank's prompt).
 */
export const sameCards = <T, A>(g: FixGame<T, A>, a: readonly T[], b: readonly T[]): boolean =>
  a.length === b.length && a.every((t, i) => g.line(t) === g.line(b[i]));

/** "2 couldn't be fixed" (empty when every card was). */
export const failedLine = (n: number): string => (n ? `${n} couldn't be fixed` : '');
