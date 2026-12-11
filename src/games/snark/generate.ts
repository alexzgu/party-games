// "🧙 Ask the wizard" for Snark Tank: every prompt comes with a stock answer for "Suggest",
// and about one in five lines is a final for three-line duels with the house's three lines.
// Each streamed line is kept only when it meets AGENTS.md's Snark rules and lengths and is new
// to every Snark pack on the phone; anything else is dropped before anyone sees it.
import { headLines, packBlock, packText } from '../../lib/packText';
import { aboutOf, inUse, morePrompt, streamMore, type MoreRun } from '../../lib/addMore';
import type { SnarkPack } from '../../lib/packTypes';
import { ANSWER_MAX, LINE_MAX, LINES_EACH } from './logic';
import { MAX_PROMPT_CHARS } from './prompts';
import { itemKey, missingStock, packTexts, promptKey, type SnarkItem, type Stock } from './pack';
import { askedFor, withNameAsk } from '../../lib/wizardAsk';
import type { ChangeGame } from '../../lib/wizardChange';
import { amountLine, mostFor, type Amount, type Cap, type CapRange } from '../../lib/cap';
import type { CapRule } from '../../lib/overCap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import { fixFrom } from '../../lib/fixCards';

export const THEME_CHIPS = ['Office life', 'Roommates', 'Dating apps', 'Road trips', 'Family dinners', 'Group chats', 'Weddings', 'College', 'Pets', 'The gym', 'Holidays', 'After dark'];

/** A prompt with its stock answer is about 33 tokens; with its share of finals (one per five, about 50 each), 45. */
const MOST = mostFor(SERVER_MAX_TOKENS, 45);
/** "Make a pack": the cap on one run's prompts. */
export const MAKE_RANGE: CapRange = { start: 30, min: 10, max: 60, step: 5, most: MOST };
/** "🧙 Add more" on a pack: the cap on one run's prompts. */
export const MORE_RANGE: CapRange = { start: 15, min: 5, max: 40, step: 5, most: MOST };
/** How many missing stock answers one "Fill in stock answers" asks for. */
export const FILL_BATCH = 40;
/** Finals to ask for with `prompts` prompts: about one per five, at least one. */
export const finalsFor = (prompts: number): number => Math.max(1, Math.round(prompts / 5));

const STOCK_RULES = 'Stock answers (a player who is stuck taps "Suggest" and gets it): 1 to 8 words, sentence case, no punctuation at the end. Decent and mildly funny, never the best answer in the room.';

export const SYSTEM = `You write prompts for Snark Tank, a party game in the style of Quiplash. Everyone writes a funny answer to a prompt on their own phone, then the room votes for the funniest.

Write two kinds of line, one item per line and nothing else (no numbering, headings, quotes, blank lines or commentary):
1. A prompt, " | ", then its stock answer:
A terrible name for a boat | The Unsinkable II
2. A final: "Final: ", a prompt that asks for three things, then three short answers to it, all split by " | ":
Final: Three things you should never say to your landlord | I have a snake now | Define damage | Rent is a social construct

Prompts: 3 to 14 words, sentence case, no punctuation at the end, in your own words (never a commercial game's prompts). Open-ended, so there are a hundred funny answers, not one right one; nothing that needs inside knowledge. Players are adults in their 20s at a US house party; for cheeky or adult themes, cheeky, never explicit.
${STOCK_RULES}
Finals: the prompt starts with "Three" and is never one of the regular prompts; each of the three answers is 1 to 6 words (at most 40 characters) and genuinely funny.
Never repeat a prompt or use the examples.`;

export const FILL_SYSTEM = `You write stock answers for Snark Tank, a party game in the style of Quiplash, where everyone writes a funny answer to a prompt and the room votes.
For each prompt you are given, write one line: the prompt exactly as given, " | ", then its stock answer. Nothing else: no numbering, headings, quotes or commentary.
${STOCK_RULES}
Players are adults in their 20s at a US house party; cheeky, never explicit.
Example:
A terrible name for a boat | The Unsinkable II`;

const wordCount = (s: string) => s.split(' ').filter(Boolean).length;
const fits = (s: string, min: number, max: number, chars: number) => wordCount(s) >= min && wordCount(s) <= max && s.length <= chars;
const unquote = (s: string) => s.replace(/^["“](.*)["”]$/, '$1');
/** A house line: markdown, quotes and a closing full stop off, spaces collapsed. */
const plain = (s: string) => unquote(s.replace(/\*\*|__|`/g, '').trim()).replace(/\s+/g, ' ').replace(/\.+$/, '').trim();
/** A prompt or stock answer: plain, no end punctuation, first letter capital. */
function sentence(s: string): string {
  const t = plain(s).replace(/[.!?,;:…]+$/, '').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const FINAL = /^final\s*[:–—-]\s*/i;
/** A streamed line without markdown, list marker or table edges, and whether it is a final. */
function bare(line: string): { body: string; final: boolean } {
  const body = line.replace(/\*\*|__|`/g, '').replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '').replace(/^\s*\|\s*|\s*\|\s*$/g, '').trim();
  return { body: body.replace(FINAL, ''), final: FINAL.test(body) };
}
const cells = (body: string) => body.split('|').map((c) => c.trim()).filter(Boolean);

const promptOk = (q: string) => fits(q, 3, 14, MAX_PROMPT_CHARS);
const stockOk = (a: string) => fits(a, 1, 8, ANSWER_MAX);

/** One streamed line to a prompt with its stock answer, or a final with three house lines; null when it breaks a rule. */
export function readItem(line: string): SnarkItem | null {
  const { body, final } = bare(line);
  const [first, ...rest] = cells(body);
  const prompt = sentence(first ?? '');
  if (!promptOk(prompt)) return null;
  if (!final) {
    const safety = sentence(rest[0] ?? '');
    return rest.length === 1 && stockOk(safety) ? { kind: 'prompt', prompt, safety } : null;
  }
  const house = rest.map(plain);
  if (!/^three\b/i.test(prompt) || house.length !== LINES_EACH || !house.every((l) => fits(l, 1, 6, LINE_MAX))) return null;
  return { kind: 'final', prompt, house: house as [string, string, string] };
}

/** An item as the line `readItem` reads: "Prompt | stock answer", or "Final: Prompt | one | two | three". */
export function itemLine(i: SnarkItem): string {
  return i.kind === 'prompt' ? `${i.prompt} | ${i.safety}` : `Final: ${i.prompt} | ${i.house.join(' | ')}`;
}

/** "Ask for changes" on the review of Fizzwick's prompts and finals; the avoid list is every other Snark prompt. */
export const CHANGE: ChangeGame<SnarkItem, string> = {
  system: SYSTEM, max: MAKE_RANGE.max,
  first: (request, amount) => buildPrompt(request, amount, []),
  line: itemLine, read: (line) => readItem(line), keyOf: itemKey,
  kindOf: (i) => i.kind, split: (count) => ({ prompt: count, final: finalsFor(count) }),
  describe: (c) => [c.prompt ? `${c.prompt} ${c.prompt === 1 ? 'prompt' : 'prompts'} with stock answers` : '', c.final ? `${c.final} ${c.final === 1 ? 'final' : 'finals'}` : ''].filter(Boolean).join(' and '),
  avoidLine: (q) => q, avoidKey: promptKey,
};

/** The review's rule over the cap: the prompts' cap and the finals that go with it. */
export const snarkCapRule = (cap: Cap): CapRule<SnarkItem> | null =>
  cap === null ? null : { caps: { prompt: cap, final: finalsFor(cap) }, kindOf: (i) => i.kind, describe: CHANGE.describe };

/** "30 prompts with stock answers and 6 finals". */
export const snarkAmount = (prompts: number, finals: number): string => `${prompts} prompts with stock answers and ${finals} ${finals === 1 ? 'final' : 'finals'}`;

/** A count of prompts with its finals: "30 prompts with stock answers and 6 finals". */
const withFinals = (n: number) => snarkAmount(n, finalsFor(n));

/** The prompt for as many prompts (and their finals) as `amount` says from the player's `request`, never one in `avoid`; `named`: ask for a pack name too. */
export function buildPrompt(request: string, amount: Amount, avoid: readonly string[], named = false, source = ''): string {
  const parts = withNameAsk([askedFor(request, 'a mix of everything', source), amountLine(amount, 'prompts with stock answers, and finals,', withFinals)], named);
  const used = inUse(avoid, 'These prompts are already in use, so never use them again or closely rephrase them');
  if (used) parts.push(used);
  return parts.join('\n\n');
}

interface ItemStream { prompt: string; prompts: number; taken: readonly string[]; onItem: (i: SnarkItem) => void; onName?: (name: string) => void; signal?: AbortSignal; onCut?: () => void; isPrivate: boolean }

/** Streams up to `prompts` prompts and finalsFor(prompts) finals, none whose prompt is in `taken`. */
function streamItems(o: ItemStream): Promise<number> {
  const left = { prompt: o.prompts, final: finalsFor(o.prompts) };
  return streamMore<SnarkItem>({
    system: SYSTEM, prompt: o.prompt, count: left.prompt + left.final, maxTokens: SERVER_MAX_TOKENS, isPrivate: o.isPrivate,
    read: (line) => { const i = readItem(line); return i && left[i.kind] > 0 ? i : null; },
    keyOf: itemKey, taken: o.taken.map(promptKey), signal: o.signal, onName: o.onName, onCut: o.onCut,
    onItem: (i) => { left[i.kind]--; o.onItem(i); },
  });
}

/**
 * "Make a pack": as many prompts and their finals as `amount` says for the player's request, never a prompt in
 * `avoid` (every Snark pack's, and those on screen). With `onName`, Fizzwick also suggests the
 * pack's name, handed there.
 */
export function generateItems(o: { theme: string; amount: Amount; avoid: readonly string[]; onItem: (i: SnarkItem) => void; onName?: (name: string) => void; signal?: AbortSignal; source?: string; onCut?: () => void; isPrivate: boolean }): Promise<number> {
  const prompt = buildPrompt(o.theme, o.amount, o.avoid, !!o.onName, o.source);
  return streamItems({ prompt, prompts: o.amount.limit, taken: o.avoid, onItem: o.onItem, onName: o.onName, signal: o.signal, onCut: o.onCut, isPrivate: o.isPrivate });
}

/** More prompts and finals on top of `pack`, never one of its own, of those already written this time or of `others` (every other pack's). */
export function moreItems(pack: SnarkPack, others: readonly string[], run: MoreRun<SnarkItem>): Promise<number> {
  const have = [...run.avoid.map((i) => i.prompt), ...packTexts(pack)];
  const prompt = morePrompt({ name: pack.name, blurb: pack.blurb, about: pack.about, have, others }, run, 'prompts with stock answers, and finals,', withFinals);
  return streamItems({ prompt, prompts: run.amount.limit, taken: [...have, ...others], onItem: run.onItem, signal: run.signal, onCut: run.onCut, isPrivate: run.isPrivate ?? pack.private === true });
}

/** The prompts one "Fill in stock answers" asks about: missing ones not already answered on screen. */
export function toFill(pack: SnarkPack, done: readonly Stock[] = []): string[] {
  const answered = new Set(done.map(itemKey));
  return missingStock(pack).filter((q) => !answered.has(promptKey(q))).slice(0, FILL_BATCH);
}

export function fillPrompt(pack: SnarkPack, ask: readonly string[], steer: string): string {
  // The pack's text sits in blocks of pack text; each prompt line is as the reply must quote it.
  const parts = [packBlock('The pack', 'pack', headLines(pack.name, aboutOf(pack.about ?? pack.blurb)))];
  parts.push(packBlock(`Write a stock answer for each of these ${ask.length} prompts`, 'prompts', ask.map((q) => packText(q))));
  if (steer.trim()) parts.push(`The player asks for: ${steer.trim()}`);
  return parts.join('\n\n');
}

/** "🧙 Fill in stock answers": one for each prompt toFill lists, matched back to the pack's own prompt text. */
export function fillStock(pack: SnarkPack, run: MoreRun<Stock>): Promise<number> {
  const ask = toFill(pack, run.avoid);
  const byKey = new Map(ask.map((q) => [promptKey(sentence(q)), q]));
  const read = (line: string): Stock | null => {
    const [q, a, ...extra] = cells(bare(line).body);
    const prompt = byKey.get(promptKey(sentence(q ?? '')));
    const safety = sentence(a ?? '');
    return prompt && !extra.length && stockOk(safety) ? { prompt, safety } : null;
  };
  return streamMore({
    system: FILL_SYSTEM, prompt: fillPrompt(pack, ask, run.steer), count: ask.length, maxTokens: SERVER_MAX_TOKENS, isPrivate: run.isPrivate ?? pack.private === true,
    read, keyOf: itemKey, taken: run.avoid.map(itemKey), onItem: run.onItem, signal: run.signal, onCut: run.onCut,
  });
}

/** "Fix": a prompt with its stock answer, or a final with its house lines (about 50 tokens), and its number. */
export const FIX = fixFrom(CHANGE, { tokens: 70, role: 'a prompt comes back as a prompt with its own stock answer ("Prompt | stock answer"), and a final as a final with its own three house lines' });
