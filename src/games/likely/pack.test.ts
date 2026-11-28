import { describe, expect, it } from 'vitest';
import { pickedPacks, roomPrompts } from './pack';
import { likelyKey } from './rules';

describe('Most Likely To prompt pool', () => {
  const packs = [
    { id: 'mine', name: 'Mine', blurb: '', prompts: ['text the wrong person', 'nap at a party', 'Text the wrong person'] },
    { id: 'classic', name: 'Classic', blurb: '', prompts: ['adopt a third cat'] },
    { id: 'after-dark', name: 'After Dark', blurb: '', prompts: ['wink at a stranger'] },
  ];

  it("asks only the picked packs' prompts, never one twice", () => {
    const keys = (ps: string[]) => ps.map(likelyKey).sort();
    expect(keys(roomPrompts(packs, ['mine', 'after-dark']))).toEqual(keys(['text the wrong person', 'nap at a party', 'wink at a stranger']));
  });

  it('falls back to Classic alone when none of the picks exists', () => {
    expect(pickedPacks(packs, ['gone']).map((p) => p.id)).toEqual(['classic']);
    expect(roomPrompts(packs, ['gone'])).toEqual(['adopt a third cat']);
  });
});
