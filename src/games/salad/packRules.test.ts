import { describe, expect, it } from 'vitest';
import { sanitizeSaladSecrets } from './packRules';
import type { Secret } from './words';

const secret: Secret = {
  answer: 'Taco', category: 'thing', level: 'easy', also: ['Tacos'],
  words: { noun: ['a shell', 'a tortilla', 'a handheld meal'], adjective: ['crunchy', 'folded', 'spicy'] },
};

describe('sanitizeSaladSecrets', () => {
  it('keeps valid secrets and unique aliases', () => {
    expect(sanitizeSaladSecrets([{ ...secret, also: [' Taco ', 'Tacos', 'TACOS'] }]))
      .toEqual({ secrets: [secret], skipped: [] });
  });

  it('requires opening slots', () => {
    const { skipped } = sanitizeSaladSecrets([{ ...secret, words: { noun: secret.words.noun } }]);
    expect(skipped[0].reason).toMatch(/opening frame/);
  });

  it.each(['a taco', 'some TACOS'])('rejects leaking clues (%s)', (clue) => {
    const raw = { ...secret, words: { ...secret.words, noun: ['a shell', 'a tortilla', clue] } };
    expect(sanitizeSaladSecrets([raw]).skipped[0].reason).toMatch(/answer or accepted variant/);
  });

  it('dedupes normalised answers and aliases', () => {
    const { secrets, skipped } = sanitizeSaladSecrets([
      secret,
      { ...secret, answer: 'The TÁCO', also: ['Street food'] },
      { ...secret, answer: 'TACOS', also: [] },
      { ...secret, answer: 'Burrito', also: ['TÁCO'] },
      { ...secret, answer: 'Street Food', also: [] },
    ]);
    expect(secrets.map((s) => s.answer)).toEqual(['Taco', 'Street Food']);
    expect(skipped.map(({ index }) => index)).toEqual([1, 2, 3]);
  });

  it('rejects invalid categories and levels', () => {
    const { skipped } = sanitizeSaladSecrets([{ ...secret, category: 'animal' }, { ...secret, level: 'expert' }]);
    expect(skipped.map((item) => item.reason)).toEqual(['unknown category', 'unknown difficulty']);
  });
});
