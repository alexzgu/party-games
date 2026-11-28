import { describe, expect, it } from 'vitest';
import { autoDrop, capHolds, leaveOutLine, overBy, overLine, type CapRule } from './overCap';

const words = Array.from({ length: 84 }, (_, i) => `W${i}`);
const id = (w: string) => w;
const cap60: CapRule<string> = { caps: { all: 60 } };

describe('over the cap', () => {
  it('says how many he made and the cap', () => {
    expect(overLine(words, cap60)).toBe('Fizzwick made 84. Your cap is 60.');
    expect(overBy(words, new Set(), id, cap60)).toBe(24);
  });

  it('Choose counts down as the player leaves items out, to none at the cap', () => {
    const dropped = new Set(words.slice(0, 10));
    expect(overBy(words, dropped, id, cap60)).toBe(14);
    expect(leaveOutLine(14)).toBe('Leave out 14 more');
    expect(overBy(words, new Set(words.slice(0, 30)), id, cap60)).toBe(0);
  });

  it('Auto keeps the first ones as he ordered them, past any the player already left out', () => {
    const next = autoDrop(words, new Set(['W1']), id, cap60);
    expect(overBy(words, next, id, cap60)).toBe(0);
    const kept = words.filter((w) => !next.has(w));
    expect(kept).toHaveLength(60);
    expect(kept[0]).toBe('W0');
    expect(kept.at(-1)).toBe('W60');
    expect(next.has('W1')).toBe(true);
  });

  it('caps each list of a two-list game on its own', () => {
    type I = { k: string; t: string };
    const items: I[] = [...Array.from({ length: 5 }, (_, i) => ({ k: 'p', t: `p${i}` })), ...Array.from({ length: 10 }, (_, i) => ({ k: 'a', t: `a${i}` }))];
    const rule: CapRule<I> = { caps: { p: 3, a: 12 }, kindOf: (i) => i.k, describe: (c) => `${c.p} prompts and ${c.a} answers` };
    expect(overBy(items, new Set(), (i) => i.t, rule)).toBe(2);
    expect(overLine(items, rule)).toBe('Fizzwick made 5 prompts and 10 answers. Your cap is 3 prompts and 12 answers.');
    const next = autoDrop(items, new Set(), (i) => i.t, rule);
    expect([...next]).toEqual(['p3', 'p4']);
  });

  it('Keep all lets this list save past the cap, until more items come in', () => {
    expect(capHolds(24, -1, 84)).toBe(true);
    expect(capHolds(24, 84, 84)).toBe(false);
    expect(capHolds(30, 84, 90)).toBe(true);
    expect(capHolds(0, -1, 60)).toBe(false);
  });

  it('nothing is over without a cap reached', () => {
    expect(overBy(words.slice(0, 60), new Set(), id, cap60)).toBe(0);
  });
});
