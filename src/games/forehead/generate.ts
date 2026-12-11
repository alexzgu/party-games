// "🧙 Ask the wizard" for Heads Down: the player's request in, recognisable party words streamed out.
import { streamLines } from '../../lib/claude';
import { inUse, morePrompt, streamMore, type MoreRun } from '../../lib/addMore';
import type { WordDeck } from '../../lib/packTypes';
import { cleanLine, itemKey, wordLine } from './words';
import type { ChangeGame } from '../../lib/wizardChange';
import { askedFor, withNameAsk } from '../../lib/wizardAsk';
import { amountLine, mostFor, type Amount, type CapRange } from '../../lib/cap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import { fixFrom } from '../../lib/fixCards';

export const THEME_CHIPS = [
  '90s kids', 'Disney', 'Reality TV', 'Famous duos', 'Things at a wedding', 'Superheroes',
  'Breakfast foods', 'Board games', 'Pop divas', 'Road trip', 'Fast food', 'Halloween',
  'Office life', 'Dog breeds', 'Dance moves', 'Cartoons',
];

export const SYSTEM = `You write cards for Heads Down, a Heads Up-style party game. One player holds the phone to their forehead without seeing the card; friends shout clues until they guess it.

Write items that a group of adults in their 20s at a house party would instantly recognise and could clue within a few seconds: well-known names, titles, things, places and phrases. Mix the difficulty: about 60% easy (nearly everyone gets it at once), 30% medium and 10% hard (a real stretch, still widely known); skip anything obscure, niche or that needs explaining.

Format, strictly:
- One item per line, nothing else: no numbering, bullets, quotes, emoji, headings, notes or blank lines.
- Title Case, at most 4 words, no subtitles or colons.
- No duplicates or near-duplicates, and no item that gives away another.`;

/** The prompt for as many items as `amount` says from the player's `request`, never one in `avoid`; `named`: ask for a pack name too; `source`: a pack to remake (lib/remake.ts). */
export function buildPrompt(request: string, amount: Amount, avoid: readonly string[], named = false, source = ''): string {
  const parts = withNameAsk([askedFor(request, 'anything fun', source), amountLine(amount, 'items')], named);
  const used = inUse(avoid.slice(-200), 'More in the same spirit as the items below, but none of them again (not even reworded)');
  if (used) parts.push(used);
  return parts.join('\n\n');
}

/** A word's line is at most 4 words: about 8 tokens, newline included. */
const MOST = mostFor(SERVER_MAX_TOKENS, 8);
/** "Make a pack": the cap on one run. */
export const MAKE_RANGE: CapRange = { start: 40, min: 20, max: 80, step: 10, most: MOST };

/** "Ask for changes" on the review of Fizzwick's words. */
export const CHANGE: ChangeGame<string> = {
  system: SYSTEM, max: MAKE_RANGE.max,
  first: (request, amount) => buildPrompt(request, amount, []),
  line: wordLine, read: (line) => cleanLine(line), keyOf: itemKey,
  describe: (c) => `${c.all} items`, avoidLine: wordLine, avoidKey: itemKey,
};

export interface GenerateOptions {
  theme: string;
  /** How many (cap.ts `amountFor`); its `limit` is the most handed over. */
  amount: Amount;
  /** Words already in the target deck or already generated; never repeated. */
  avoid: readonly string[];
  onItem: (item: string) => void;
  /** When given, Fizzwick also suggests the pack's name, handed here. */
  onName?: (name: string) => void;
  signal: AbortSignal;
  /** A pack to remake, as its source block (lib/remake.ts). */
  source?: string;
  /** The reply was cut off by the token limit. */
  onCut?: () => void;
  /** The request holds a private pack's text. */
  isPrivate: boolean;
}

export async function generateWords(o: GenerateOptions): Promise<void> {
  const seen = new Set(o.avoid.map(itemKey));
  let n = 0;
  await streamLines({
    system: SYSTEM,
    prompt: buildPrompt(o.theme, o.amount, o.avoid, !!o.onName, o.source),
    signal: o.signal,
    onName: o.onName,
    onCut: o.onCut,
    isPrivate: o.isPrivate,
    maxTokens: SERVER_MAX_TOKENS,
    onLine: (line) => {
      const item = cleanLine(line);
      if (!item || n >= o.amount.limit) return;
      const k = itemKey(item);
      if (!k || seen.has(k)) return;
      seen.add(k);
      n++;
      o.onItem(item);
    },
  });
}

/** "🧙 Add more" on a pack: how many words to ask for. */
export const MORE_RANGE: CapRange = { start: 20, min: 10, max: 80, step: 10, most: MOST };

/** More words on top of `deck`, never one of its words or of those already written this time. */
export function moreWords(deck: WordDeck, run: MoreRun<string>): Promise<number> {
  const have = [...run.avoid, ...deck.words];
  return streamMore({
    system: SYSTEM,
    prompt: morePrompt({ name: deck.name, blurb: deck.blurb, about: deck.about, have }, run, 'items'),
    count: run.amount.limit, maxTokens: SERVER_MAX_TOKENS, read: cleanLine, keyOf: itemKey, taken: have.map(itemKey), onItem: run.onItem, signal: run.signal, onCut: run.onCut, isPrivate: run.isPrivate ?? deck.private === true,
  });
}

/** "Fix": a word as a line (about 8 tokens) and its number. */
export const FIX = fixFrom(CHANGE, { tokens: 16 });
