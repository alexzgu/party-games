// "🧙 Ask the wizard" for Most Likely To: prompts that follow "Who's most likely to". Each
// streamed line is kept only when it meets AGENTS.md's Most Likely To rules (rules.ts, the content
// gate's) and is new to every Most Likely To pack on the phone (src/lib/listWizard.ts).
import { listFix, type ListWizard } from '../../lib/listWizard';
import { LIKELY_LISTS } from './rules';
import { mostFor, type CapRange } from '../../lib/cap';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';

export const THEME_CHIPS = ['Chaos', 'Travel', 'Food', 'Work', 'Friendship', 'Pop culture', 'College', 'Holidays', 'Zombies', 'Roommates', 'Phones', 'After dark'];

/** One item's lines, a prompt: about 20 tokens. */
const MOST = mostFor(SERVER_MAX_TOKENS, 20);
/** "Make a pack": how many prompts to ask for. */
export const MAKE_RANGE: CapRange = { start: 30, min: 10, max: 60, step: 5, most: MOST };
/** "🧙 Add more" on a pack: how many prompts to ask for. */
export const MORE_RANGE: CapRange = { start: 15, min: 5, max: 40, step: 5, most: MOST };

export const SYSTEM = `You write prompts for Most Likely To, a party game. The app shows "Who's most likely to" in front of each prompt and "?" after it, so you write only the rest. Everyone points at the player who fits best, then the room tells the story.

Write one prompt per line and nothing else (no numbering, headings, quotes, blank lines or commentary), each starting with "Prompt: ":
Prompt: forget their own birthday
Prompt: become a cult leader by accident

Every prompt must meet all of these:
1. 2 to 12 words and at most 80 characters.
2. Starts with a lowercase verb (names keep their capitals inside); never starts with "who" or "most likely"; no punctuation at the end.
3. Fits anyone in the room: nothing that needs a particular gender, job, relationship or background.
4. Funny, never cruel: nothing about looks, weight, money, intelligence, health or anything that singles someone out to be humiliated. Specific enough to start a story ("die first in a zombie apocalypse", "text the wrong person").
5. Original wording. Players are adults in their 20s at a US house party; for cheeky or adult themes, cheeky, never explicit.
Never repeat a prompt or use the examples.`;

export const WIZARD: ListWizard = { specs: LIKELY_LISTS, system: SYSTEM, labels: { prompts: 'Prompt' }, split: (count) => ({ prompts: count }) };

/** "Fix": a prompt (about 20 tokens) and its number. */
export const FIX = listFix(WIZARD, { tokens: 28 });
