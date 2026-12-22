// A change that finds no room on this phone never looks saved: every pack editor saves through its
// game's store (`putAll` in content.ts), which says so and stores nothing; the editor then keeps
// the change where it was made with `NO_ROOM`, and its Share waits. Fake storage only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customBrawl, customDecks, customGibberish, customHand, customLikely, customQuick, customQuiz, customRather, customSketch, customSnark, customSpectra, customTaboo, customTrivia } from './content';
import * as content from './content';
import { NO_ROOM } from './packfile';

let full = false;
beforeEach(() => {
  const mem = new Map<string, string>();
  full = false;
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error('full'); mem.set(k, v); }, removeItem: (k: string) => mem.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

// The stores behind the eight pack editors (Doodle Brawl, Bad Hand, Sketchy, Would You Rather,
// Smarty Pants and Most Likely To share ListPackEditor).
const STORES = { customDecks, customSpectra, customGibberish, customQuick, customSnark, customTaboo, customQuiz, customBrawl, customHand, customSketch, customRather, customTrivia, customLikely };

// Use real pack shapes so a successful save also passes each store's read validation.
const examples = {
  customDecks: content.wordDecks, customSpectra: content.spectrumPacks, customGibberish: content.gibberishPacks,
  customQuick: content.quickPacks, customSnark: content.snarkPacks, customTaboo: content.tabooPacks,
  customQuiz: content.quizBoards, customBrawl: content.brawlPacks, customHand: content.handPacks,
  customSketch: content.sketchPacks, customRather: content.ratherPacks, customTrivia: content.triviaPacks,
  customLikely: content.likelyPacks,
};

describe('a content save with no room', () => {
  it.each(Object.entries(STORES))('in %s says so and leaves the pack as it was saved', (key, store) => {
    const example = examples[key as keyof typeof examples]()[0];
    const put = (p: { id: string; name: string; blurb: string }) => store.put({ ...example, ...p } as never);
    expect(put({ id: 'my-pack', name: 'Before', blurb: '' })).toBe(true);
    full = true;
    expect(put({ id: 'my-pack', name: 'After', blurb: '' })).toBe(false);
    expect(store.all().map((p) => p.name)).toEqual(['Before']);
  });

  it('is told in the words every save that found no room uses', () => {
    expect(NO_ROOM).toBe('There is no room left on this device to save that. Nothing was changed.');
  });
});
