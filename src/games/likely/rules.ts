// What makes a Most Likely To prompt usable: the content gate's rules (src/lib/content.test.ts),
// shared by the pack editor, "Make a pack" (pasted lists), the wizard and pack files
// (src/lib/listPack.ts). The app shows "Who's most likely to" in front of each prompt and "?" after
// it, so a pack stores only the rest ("forget their own birthday").
import { stripEnd, type ListSpec } from '../../lib/listSpec';
import type { PackLines } from '../../lib/packLines';

/** Characters in one prompt, at most. */
export const PROMPT_MAX = 80;
/** Words in one prompt, at least and at most. */
export const WORDS_MIN = 2;
export const WORDS_MAX = 12;

/** A leading "Who's most likely to", "Who is most likely to" or "Most likely to" (with a comma or colon after it). */
const LEAD = /^(?:who(?:['’]s|\s+is)?\s+)?most\s+likely\s+to\b[\s,:]*/i;
/** What a stored prompt may not start with. */
const ODD_START = /^(?:who|most\s+likely)\b/i;
/** Closing punctuation tidying drops (as Would You Rather's does). */
const CLOSERS = '.,;:!?…';

/** A prompt ignoring case, spacing and punctuation: equal keys are the same prompt. */
export const likelyKey = (p: string): string => p.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
const words = (p: string): number => likelyKey(p).split(' ').filter(Boolean).length;

/** A first word that is one capital then only lowercase letters or apostrophes ("Forget", "Don't"), not "DJ" or "iPhone". */
const CAPITALISED = /^[A-Z][a-z'’]*(?= |$)/;

/**
 * No leading "Who's most likely to", no closing punctuation, and a capitalised first word
 * lowercased: what follows "most likely to" is a verb, never a name. A first word like "DJ" is
 * left as it is (and then starts oddly).
 */
export function tidyLikely(p: string): string {
  const s = stripEnd(p.trim().replace(LEAD, ''), CLOSERS).trim();
  return CAPITALISED.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
}

/** Why a tidied prompt cannot be used, or '' when it can. */
export function likelyProblem(p: string): string {
  if (words(p) < WORDS_MIN) return 'too short';
  if (p.length > PROMPT_MAX || words(p) > WORDS_MAX) return 'too long';
  if (!/^[a-z]/.test(p) || ODD_START.test(p)) return 'starts oddly';
  if (/[.!?…]$/.test(p)) return 'ends in punctuation';
  return '';
}

/** A prompt as players read it. */
export const asked = (p: string): string => `Who’s most likely to ${p}?`;

export const LIKELY_LISTS: readonly ListSpec[] = [
  {
    field: 'prompts', one: 'prompt', many: 'prompts', tidy: tidyLikely, problem: likelyProblem, key: likelyKey, max: PROMPT_MAX,
    example: 'forget their own birthday', hint: '2 to 12 words; "Who’s most likely to" is shown in front and "?" after.',
  },
];

/** How a pack reads as lines for "Remake" (lib/remake.ts). */
export const remakeLines: PackLines<{ prompts: string[] }> = { what: "who's-most-likely-to prompts", lines: (p) => p.prompts };
