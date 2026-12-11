// "Ask Claude" for Brain Freeze: the system prompt carries the quality bar, and each streamed
// line becomes a prompt the moment it arrives.
import { inUse, morePrompt, streamMore, type MoreRun } from '../../lib/addMore';
import type { QuickPack } from '../../lib/packTypes';
import { promptKey } from './logic';
import { cleanPrompt, promptError, promptLine } from './parse';
import type { ChangeGame } from '../../lib/wizardChange';
import { askedFor, withNameAsk } from '../../lib/wizardAsk';
import { amountLine, mostFor, type Amount, type CapRange } from '../../lib/cap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import { fixFrom } from '../../lib/fixCards';

export const THEME_CHIPS = ['Food & drink', 'Movies & TV', 'Music', 'Sports', 'Around the house', 'Animals', 'Travel', 'School & work', '2000s throwback', 'After dark'];

export const SYSTEM = `You write prompts for a fast party game. A player has 5 seconds to name 3 things that fit the prompt, out loud. The app shows each prompt after the words "Name 3", so you write only the part after them.

Output format: one prompt per line, nothing else. No numbering, no "Name 3", no quotes, no punctuation at the end, no commentary.

Examples:
things you'd find in a fridge
words that rhyme with night
songs by Taylor Swift
excuses for being late

Every prompt must meet all of these:
1. 2 to 8 words, starting with a lowercase word (names keep their capitals inside the prompt).
2. Easy to start, hard to finish in 5 seconds: everyone in the room knows at least 3 answers, but they are specific enough that people blank under pressure.
3. Players are adults in their 20s at a US house party. Widely known topics, no trivia that only experts know.
4. For cheeky or adult themes: cheeky, never explicit.
Mix easy and harder prompts. Never repeat a prompt or use the examples.`;

/** The prompt for as many prompts as `amount` says from the player's `request`, never one in `avoid` (every pack's: a prompt is never in two packs); `named`: ask for a pack name too. */
export function buildPrompt(request: string, avoid: readonly string[], amount: Amount, named = false, source = ''): string {
  let p = withNameAsk([askedFor(request, 'a mix of everything', source), amountLine(amount, 'prompts')], named).join('\n');
  const used = inUse(avoid);
  if (used) p += `\n${used}`;
  return p;
}

/**
 * Streams new prompts for the player's request, skipping duplicates of `existing` (those on screen
 * and every pack's on the phone) and of each other. With `onName`, Fizzwick also suggests the
 * pack's name, handed there.
 */
export async function generatePrompts(opts: { theme: string; /** How many (cap.ts `amountFor`); its `limit` is the most handed over. */ amount: Amount; existing: string[]; onPrompt: (p: string) => void; onName?: (name: string) => void; signal?: AbortSignal; source?: string; onCut?: () => void; isPrivate: boolean }): Promise<void> {
  const seen = new Set(opts.existing.map(promptKey));
  // The stream stops once the limit is reached (`streamMore`).
  await streamMore<string>({
    system: SYSTEM,
    prompt: buildPrompt(opts.theme, opts.existing, opts.amount, !!opts.onName, opts.source),
    count: opts.amount.limit, maxTokens: SERVER_MAX_TOKENS, isPrivate: opts.isPrivate,
    read: (line) => { const p = cleanPrompt(line); return p && !promptError(p, []) ? p : null; }, keyOf: promptKey, taken: seen,
    onItem: opts.onPrompt, onName: opts.onName, signal: opts.signal, onCut: opts.onCut,
  });
}

/** A prompt's line, 2 to 8 words: about 12 tokens. */
const PROMPT_TOKENS = 12;
/** "Make a pack": the cap on one run. */
export const MAKE_RANGE: CapRange = { start: 30, min: 5, max: 60, step: 5, most: mostFor(SERVER_MAX_TOKENS, PROMPT_TOKENS) };

/** "🧙 Add more" on a pack: how many prompts to ask for. */
export const MORE_RANGE: CapRange = { start: 15, min: 5, max: 40, step: 5, most: mostFor(SERVER_MAX_TOKENS, PROMPT_TOKENS) };

const readPrompt = (line: string) => {
  const p = cleanPrompt(line);
  return p && !promptError(p, []) ? p : null;
};

/** "Ask for changes" on the review of Fizzwick's prompts. */
export const CHANGE: ChangeGame<string> = {
  system: SYSTEM, max: MAKE_RANGE.max,
  first: (request, amount) => buildPrompt(request, [], amount),
  line: promptLine, read: (line) => readPrompt(line), keyOf: promptKey,
  describe: (c) => `${c.all} prompts`, avoidLine: promptLine, avoidKey: promptKey,
};

/**
 * More prompts on top of `pack`, never one of its prompts, of those already written this time or
 * of `others` (every other pack's prompts: a prompt is never in two packs).
 */
export function morePrompts(pack: QuickPack, others: readonly string[], run: MoreRun<string>): Promise<number> {
  const have = [...run.avoid, ...pack.prompts];
  return streamMore({
    system: SYSTEM,
    prompt: morePrompt({ name: pack.name, blurb: pack.blurb, about: pack.about, have, others }, run, 'prompts'),
    count: run.amount.limit, maxTokens: SERVER_MAX_TOKENS, read: readPrompt, keyOf: promptKey, taken: [...have, ...others].map(promptKey), onItem: run.onItem, signal: run.signal, onCut: run.onCut, isPrivate: run.isPrivate ?? pack.private === true,
  });
}

/** "Fix": a prompt as a line (about 12 tokens) and its number. */
export const FIX = fixFrom(CHANGE, { tokens: 20 });
