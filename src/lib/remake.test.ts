import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAMES, type PackGameId } from '../app.config';
import { fakeStream } from './testing';
import { settings } from './settings.svelte';
import { builtinPacks, type AnyPack } from './packfile';
import { cutLines, instantWords, remakeable, remakeAsk, remakeChange, remakeTargets, sourceBlock, sourceLines, withSource, type RemakeSource } from './remake';
import { generateItems, changeGame } from './listWizard';
import { WIZARD as RATHER, MAKE_RANGE as RATHER_RANGE } from '../games/rather/generate';
import { generateCards as tabooCards, SYSTEM as TABOO_SYSTEM } from '../games/taboo/generate';
import { generateBoard, SYSTEM as QUIZ_SYSTEM } from '../games/quiz/generate';
import type { SketchPack, TabooPack, WordDeck } from './content';

const cartoons: RemakeSource = {
  game: 'forehead',
  pack: { id: 'cartoons-2000s', name: '2000s Cartoons', emoji: '📺', blurb: 'Saturday mornings, 2000–2009', words: ['SpongeBob', 'Danny Phantom', 'Kim Possible'] } satisfies WordDeck,
};

/** Every request body sent while `run` goes, as parsed JSON. */
async function sent(run: () => Promise<unknown>): Promise<{ system: string; messages: { content: string }[] }[]> {
  settings.apiKey = 'sk-test';
  const bodies: { system: string; messages: { content: string }[] }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_u: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return fakeStream('Nothing\n');
  }));
  await run();
  return bodies;
}
afterEach(() => { vi.unstubAllGlobals(); settings.apiKey = ''; });

describe('Remake', () => {
  it('reads every pack game as lines, and the list of games to remake for leaves out the source', () => {
    for (const g of GAMES) {
      let store = true;
      try { builtinPacks(g.id as PackGameId); } catch { store = false; }
      expect(remakeable(g.id), g.id).toBe(store); // a game with packs and no lines fails here
      if (!store) continue;
      for (const pack of builtinPacks(g.id as PackGameId)) {
        const lines = sourceLines({ game: g.id as PackGameId, pack: pack as AnyPack });
        expect(lines.length, `${g.id}/${pack.id}`).toBeGreaterThan(0);
        expect(lines.every((l) => typeof l === 'string' && l.trim().length > 0)).toBe(true);
      }
      const targets = remakeTargets(g.id as PackGameId).map((o) => o.id);
      expect(targets).not.toContain(g.id);
      expect(targets.every((t) => remakeable(t))).toBe(true);
    }
    expect(remakeTargets('taboo').filter((o) => o.instant).map((o) => o.id)).toEqual(['forehead']);
    expect(remakeTargets('dial').some((o) => o.instant)).toBe(false);
  });

  it('cuts the source to its budget and says how many were left out', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `Word ${String(i).padStart(4, '0')}`); // 9 characters, 10 with its line end
    expect(cutLines(lines, 55)).toEqual({ kept: lines.slice(0, 5), left: 95 });
    expect(cutLines(lines.slice(0, 3))).toEqual({ kept: lines.slice(0, 3), left: 0 });
    const big: RemakeSource = { game: 'forehead', pack: { ...cartoons.pack, words: Array.from({ length: 2000 }, (_, i) => `Cartoon Number ${i}`) } as WordDeck };
    const block = sourceBlock(big, 'taboo');
    expect(block.length).toBeLessThan(9000);
    expect(block).toMatch(/\((\d+) more left out\)/);
    const left = Number(/\((\d+) more left out\)/.exec(block)![1]);
    expect(block.split('\n').filter((l) => l.startsWith('Cartoon Number')).length + left).toBe(2000);
    expect(sourceBlock(cartoons, 'taboo')).not.toMatch(/more left out/);
  });

  it('a list game sends the source as its own block after the request, with its own rules and counts as before', async () => {
    const block = sourceBlock(cartoons, 'rather');
    const [body] = await sent(() => generateItems(RATHER, { theme: 'only the villains', about: 10, avoid: [{ field: 'prompts', text: 'fly or be invisible' }], onItem: () => {}, source: block }));
    const prompt = body.messages[0].content;
    expect(body.system).toBe(RATHER.system);
    expect(prompt.startsWith(`The player asks for: only the villains\n\n${block}\n\nWrite as many good questions as the request supports`)).toBe(true);
    expect(prompt).toContain('Write no more than about 10 questions.');
    expect(prompt).toContain('<source_pack>\nGame: Heads Down.\nPack: 2000s Cartoons\nAbout: Saturday mornings, 2000–2009\n');
    expect(prompt).toContain('SpongeBob\nDanny Phantom\nKim Possible\n</source_pack>');
    expect(prompt).toMatch(/These are already in use[^]*fly or be invisible/);
    // Nothing typed: a plain ask stands in for the request, the block still beside it.
    expect(remakeAsk('  ', cartoons, 'rather')).toBe('a Would You Rather version of the source pack below');
    expect(remakeAsk('more', null, 'rather')).toBe('more');
  });

  it("Don't Say It sends the block next to the request under its own system prompt and avoid list", async () => {
    const block = sourceBlock(cartoons, 'taboo');
    const [body] = await sent(() => tabooCards({ theme: remakeAsk('', cartoons, 'taboo'), about: 30, avoid: ['Pizza'], onCard: () => {}, source: block }));
    const prompt = body.messages[0].content;
    expect(body.system).toBe(TABOO_SYSTEM);
    expect(prompt.startsWith(`The player asks for: a Don't Say It version of the source pack below\n\n${block}\n\nWrite as many good cards`)).toBe(true);
    expect(block).toContain("Make this pack for Don't Say It on the same theme as the source pack.");
    expect(prompt).toMatch(/already on cards[^]*Pizza/);
  });

  it('Big Board sends the block after the request, before its board shape, and starts under the source name', async () => {
    const block = sourceBlock(cartoons, 'quiz');
    let board: { name: string } | null = null;
    const [body] = await sent(async () => { board = await generateBoard({ topic: 'only the villains', source: block, start: { name: '2000s Cartoons', blurb: 'b' }, cats: 3, levels: 3, onBoard: () => {} }); });
    const prompt = body.messages[0].content;
    expect(body.system).toBe(QUIZ_SYSTEM);
    expect(prompt.startsWith(`The player asks for: only the villains\n\n${block}\nWrite a board of 3 categories`)).toBe(true);
    expect(board!.name).toBe('2000s Cartoons');
  });

  it('"Ask for changes" on a remade pack repeats the block in its first prompt, exactly as the first run sent it', () => {
    const block = sourceBlock(cartoons, 'rather');
    const g = remakeChange(changeGame(RATHER, RATHER_RANGE.max), () => block);
    const first = g.first('only the villains', 10);
    expect(first.startsWith(`The player asks for: only the villains\n\n${block}\n\nWrite as many good questions`)).toBe(true);
    expect(first).toContain('no more than about 10 questions');
    expect(changeGame(RATHER, RATHER_RANGE.max).first('x', 10)).not.toContain('<source_pack>');
    expect(withSource('Something else', 'x', block)).toBe('Something else');
  });

  it("turns a Don't Say It or Sketchy pack into Heads Down. words with no model, by Heads Down.'s rules", () => {
    const taboo: TabooPack = { id: 't', name: 'Kitchen', blurb: '', cards: [
      { word: 'Frying pan', banned: ['a', 'b', 'c', 'd', 'e'] },
      { word: 'A word far too long for a card', banned: ['a', 'b', 'c', 'd', 'e'] },
      { word: 'frying pan', banned: ['a', 'b', 'c', 'd', 'e'] },
      { word: 'Toaster', banned: ['a', 'b', 'c', 'd', 'e'] },
    ] };
    const before = structuredClone(taboo);
    expect(instantWords({ game: 'taboo', pack: taboo })).toEqual({ words: ['Frying pan', 'Toaster'], dropped: 2 });
    expect(taboo).toEqual(before);
    const sketch: SketchPack = { id: 's', name: 'Zoo', blurb: '', words: ['Giraffe', 'Penguin'], ideas: ['A lion doing taxes'] };
    expect(instantWords({ game: 'sketch', pack: sketch })).toEqual({ words: ['Giraffe', 'Penguin'], dropped: 0 });
    expect(sketch.ideas).toEqual(['A lion doing taxes']);
  });
});
