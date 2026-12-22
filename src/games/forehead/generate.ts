// "🧙 Ask the wizard" for Heads Down: the player's request in, recognisable party words streamed out.
import { streamLines } from '../../lib/claude';
import { inUse, morePrompt, streamMore, type MoreRun } from '../../lib/addMore';
import type { WordDeck } from '../../lib/packTypes';
import { cleanLine, itemKey, wordLine } from './words';
import type { ChangeGame } from '../../lib/wizardChange';
import { askedFor, NAME_WORDS, withNameAsk } from '../../lib/wizardAsk';
import { amountLine, mostFor, type Amount, type CapRange } from '../../lib/cap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import { isEmojiGrapheme } from '../../lib/coverArt';
import { isIcon } from '../../lib/icon';
import { headLines, packBlock } from '../../lib/packText';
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
export function buildPrompt(request: string, amount: Amount, avoid: readonly string[], named = false, source = '', icon = false): string {
  const parts = withNameAsk([askedFor(request, 'anything fun', source), amountLine(amount, 'items')], named && !icon);
  if (icon) {
    const first = named ? `Start with "Name: " and a short Title Case name (1 to ${NAME_WORDS} words). On the next line` : 'On the first line';
    parts.push(`${first} write "Icon: " followed by exactly one emoji specific to this category. Avoid generic sparkles or stars. These headers are the only exception to the output rules. Then write the items, without emoji.`);
  }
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
  /** For new decks only, even if the player supplied a name. */
  onIcon?: (emoji: string) => void;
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
  let offeredIcon = false;
  await streamLines({
    system: o.onIcon ? SYSTEM + '\nInclude the requested pack headers before the items. Only the Icon header may contain emoji.' : SYSTEM,
    prompt: buildPrompt(o.theme, o.amount, o.avoid, !!o.onName, o.source, !!o.onIcon),
    signal: o.signal,
    onName: o.onName,
    onCut: o.onCut,
    isPrivate: o.isPrivate,
    maxTokens: SERVER_MAX_TOKENS,
    onLine: (line) => {
      // Keep malformed and duplicate headers out of the word list too.
      const header = /^\s*(?:[-*•#>]+\s*)?(?:pack\s+)?(?:icon|emoji)\s*[:：]\s*(.*)$/i.exec(line.replace(/\*\*|__|`/g, ''));
      if (header) {
        const glyph = header[1].trim();
        if (n === 0 && !offeredIcon && glyph !== '✨' && isIcon(glyph) && isEmojiGrapheme(glyph)) {
          offeredIcon = true;
          o.onIcon?.(glyph);
        }
        return;
      }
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

/** The editor sends only the name, never the words or the local picture. */
export async function suggestIcons(name: string, current: string, signal: AbortSignal): Promise<string[]> {
  const choices = new Set<string>();
  await streamLines({
    system: 'Suggest three distinct emoji for this party pack category. Use one emoji per line, no labels or other text. Avoid generic stars and sparkles.',
    prompt: packBlock('Choose icons to match this pack name', 'pack', headLines(name)),
    tier: 'fast', maxTokens: 128, isPrivate: true, signal,
    onLine(line) {
      const glyph = line.trim();
      if (choices.size < 3 && glyph !== current && isIcon(glyph) && isEmojiGrapheme(glyph)) choices.add(glyph);
    },
  });
  return [...choices];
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
