// Forgiving search over short texts (Community pack names, descriptions, usernames): every word
// typed must be found, whole, as a start, inside a word or with a slip of the keys ("pokmon",
// "leauge"); spaces and accents do not matter ("heads down" finds "Headsdown"), and a short word
// finds a name by its initials ("zzz" finds "Zenless Zone Zero"). Pure.

export interface Field { text: string; weight: number }

const wordsOf = (s: string): string[] =>
  s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * How many slips turn `typed` into `word` or, for a word still being typed, into its start: a
 * letter missing, extra, wrong, or two swapped. More than `max` reads as `max + 1`.
 */
export function slips(typed: string, word: string, max: number): number {
  const w = word.slice(0, typed.length + max);
  let before: number[] = [];
  let row = Array.from({ length: w.length + 1 }, (_, j) => j);
  for (let i = 1; i <= typed.length; i++) {
    const next = [i];
    for (let j = 1; j <= w.length; j++) {
      const same = typed[i - 1] === w[j - 1];
      let n = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && typed[i - 1] === w[j - 2] && typed[i - 2] === w[j - 1]) n = Math.min(n, before[j - 2] + 1);
      next.push(n);
    }
    if (Math.min(...next) > max) return max + 1;
    before = row;
    row = next;
  }
  return Math.min(...row, max + 1);
}

/** What a word found with one slip is worth; less than any found as typed, but for a scrap inside a word. */
export const SLIP = 0.3;

/** How well one typed word fits one word of a text: 0 (not at all) to 1 (the same). */
function wordScore(typed: string, word: string): number {
  if (word === typed) return 1;
  if (word.startsWith(typed)) return 0.85;
  if (typed.length >= 2 && word.includes(typed)) return typed.length > 3 ? 0.65 : 0.35;
  const max = typed.length >= 7 ? 2 : typed.length >= 4 ? 1 : 0;
  // The first letter is nearly always right, and asking for it keeps chance finds out.
  if (!max || word[0] !== typed[0] || word.length < typed.length - max) return 0;
  const n = slips(typed, word, max);
  return n <= max ? SLIP - 0.1 * (n - 1) : 0;
}

/** How well the texts answer a search, 0 for not at all; an empty search is answered by everything. */
export function searchScore(query: string, fields: readonly Field[]): number {
  const typed = wordsOf(query);
  if (!typed.length) return query.trim() ? 0 : 1;
  const joined = typed.join('');
  const read = fields.map(({ text, weight }) => ({ words: wordsOf(text), weight }));
  // Every word typed counts with its best find.
  let sum = 0;
  let all = true;
  for (const t of typed) {
    const best = Math.max(0, ...read.map(({ words, weight }) => weight * Math.max(0, ...words.map((w) => wordScore(t, w)))));
    if (!best) all = false;
    sum += best;
  }
  const byWords = all ? sum / typed.length : 0;
  // The whole search with the spaces taken out, and the initials of a text.
  const byWhole = Math.max(0, ...read.map(({ words, weight }) => {
    const run = words.join('');
    if (run === joined) return weight * 1.1;
    if (joined.length >= 3 && run.startsWith(joined)) return weight * 0.9;
    if (joined.length >= 4 && run.includes(joined)) return weight * 0.6;
    const initials = words.map((w) => w[0]).join('');
    return typed.length === 1 && joined.length >= 2 && words.length >= 2 && initials.startsWith(joined) ? weight * (initials === joined ? 0.8 : 0.5) : 0;
  }));
  return Math.max(byWords, byWhole);
}
