// "🧙 Ask the wizard" for Don't Say It: the system prompt carries the quality bar, and each
// streamed `Word: one, two, three, four, five` line becomes a card the moment it arrives, kept
// only when it passes the same rules as every other card (cards.ts) and its word is new.
import { inUse, morePrompt, streamMore, type MoreRun } from '../../lib/addMore';
import type { TabooCard, TabooPack } from '../../lib/packTypes';
import { cardId, cardLine, key, parseCards } from './cards';
import type { ChangeGame } from '../../lib/wizardChange';
import { askedFor, withNameAsk } from '../../lib/wizardAsk';
import { amountLine, mostFor, type Amount, type CapRange } from '../../lib/cap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import { fixFrom } from '../../lib/fixCards';

export const THEME_CHIPS = ['Food & drink', 'Movies & TV', 'Music', 'Sports', 'Around the house', 'Animals', 'Travel', 'School & work', '2000s throwback', 'After dark'];

/** A card's line, a word and five banned ones: about 20 tokens. */
const MOST = mostFor(SERVER_MAX_TOKENS, 20);
/** "Make a pack": the cap on one run. */
export const MAKE_RANGE: CapRange = { start: 30, min: 10, max: 60, step: 5, most: MOST };
/** "🧙 Add more" on a pack: the cap on one run. */
export const MORE_RANGE: CapRange = { start: 15, min: 5, max: 40, step: 5, most: MOST };

export const SYSTEM = `You write cards for Don't Say It, a party game in the style of Taboo. Two teams take turns; the describer gets their team to say the word on the card without saying the word itself or any of the five banned words under it.

Output format: one card per line, nothing else, exactly as
Word: Banned one, Banned two, Banned three, Banned four, Banned five
No numbering, headings, quotes, blank lines or commentary.

Examples:
Pizza: Cheese, Slice, Pepperoni, Italian, Delivery
Beach: Sand, Ocean, Waves, Sunscreen, Towel

Every card must meet all of these:
1. The word is something most of the room knows: players are adults in their 20s at a US house party. 1 to 3 words; Title Case for names ("Taylor Swift"), sentence case otherwise ("Road trip").
2. Exactly 5 banned words, each 1 to 3 words and all different: the five most obvious clues, the first things anyone would say to describe the word, so the game is hard in the fun way.
3. No banned word contains the word or sits inside it ("Pizza" cannot ban "Pizzas" or "Pizza slice").
4. For cheeky or adult themes: cheeky, never explicit.
Never repeat a word or use the examples.`;

/** The prompt for as many cards as `amount` says from the player's `request`, never using any word in `avoid`; `named`: ask for a pack name too. */
export function buildPrompt(request: string, amount: Amount, avoid: readonly string[], named = false, source = ''): string {
  const parts = withNameAsk([askedFor(request, 'a mix of everything', source), amountLine(amount, 'cards')], named);
  const used = inUse(avoid, 'These words are already on cards, so never use them again');
  if (used) parts.push(used);
  return parts.join('\n\n');
}

/** One streamed line to a card, or null when it is not a valid one (cards.ts decides). */
export function readCard(line: string): TabooCard | null {
  return parseCards(line.replace(/[.;]+\s*$/, '')).cards[0] ?? null;
}

/**
 * Streams up to `amount.limit` new cards for the player's request, never one whose word is in `avoid`
 * (every word on the phone and on screen: a word is never in two packs) or repeated. With
 * `onName`, Fizzwick also suggests the pack's name, handed there.
 */
export function generateCards(o: { theme: string; amount: Amount; avoid: readonly string[]; onCard: (c: TabooCard) => void; onName?: (name: string) => void; signal?: AbortSignal; source?: string; onCut?: () => void; isPrivate: boolean }): Promise<number> {
  return streamMore({
    system: SYSTEM, prompt: buildPrompt(o.theme, o.amount, o.avoid, !!o.onName, o.source),
    count: o.amount.limit, maxTokens: SERVER_MAX_TOKENS, read: readCard, keyOf: cardId, taken: o.avoid.map(key), onItem: o.onCard, onName: o.onName, signal: o.signal, onCut: o.onCut, isPrivate: o.isPrivate,
  });
}

/** "Ask for changes" on the review of Fizzwick's cards; the avoid list is every other word on the phone. */
export const CHANGE: ChangeGame<TabooCard, string> = {
  system: SYSTEM, max: MAKE_RANGE.max,
  first: (request, amount) => buildPrompt(request, amount, []),
  line: cardLine, read: (line) => readCard(line), keyOf: cardId,
  describe: (c) => `${c.all} cards`, avoidLine: (w) => w, avoidKey: key,
};

/** More cards on top of `pack`, never a word of its own, of those already written this time or of `others` (every other pack's words). */
export function moreCards(pack: TabooPack, others: readonly string[], run: MoreRun<TabooCard>): Promise<number> {
  const have = [...run.avoid, ...pack.cards].map((c) => c.word);
  return streamMore({
    system: SYSTEM,
    prompt: morePrompt({ name: pack.name, blurb: pack.blurb, about: pack.about, have, others, listed: 'their words' }, run, 'cards'),
    count: run.amount.limit, maxTokens: SERVER_MAX_TOKENS, read: readCard, keyOf: cardId, taken: [...have, ...others].map(key), onItem: run.onItem, signal: run.signal, onCut: run.onCut, isPrivate: run.isPrivate ?? pack.private === true,
  });
}

/** "Fix": a card as a line (about 20 tokens) and its number. */
export const FIX = fixFrom(CHANGE, { tokens: 32, role: 'each card comes back as a word with its own five banned words, the five most obvious clues for it' });
