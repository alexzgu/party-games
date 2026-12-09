// "🧙 Ask the wizard" and "🧙 Add more" for list packs (listPack.ts): Fizzwick writes one item per
// line, each starting with its list's label ("Prompt: …", "Answer: …"; a one-list game may leave
// the label out). A line is kept only when it meets its list's rules (the content gate's) and is
// new to every pack of the game on the phone; anything else is dropped before anyone sees it.
import { inUse, morePrompt, streamMore, type MoreRun } from './addMore';
import { checked, itemKey, packItems, type ListItem, type ListPack, type ListSpec } from './listPack';
import { askedFor, withNameAsk } from './wizardAsk';
import type { ChangeGame } from './wizardChange';
import { amountLine, type Amount, type Cap } from './cap';
import type { CapRule } from './overCap';
import { SERVER_MAX_TOKENS } from './wizard';
import { fixFrom, type FixGame } from './fixCards';

export interface ListWizard {
  specs: readonly ListSpec[];
  system: string;
  /** Each list's line label, by field ("Prompt"). */
  labels: Record<string, string>;
  /** How many of each list go with `count` of the main (first) list, which gets `count` itself. */
  split: (count: number) => Record<string, number>;
}

const unquote = (s: string) => s.replace(/^["“](.*)["”]$/, '$1');

/** One streamed line to an item of the list its label names, or null when it breaks a rule. */
export function readLine(w: ListWizard, line: string): ListItem | null {
  const body = line.replace(/\*\*|`/g, '').replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '').trim();
  const m = /^([A-Za-z]+)\s*[:–—-]\s*(.*)$/.exec(body);
  const spec = m ? w.specs.find((s) => w.labels[s.field].toLowerCase() === m[1].toLowerCase()) : undefined;
  const target = spec ?? (w.specs.length === 1 ? w.specs[0] : undefined);
  if (!target) return null;
  const text = checked(target, unquote((spec ? m![2] : body).trim()));
  return text ? { field: target.field, text } : null;
}

/** An item as the line `readLine` reads: "Prompt: …". */
export const itemLine = (w: ListWizard, i: ListItem): string => `${w.labels[i.field]}: ${i.text}`;

/** "prompts and answers": the lists asked for, by name. */
const kinds = (w: ListWizard, counts: Record<string, number>): string => w.specs.filter((s) => counts[s.field]).map((s) => s.many).join(' and ');

/** "30 prompts and 120 answers" (a list asked for none is left out). */
export const askLine = (w: ListWizard, counts: Record<string, number>): string =>
  w.specs.filter((s) => counts[s.field]).map((s) => `${counts[s.field]} ${counts[s.field] === 1 ? s.one : s.many}`).join(' and ');

/** The review's rule over the cap: each list's share of it ("30 prompts and 120 answers" with several lists). */
export const listCapRule = (w: ListWizard, cap: Cap): CapRule<ListItem> | null =>
  cap === null ? null : { caps: w.split(cap), kindOf: (i) => i.field, describe: w.specs.length > 1 ? (c) => askLine(w, c) : undefined };

/** Items as the request lists them: "Prompt: …". */
const listed = (w: ListWizard, items: readonly ListItem[]): string[] => items.map((i) => itemLine(w, i));

/** The prompt's line on how many, the other lists given their share of the main list's count. */
const howMany = (w: ListWizard, a: Amount): string =>
  amountLine(a, kinds(w, w.split(a.limit)), w.specs.length > 1 ? (n) => askLine(w, w.split(n)) : undefined);

/**
 * The prompt for a new pack from the player's `request`, as many as `amount` says, never an item
 * in `avoid`; `named`: ask for a pack name too; `source`: a pack to remake (remake.ts), as its own
 * block after the request.
 */
export function buildPrompt(w: ListWizard, request: string, amount: Amount, avoid: readonly ListItem[], named = false, source = ''): string {
  const parts = withNameAsk([askedFor(request, 'a mix of everything', source), howMany(w, amount)], named);
  const used = inUse(listed(w, avoid));
  if (used) parts.push(used);
  return parts.join('\n\n');
}

interface Stream { prompt: string; counts: Record<string, number>; taken: readonly ListItem[]; onItem: (i: ListItem) => void; onName?: (name: string) => void; signal?: AbortSignal; onCut?: () => void; isPrivate: boolean }

function stream(w: ListWizard, o: Stream): Promise<number> {
  const left = { ...o.counts };
  const total = Object.values(left).reduce((n, x) => n + x, 0);
  const key = itemKey(w.specs);
  return streamMore<ListItem>({
    system: w.system, prompt: o.prompt, count: total, maxTokens: SERVER_MAX_TOKENS, isPrivate: o.isPrivate,
    read: (line) => { const i = readLine(w, line); return i && (left[i.field] ?? 0) > 0 ? i : null; },
    keyOf: key, taken: o.taken.map(key), signal: o.signal, onName: o.onName, onCut: o.onCut,
    onItem: (i) => { left[i.field]--; o.onItem(i); },
  });
}

/**
 * "Make a pack": as many of the main list (and the others to go with it) as `amount` says for the
 * player's request, never one in `avoid` (every pack's of the game, and those on screen). With
 * `onName`, Fizzwick also suggests the pack's name, handed there.
 */
export function generateItems(w: ListWizard, o: { theme: string; amount: Amount; avoid: readonly ListItem[]; onItem: (i: ListItem) => void; onName?: (name: string) => void; signal?: AbortSignal; source?: string; onCut?: () => void; isPrivate: boolean }): Promise<number> {
  return stream(w, { prompt: buildPrompt(w, o.theme, o.amount, o.avoid, !!o.onName, o.source), counts: w.split(o.amount.limit), taken: o.avoid, onItem: o.onItem, onName: o.onName, signal: o.signal, onCut: o.onCut, isPrivate: o.isPrivate });
}

/** "Ask for changes" on the review of Fizzwick's items; `max` is the most one run on the make screen asks for. */
export function changeGame(w: ListWizard, max: number): ChangeGame<ListItem> {
  const key = itemKey(w.specs);
  return {
    system: w.system, max,
    first: (request, amount) => buildPrompt(w, request, amount, []),
    line: (i) => itemLine(w, i), read: (line) => readLine(w, line), keyOf: key,
    kindOf: (i) => i.field, split: w.split, describe: (c) => askLine(w, c),
    avoidLine: (i) => itemLine(w, i), avoidKey: key,
  };
}

/** "🧙 Add more": more on top of `pack`, never one of its own, of those written this time or of `others` (every other pack's). */
export function moreItems(w: ListWizard, pack: ListPack & { private?: boolean }, others: readonly ListItem[], run: MoreRun<ListItem>): Promise<number> {
  const have = [...run.avoid, ...packItems(w.specs, pack)];
  const counts = w.split(run.amount.limit);
  const prompt = morePrompt({ name: pack.name, blurb: pack.blurb, about: pack.about, have: listed(w, have), others: listed(w, others) }, run, kinds(w, counts), w.specs.length > 1 ? (n) => askLine(w, w.split(n)) : undefined);
  return stream(w, { prompt, counts, taken: [...have, ...others], onItem: run.onItem, signal: run.signal, onCut: run.onCut, isPrivate: run.isPrivate ?? pack.private === true });
}

/** "Fix" for a list game: each card keeps its list; `tokens` a card's line and its number take, `role` what keeping a card's role means in the game. */
export const listFix = (w: ListWizard, o: { tokens: number; role?: string }): FixGame<ListItem> => fixFrom(changeGame(w, 0), o);
