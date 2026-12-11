// What of the player's private packs a wizard request about another pack must never carry. A
// private pack's cards go to Fizzwick only in requests about that pack itself (Add more, Fix,
// changes on it, a Remake of it); every list of what other packs already use leaves them out
// (addMore.ts `sendable`). Repeats of them are still dropped on the phone after the reply, since
// each game's own duplicate check reads every pack.
import {
  customBrawl, customDecks, customGibberish, customHand, customLikely, customQuick, customQuiz, customRather, customSketch, customSnark, customSpectra, customTaboo, customTrivia,
} from './packs/stores';
import { packText } from './packText';

/** Every store of the player's packs, for every game with packs of its own. */
const STORES: readonly { saved(): readonly object[] }[] = [
  customDecks, customSpectra, customGibberish, customQuiz, customQuick, customSnark, customTaboo, customBrawl, customHand, customSketch, customRather, customTrivia, customLikely,
];

/** What a pack carries beside its cards (its name, description, marks): never a card's text. */
const META = new Set(['id', 'name', 'blurb', 'emoji', 'added', 'about', 'custom', 'shared', 'private', 'fromLibrary', 'communityId']);

/** Text compared as words: case, punctuation and spacing aside, with a space at each end so only whole words match. */
export const words = (s: string): string => ` ${packText(s, Infinity).toLowerCase().replace(/[^\p{L}\p{N}']+/gu, ' ').trim()} `;

/** Every string inside `x` (a card, a list of them, a Snark Tank pack's stock answers). */
function strings(x: unknown, out: string[]): string[] {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) for (const y of x) strings(y, out);
  else if (x && typeof x === 'object') for (const y of Object.values(x)) strings(y, out);
  return out;
}

/** The text of every card in the player's private packs, every game's, as `words` reads it. */
export function privateTexts(): string[] {
  const out = new Set<string>();
  for (const store of STORES) {
    for (const pack of store.saved()) {
      if ((pack as { private?: unknown }).private !== true) continue;
      const cards = Object.entries(pack).filter(([k]) => !META.has(k)).map(([, v]) => v);
      for (const s of strings(cards, [])) {
        const w = words(s);
        if (w.trim()) out.add(w);
      }
    }
  }
  return [...out];
}

/** True when `line` holds the text of a card of a private pack (`texts`, from `privateTexts`), as whole words. */
export const holdsPrivate = (line: string, texts: readonly string[]): boolean => {
  if (!texts.length) return false;
  const w = words(line);
  return texts.some((t) => w.includes(t));
};
