import { describe, expect, it } from 'vitest';
import { CapArrivals, countsOf, gotLine, overLine, pastCap, roomLeft, topLabel, type CapRule } from './overCap';

const words = Array.from({ length: 69 }, (_, i) => `W${i}`);
const id = (w: string) => w;
const cap60: CapRule<string> = { caps: { all: 60 } };
const all = (list: string[]) => new Set(list);

describe('over the cap', () => {
  it('crosses out the arrivals past the cap, the first ones kept as he ordered them', () => {
    const past = pastCap(words, new Set(), id, cap60, all(words));
    expect(past).toEqual(words.slice(60));
    expect(overLine(cap60)).toBe('Over your cap of 60');
    expect(topLabel(cap60)).toBe('Top 60');
  });

  it('counts only kept items: one the player left out makes room for an arrival', () => {
    const past = pastCap(words, new Set(['W1']), id, cap60, all(words.slice(40)));
    expect(past).toEqual(words.slice(61));
  });

  it('judges only the arrivals: items already on screen stay as they are', () => {
    expect(pastCap(words, new Set(), id, cap60, all(words.slice(0, 60)))).toEqual([]);
    expect(pastCap(words, new Set(), id, cap60, all(['W65']))).toEqual(['W65']);
  });

  it('caps each list of a two-list game on its own', () => {
    type I = { k: string; t: string };
    const items: I[] = [...Array.from({ length: 5 }, (_, i) => ({ k: 'p', t: `p${i}` })), ...Array.from({ length: 14 }, (_, i) => ({ k: 'a', t: `a${i}` }))];
    const rule: CapRule<I> = { caps: { p: 3, a: 12 }, kindOf: (i) => i.k, describe: (c) => [c.p ? `${c.p} prompts` : '', c.a ? `${c.a} answers` : ''].filter(Boolean).join(' and ') };
    expect(pastCap(items, new Set(), (i) => i.t, rule, new Set(items.map((i) => i.t)))).toEqual(['p3', 'p4', 'a12', 'a13']);
    expect(overLine(rule)).toBe('Over your cap of 3 prompts and 12 answers');
    expect(topLabel(rule)).toBe('Top 3');
    expect(countsOf(items, rule)).toEqual({ p: 5, a: 14 });
  });
});

describe('under the cap', () => {
  it('says how many came of the cap and how many are missing from the main list', () => {
    const got = words.slice(0, 14);
    expect(roomLeft(got, new Set(), id, { caps: { all: 20 } })).toBe(6);
    expect(gotLine(got, new Set(), id, { caps: { all: 20 } })).toBe('Got 14 of 20');
    expect(roomLeft(got, new Set(['W0', 'W1']), id, { caps: { all: 20 } })).toBe(8);
    expect(roomLeft(words, new Set(), id, cap60)).toBe(0);
  });

  it('a game with several lists counts its main one', () => {
    type I = { k: string };
    const items: I[] = [{ k: 'p' }, { k: 'p' }, { k: 'a' }];
    const rule: CapRule<I> = { caps: { p: 5, a: 20 }, kindOf: (i) => i.k, describe: (c) => (c.p ? `${c.p} prompts` : `${c.a} answers`) };
    expect(roomLeft(items, new Set(), (i) => i.k, rule)).toBe(3);
    expect(gotLine(items, new Set(), () => 'x', rule)).toBe('Got 2 of 5 prompts');
  });
});

describe('arrivals against the cap', () => {
  it('crosses out only what a first run, More or Top up brings; a fix or a change brings replacements', () => {
    const a = new CapArrivals();
    const first = words.slice(0, 62);
    expect(a.arrive(first, new Set(), id, cap60, true)).toEqual(['W60', 'W61']);
    // A fix replaces W61, crossed out past the cap: the new card comes back kept, never crossed out again.
    const fixed = first.map((w) => (w === 'W61' ? 'Fixed61' : w));
    expect(a.arrive(fixed, new Set(['W60']), id, cap60, false)).toEqual([]);
    // Kept past the cap by hand (62 kept), then a change: what it writes is never crossed out.
    const changed = Array.from({ length: 62 }, (_, i) => `C${i}`);
    expect(a.arrive(changed, new Set(), id, cap60, false)).toEqual([]);
    // Each key is judged once: what arrived as a replacement is not crossed out by a later run.
    expect(a.arrive([...changed, 'More1'], new Set(), id, cap60, true)).toEqual(['More1']);
    expect(a.arrive([...changed, 'More1', 'More2'], new Set(), id, null, true)).toEqual([]);
  });
});
