import { describe, expect, it, vi } from 'vitest';

const sent: { system: string; prompt: string; maxTokens?: number; isPrivate?: boolean }[] = [];
let reply: string[] = [];
vi.mock('./claude', async (real) => ({
  ...(await real<typeof import('./claude')>()),
  streamLines: async (o: { system: string; prompt: string; maxTokens?: number; isPrivate?: boolean; onLine: (l: string) => void }) => {
    sent.push(o);
    reply.forEach(o.onLine);
    return 'done';
  },
}));

const { fixCards, fixPrompt, fixTokens, fixReader, failedLine, sameCards } = await import('./fixCards');
const { CardFix, fixIsPrivate } = await import('./cardFix.svelte');
const { customDecks } = await import('./content');
const { setPackPrivate } = await import('./packfile');
const { FIX: RATHER } = await import('../games/rather/generate');
const { FIX: SNARK } = await import('../games/snark/generate');
const { FIX: TABOO } = await import('../games/taboo/generate');
const { FIX: FOREHEAD } = await import('../games/forehead/generate');
const { FIX: QUIZ } = await import('../games/quiz/generate');
const { FIX: GIBBERISH } = await import('../games/gibberish/generate');

const q = (text: string) => ({ field: 'prompts', text });
const ctx = { request: 'office life', name: 'Office <b>Chaos</b>', blurb: 'Conjured by Fizzwick: office life', isPrivate: false };

describe('the request', () => {
  it('a list game, one card: the pack for tone, the card numbered, what is wrong, the rest of the pack to avoid', () => {
    const p = fixPrompt(RATHER, { ...ctx, picked: [q('work from home or work from a beach')], problem: 'too easy', kept: [q('be the boss or be the intern')], others: [q('fly or be invisible')] });
    expect(p).toContain('Pack: Office b Chaos /b');
    expect(p).toContain('About: office life');
    expect(p).toContain('The player first asked for: office life');
    expect(p).toContain('The player wants one card of this pack rewritten. What is wrong with it: too easy');
    expect(p).toContain('<cards>\n1. Question: work from home or work from a beach\n</cards>');
    expect(p).toContain('Write exactly one replacement for each numbered card, in the same order');
    expect(p).toContain('that number is the only exception to the output rules above');
    expect(p).toMatch(/never repeat or closely rephrase them\. [^\n]*\n<in_use>\n- Question: be the boss or be the intern\n- Question: fly or be invisible\n<\/in_use>$/);
    expect(fixTokens(RATHER, 1)).toBeLessThan(fixTokens(RATHER, 3));
  });

  it('a list game, several cards: numbered in order, and nothing said becomes a plain ask to improve them', () => {
    const p = fixPrompt(RATHER, { ...ctx, picked: [q('a or b'), q('c or d'), q('e or f')], problem: '  ', kept: [], others: [] });
    expect(p).toContain('The player wants 3 cards of this pack rewritten. They did not say what is wrong: make each one clearly better for the game.');
    expect(p).toContain('<cards>\n1. Question: a or b\n2. Question: c or d\n3. Question: e or f\n</cards>');
    expect(p).not.toContain('<in_use>');
  });

  it("Snark Tank: a prompt goes with its stock answer, and the role keeps it so", () => {
    const one = { kind: 'prompt' as const, prompt: 'A terrible name for a boat', safety: 'The Unsinkable II' };
    const p = fixPrompt(SNARK, { ...ctx, picked: [one], problem: 'Funnier', kept: [], others: [] });
    expect(p).toContain('1. A terrible name for a boat | The Unsinkable II');
    expect(p).toContain('a prompt comes back as a prompt with its own stock answer');
    const two = { kind: 'final' as const, prompt: 'Three things you never say to a pilot', house: ['Oops', 'Which button', 'Hold my drink'] as [string, string, string] };
    const many = fixPrompt(SNARK, { ...ctx, picked: [one, two], problem: '', kept: [], others: ['The worst chore'] });
    expect(many).toContain('1. A terrible name for a boat | The Unsinkable II\n2. Final: Three things you never say to a pilot | Oops | Which button | Hold my drink');
    expect(many).toContain('The worst chore');
  });

  it("Don't Say It: a word comes back with its five banned words", () => {
    const card = { word: 'Tent', banned: ['Camp', 'Sleep', 'Outdoors', 'Poles', 'Zip'] };
    const p = fixPrompt(TABOO, { ...ctx, picked: [card], problem: 'Clearer', kept: [{ word: 'Campfire', banned: ['Fire', 'Smores', 'Wood', 'Smoke', 'Night'] }], others: ['Compass'] });
    expect(p).toContain('1. Tent: Camp, Sleep, Outdoors, Poles, Zip');
    expect(p).toContain('with its own five banned words');
    expect(p).toContain('- Campfire: Fire, Smores, Wood, Smoke, Night\n- Compass');
    const several = fixPrompt(TABOO, { ...ctx, picked: [card, { word: 'Lantern', banned: ['Light', 'Night', 'Glow', 'Camp', 'Battery'] }], problem: '', kept: [], others: [] });
    expect(several).toContain('1. Tent: Camp, Sleep, Outdoors, Poles, Zip\n2. Lantern: Light, Night, Glow, Camp, Battery');
  });

  it('a source pack goes along as on other runs', () => {
    expect(fixPrompt(FOREHEAD, { ...ctx, source: '<source_pack>\nX\n</source_pack>', picked: ['Pizza'], problem: '', kept: [], others: [] })).toContain('<source_pack>\nX\n</source_pack>');
  });
});

describe('matching the replacements back', () => {
  const picked = ['Sourdough', 'Croquembouche', 'Kouign Amann'];
  const o = { ...ctx, picked, problem: 'too obscure', kept: ['Croissant', 'Eclair'], others: ['Bagel'] };

  it('by number, in any order; lines with no number count, in order, only when none is numbered', () => {
    const r = fixReader(FOREHEAD, o);
    ['Here you go', '2. Cream Puff', 'Hope these help', '3. Macaron'].forEach(r.read);
    expect(r.result()).toEqual([null, 'Cream Puff', 'Macaron']);
    const plain = fixReader(FOREHEAD, o);
    ['Baguette', 'Cream Puff', 'Macaron'].forEach(plain.read);
    expect(plain.result()).toEqual(['Baguette', 'Cream Puff', 'Macaron']);
  });

  it('a replacement that breaks the rules, repeats a card in use or brings its card back leaves the original', () => {
    const r = fixReader(FOREHEAD, o);
    ['1. Eclair', '2. Bagel', '3. Kouign Amann'].forEach(r.read);
    expect(r.result()).toEqual([null, null, null]);
    const twice = fixReader(FOREHEAD, o);
    ['1. Macaron', '1. Baguette', '2. Macaron', '3. One Two Three Four Five'].forEach(twice.read);
    expect(twice.result()).toEqual(['Macaron', null, null]);
  });

  it('a card keeps its place: a Snark prompt stays a prompt, a Big Board clue its category and row', () => {
    const one = { kind: 'prompt' as const, prompt: 'A terrible name for a boat', safety: 'The Unsinkable II' };
    const r = fixReader(SNARK, { ...ctx, picked: [one, one], problem: '', kept: [], others: [] });
    ['1. Final: Three things to never say on a boat | Oops | Iceberg | Row faster', '2. A bad name for a yacht | Sea Ya'].forEach(r.read);
    expect(r.result()).toEqual([null, { kind: 'prompt', prompt: 'A bad name for a yacht', safety: 'Sea Ya' }]);
    const clue = { category: 'Space', level: 2, clue: 'This planet has the most moons.', answer: 'Saturn' };
    const b = fixReader(QUIZ, { ...ctx, picked: [clue], problem: '', kept: [], others: [] });
    b.read('1. Space | 3 | The ringed giant, sixth from the Sun. | Saturn');
    expect(b.result()).toEqual([null]);
    const same = fixReader(QUIZ, { ...ctx, picked: [clue], problem: '', kept: [], others: [] });
    same.read('1. space | 2 | The ringed giant, sixth from the Sun. | Saturn');
    expect(same.result()[0]).toMatchObject({ level: 2, answer: 'Saturn' });
  });

  it('a reply numbered from 0 counts from 0 only when no line is numbered n; else line 0 is ignored', () => {
    const zero = fixReader(FOREHEAD, o);
    ['0. Cream Puff', '1. Macaron', '2. Baguette'].forEach(zero.read);
    expect(zero.result()).toEqual(['Cream Puff', 'Macaron', 'Baguette']);
    const mixed = fixReader(FOREHEAD, o);
    ['0. Brioche', '1. Cream Puff', '2. Macaron', '3. Baguette'].forEach(mixed.read);
    expect(mixed.result()).toEqual(['Cream Puff', 'Macaron', 'Baguette']);
  });

  it('one card: the first line the game reads, numbered or not, only "1. " taken off', () => {
    const one = { ...o, picked: ['Sourdough'] };
    const yuma = fixReader(FOREHEAD, one);
    yuma.read('3:10 to Yuma');
    expect(yuma.result()).toEqual(['3:10 to Yuma']);
    const up = fixReader(FOREHEAD, one);
    up.read('1. 7 Up');
    expect(up.result()).toEqual(['7 Up']);
    const preamble = fixReader(FOREHEAD, one);
    ['Here is a better one for the pack:', 'Cream Puff'].forEach(preamble.read);
    expect(preamble.result()).toEqual(['Cream Puff']);
  });

  it('a preamble the reader rejects takes no card\'s place in an unnumbered reply', () => {
    const r = fixReader(FOREHEAD, o);
    ['Sure, here are your replacements:', 'Cream Puff', 'Macaron', 'Baguette'].forEach(r.read);
    expect(r.result()).toEqual(['Cream Puff', 'Macaron', 'Baguette']);
  });

  it('one request for every marked card, with output tokens in proportion', async () => {
    sent.length = 0;
    reply = ['1. Cream Puff', '2. Macaron', '3. Baguette'];
    expect(await fixCards(FOREHEAD, o)).toEqual(['Cream Puff', 'Macaron', 'Baguette']);
    expect(sent).toHaveLength(1);
    expect(sent[0].system).toBe(FOREHEAD.system);
    expect(sent[0].maxTokens).toBe(fixTokens(FOREHEAD, 3));
    expect(failedLine(1)).toBe("1 couldn't be fixed");
  });
});

describe('a fix on screen', () => {
  function screen(items: string[]) {
    const s = { items, dropped: new Set<string>(['eclair']) };
    const fix = new CardFix<string>({
      game: FOREHEAD, context: () => ctx, others: () => [],
      items: () => s.items, setItems: (v) => (s.items = v), dropped: () => s.dropped, setDropped: (v) => (s.dropped = v),
    });
    return { s, fix };
  }

  it('puts each replacement in place, keeps a card it could not fix, and Undo puts them all back', async () => {
    const { s, fix } = screen(['Croissant', 'Sourdough', 'Eclair', 'Croquembouche']);
    fix.toggle('Sourdough');
    fix.toggle('Eclair');
    fix.toggle('Croquembouche');
    fix.problem = 'too obscure';
    reply = ['1. Baguette', '2. Croissant', '3. Cream Puff'];
    await fix.send();
    expect(s.items).toEqual(['Croissant', 'Baguette', 'Eclair', 'Cream Puff']);
    expect(fix.failed).toBe(1);
    expect(fix.fixed.map((f) => f.neu)).toEqual(['Baguette', 'Cream Puff']);
    expect(fix.canUndo).toBe(true);
    fix.keep(fix.fixed[0], false);
    expect(s.items).toEqual(['Croissant', 'Sourdough', 'Eclair', 'Cream Puff']);
    expect(fix.canUndo).toBe(true);
    fix.undo();
    expect(s.items).toEqual(['Croissant', 'Sourdough', 'Eclair', 'Croquembouche']);
    expect(s.dropped).toEqual(new Set(['eclair']));
    expect(fix.fixed).toEqual([]);
  });

  it('a dropped card that is fixed comes back kept; Undo is not offered once the list was changed by hand', async () => {
    const { s, fix } = screen(['Croissant', 'Eclair']);
    fix.toggle('Eclair');
    reply = ['1. Macaron'];
    await fix.send();
    expect(s.items).toEqual(['Croissant', 'Macaron']);
    expect(s.dropped.size).toBe(0);
    s.dropped = new Set(['croissant']);
    expect(fix.canUndo).toBe(false);
  });

  it('nothing usable back changes nothing', async () => {
    const { s, fix } = screen(['Croissant', 'Eclair']);
    fix.toggle('Croissant');
    reply = ['1. Eclair'];
    await fix.send();
    expect(s.items).toEqual(['Croissant', 'Eclair']);
    expect(fix.failed).toBe(1);
    expect(fix.canUndo).toBe(false);
  });

  it('prefills picked keys (deduped, existing only, capped by max) and cleaned problem', () => {
    const tinyGame = { ...FOREHEAD, tokens: 3800 }; // fixMax = Math.floor(7600 / 3800) = 2
    const items = ['Croissant', 'Sourdough', 'Eclair'];
    const fix = new CardFix<string>({ game: tinyGame, context: () => ctx, others: () => [], items: () => items, setItems: () => {} });
    fix.prefill(['eclair', 'missing', 'eclair', 'croissant', 'sourdough'], '  Fix factual error  ');
    expect(fix.max).toBe(2);
    expect(fix.picked).toEqual(['eclair', 'croissant']);
    expect(fix.problem).toBe('Fix factual error');
  });
});

describe('a fix that keeps its card\'s key', () => {
  const card = (phrase: string) => ({ phrase, answer: 'Mona Lisa', hint: 'Painting' });
  const start = [card('Moan A Lease Ah'), { phrase: 'Hair Eye Pot Her', answer: 'Harry Potter', hint: 'Book' }];

  it('counts as a change to the pack: cards are compared as written, not by key', () => {
    expect(sameCards(GIBBERISH, start, start.slice())).toBe(true);
    expect(sameCards(GIBBERISH, [card('Mow Nah Leaser'), start[1]], start)).toBe(false);
  });

  it('a later fix that changes nothing leaves the earlier one standing, and Undo still puts that one back', async () => {
    const s = { items: start.slice() };
    const fix = new CardFix({ game: GIBBERISH, context: () => ctx, others: () => [], items: () => s.items, setItems: (v) => (s.items = v) });
    fix.toggle(start[0]);
    reply = ['1. Mow Nah Leaser | Mona Lisa | Painting'];
    await fix.send();
    expect(s.items[0].phrase).toBe('Mow Nah Leaser');
    expect(sameCards(GIBBERISH, s.items, start)).toBe(false);
    fix.toggle(start[1]);
    reply = ['1. Hair Eye Pot Her | Harry Potter | Book']; // its own card back: nothing usable
    await fix.send();
    expect(fix.failed).toBe(1);
    expect(fix.earlier).toBe(true);
    expect(fix.fixed.map((f) => f.neu.phrase)).toEqual(['Mow Nah Leaser']);
    expect(fix.canUndo).toBe(true);
    fix.undo();
    expect(s.items).toEqual(start);
    expect(fix.earlier).toBe(false);
  });
});

describe('every game with a wizard declares how its cards are fixed', () => {
  it('each generate.ts exports FIX', () => {
    const mods = import.meta.glob<Record<string, unknown>>('../games/*/generate.ts', { eager: true });
    expect(Object.keys(mods).length).toBeGreaterThanOrEqual(13);
    for (const [path, m] of Object.entries(mods)) {
      const fix = m.FIX as { system?: string; line?: unknown; read?: unknown; role?: string; tokens?: number } | undefined;
      expect(fix, path).toBeTruthy();
      expect(typeof fix!.system, path).toBe('string');
      expect(typeof fix!.line, path).toBe('function');
      expect(typeof fix!.read, path).toBe('function');
      expect(fix!.role, path).toBeTruthy();
      expect(fix!.tokens, path).toBeGreaterThan(0);
    }
  });
});

describe("a fix's privacy, read live when it is sent", () => {
  const deck = { id: 'my-bakes-abc', name: 'Bakes', emoji: '🥐', blurb: 'Pastries', words: ['Croissant', 'Eclair'], custom: true, added: '2026-12-10T10:00' };

  function saved(isPrivate: boolean) {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
    customDecks.put({ ...deck, private: isPrivate });
  }

  it('fails closed: private on screen, private as saved now, or gone, is private', () => {
    saved(false);
    const pack = { game: 'forehead' as const, id: deck.id };
    expect(fixIsPrivate(false, pack)).toBe(false);
    expect(fixIsPrivate(true, pack)).toBe(true);
    expect(fixIsPrivate(false)).toBe(false); // not saved yet: the screen's own mark
    expect(fixIsPrivate(false, { game: 'forehead', id: '' })).toBe(false);
    setPackPrivate('forehead', deck.id, true);
    expect(fixIsPrivate(false, pack)).toBe(true);
    expect(fixIsPrivate(false, { game: 'forehead', id: 'gone-pack' })).toBe(true);
    vi.unstubAllGlobals();
  });

  it('never sends a pack made Private in another tab as public, though the screen still says public', async () => {
    saved(false);
    const s = { items: ['Croissant', 'Eclair'] };
    const fix = new CardFix<string>({
      game: FOREHEAD, context: () => ctx, others: () => [], items: () => s.items, setItems: (v) => (s.items = v),
      pack: () => ({ game: 'forehead', id: deck.id }),
    });
    fix.toggle('Eclair');
    reply = ['1. Macaron'];
    await fix.send();
    expect(sent.at(-1)?.isPrivate).toBe(false);
    setPackPrivate('forehead', deck.id, true); // the other tab
    fix.toggle('Croissant');
    reply = ['1. Baguette'];
    await fix.send();
    expect(ctx.isPrivate).toBe(false);
    expect(sent.at(-1)?.isPrivate).toBe(true);
    customDecks.remove(deck.id); // deleted elsewhere: still private
    fix.toggle('Baguette');
    reply = ['1. Brioche'];
    await fix.send();
    expect(sent.at(-1)?.isPrivate).toBe(true);
    vi.unstubAllGlobals();
  });
});
