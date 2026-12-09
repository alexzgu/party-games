import { describe, expect, it } from 'vitest';
import type { TabooPack } from '../../lib/content';
import type { Played, Turn } from './state';
import { learnTargetFor, STEER_MAX, steerFrom } from './learn';

const pack = (id: string, name = id): TabooPack => ({ id, name, blurb: '', cards: [] });
const played = (word: string, mark: Played['mark'], packId?: string): Played => ({
  word, banned: ['a', 'b', 'c', 'd', 'e'], mark, ...(packId !== undefined ? { packId } : {}),
});
const turn = (team: 0 | 1, cards: Played[]): Turn => ({ team, cards });
const isBuiltin = (id: string) => id === 'classic' || id === 'pop-culture';

describe("Don't Say It learn-from-a-round", () => {
  it('returns null when only built-in packs were played or no cards were played', () => {
    const packs = [pack('classic', 'Classic'), pack('my-pack', 'My Pack')];
    expect(learnTargetFor([], ['my-pack'], packs, isBuiltin)).toBeNull();
    const turns = [turn(0, [played('Pizza', 'got', 'classic'), played('Beach', 'skip', 'classic')])];
    expect(learnTargetFor(turns, ['classic'], packs, isBuiltin)).toBeNull();
  });

  it('picks the editable custom pack with the most played cards in a mixed-pack game', () => {
    const packs = [pack('classic', 'Classic'), pack('my-a', 'Pack A'), pack('my-b', 'Pack B')];
    const turns = [
      turn(0, [
        played('Classic1', 'got', 'classic'),
        played('Classic2', 'got', 'classic'),
        played('Classic3', 'got', 'classic'),
        played('Alpha', 'got', 'my-a'),
        played('Beta', 'got', 'my-b'),
      ]),
      turn(1, [
        played('Gamma', 'skip', 'my-b'),
        played('Delta', 'got', 'my-b'),
      ]),
    ];
    const target = learnTargetFor(turns, ['classic', 'my-a', 'my-b'], packs, isBuiltin);
    expect(target?.pack.id).toBe('my-b');
    expect(target?.gotCount).toBe(2);
    expect(target?.skipCount).toBe(1);
    expect(target?.steer).toBe('More like Beta, Delta; avoid ones like Gamma');
  });

  it('breaks ties between custom packs by their order in packIds', () => {
    const packs = [pack('my-first', 'First'), pack('my-second', 'Second')];
    const turns = [
      turn(0, [played('One', 'got', 'my-second'), played('Two', 'got', 'my-first')]),
    ];
    expect(learnTargetFor(turns, ['my-first', 'my-second'], packs, isBuiltin)?.pack.id).toBe('my-first');
    expect(learnTargetFor(turns, ['my-second', 'my-first'], packs, isBuiltin)?.pack.id).toBe('my-second');
  });

  it('treats buzz and time marks as neutral (never placed in avoid or more like)', () => {
    const packs = [pack('my-pack', 'My Pack')];
    const turns = [
      turn(0, [
        played('Pizza', 'got', 'my-pack'),
        played('Karaoke', 'buzz', 'my-pack'),
        played('Snowman', 'time', 'my-pack'),
        played('Jet lag', 'skip', 'my-pack'),
      ]),
    ];
    const target = learnTargetFor(turns, ['my-pack'], packs, isBuiltin);
    expect(target).not.toBeNull();
    expect(target?.gotCount).toBe(1);
    expect(target?.skipCount).toBe(1);
    expect(target?.steer).toBe('More like Pizza; avoid ones like Jet lag');
    expect(target?.steer).not.toContain('Karaoke');
    expect(target?.steer).not.toContain('Snowman');

    // A round with only buzz and time cards yields an empty steer, not an avoid list.
    const neutralOnly = [turn(0, [played('Karaoke', 'buzz', 'my-pack'), played('Snowman', 'time', 'my-pack')])];
    const neutralTarget = learnTargetFor(neutralOnly, ['my-pack'], packs, isBuiltin);
    expect(neutralTarget?.pack.id).toBe('my-pack');
    expect(neutralTarget?.gotCount).toBe(0);
    expect(neutralTarget?.skipCount).toBe(0);
    expect(neutralTarget?.steer).toBe('');
  });

  it('handles legacy saves without packId and avoids misattributing mixed-pack cards', () => {
    const packs = [pack('classic', 'Classic'), pack('my-one', 'One'), pack('my-two', 'Two')];
    const legacyTurns = [turn(0, [played('Pizza', 'got'), played('Jet lag', 'skip')])];

    // Sole custom pack with 0 other packs: untagged legacy cards are unambiguously attributable.
    const soleCustom = learnTargetFor(legacyTurns, ['my-one'], packs, isBuiltin);
    expect(soleCustom?.pack.id).toBe('my-one');
    expect(soleCustom?.gotCount).toBe(1);
    expect(soleCustom?.skipCount).toBe(1);
    expect(soleCustom?.steer).toBe('More like Pizza; avoid ones like Jet lag');

    // Legacy untagged cards with 1 custom pack + 1 built-in pack: identifies the custom pack,
    // but omits untagged words from steer because they could have come from the built-in pack.
    const mixedLegacy = learnTargetFor(legacyTurns, ['classic', 'my-one'], packs, isBuiltin);
    expect(mixedLegacy?.pack.id).toBe('my-one');
    expect(mixedLegacy?.gotCount).toBe(0);
    expect(mixedLegacy?.skipCount).toBe(0);
    expect(mixedLegacy?.steer).toBe('');

    // When every played card is explicitly tagged from a built-in pack, do NOT fall back to an unplayed custom pack.
    const onlyBuiltinPlayed = [turn(0, [played('Pizza', 'got', 'classic'), played('Beach', 'skip', 'classic')])];
    expect(learnTargetFor(onlyBuiltinPlayed, ['classic', 'my-one'], packs, isBuiltin)).toBeNull();

    // Mixed tagged + untagged in a multi-pack game: only cards tagged for the winning custom pack feed the steer.
    const partiallyTagged = [turn(0, [played('CustomHit', 'got', 'my-one'), played('LegacyAmbiguous', 'skip')])];
    const partialTarget = learnTargetFor(partiallyTagged, ['classic', 'my-one'], packs, isBuiltin);
    expect(partialTarget?.pack.id).toBe('my-one');
    expect(partialTarget?.gotCount).toBe(1);
    expect(partialTarget?.skipCount).toBe(0);
    expect(partialTarget?.steer).toBe('More like CustomHit');

    // Ambiguous when two custom packs were active and no cards recorded packId.
    expect(learnTargetFor(legacyTurns, ['my-one', 'my-two'], packs, isBuiltin)).toBeNull();
    // No custom pack at all.
    expect(learnTargetFor(legacyTurns, ['classic'], packs, isBuiltin)).toBeNull();
  });

  it('sanitizes angle brackets/whitespace, deduplicates case-insensitively, and caps steer at STEER_MAX', () => {
    const steer = steerFrom(
      ['<Pizza>\n  slice', 'pizza slice', 'Superlongwordthatexceedstwentyfourchars'],
      ['<b>Bad\tCard</b>', 'Second Skip', 'Third Skip', 'Fourth Skip', 'Fifth Skip'],
    );
    expect(steer.length).toBeLessThanOrEqual(STEER_MAX);
    expect(steer).not.toMatch(/[<>]/);
    expect(steer).not.toMatch(/[\n\t]/);
    expect(steer).toContain('Pizza slice');
    expect(steer).toContain('b Bad Card /b');
    expect(steer).not.toContain('Superlongwordthatexceedstwentyfourchars');

    // Hard length cap even with many long words on both sides.
    const manyGot = Array.from({ length: 20 }, (_, i) => `Good Word Number ${i}`);
    const manySkip = Array.from({ length: 20 }, (_, i) => `Skip Word Number ${i}`);
    const capped = steerFrom(manyGot, manySkip);
    expect(capped.length).toBeLessThanOrEqual(STEER_MAX);
    expect(capped).toContain('More like ');
    expect(capped).toContain('avoid ones like ');
  });
});
