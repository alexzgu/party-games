// "For you": which Community packs come first on this phone, and the forgiving search over them.
import { describe, expect, it } from 'vitest';
import { leaning, rankForYou, searchPacks } from './communityRank';
import { itemHashes, overlap, readSketch, SKETCH_SIZE, sketchOf } from './packSketch';
import type { LibraryPack } from './library';

const DAY = 86_400_000;
const words = (from: number, n: number) => Array.from({ length: n }, (_, i) => `Word ${from + i}`);
const pack = (id: string, name: string, items: string[], over: Partial<LibraryPack> = {}): LibraryPack =>
  ({ id, game: 'forehead', name, blurb: '', count: items.length, stars: 0, created: 0, updated: 100 * DAY, sketch: sketchOf('forehead', items), ...over });
const none: ReadonlySet<never> = new Set();
const ids = (packs: readonly LibraryPack[]) => packs.map((p) => p.id);

describe('a pack sketch', () => {
  it('estimates how much two packs share, whatever the case, accents or order', () => {
    const a = readSketch(sketchOf('forehead', words(0, 200)));
    expect(a).toHaveLength(SKETCH_SIZE);
    expect(overlap(a, readSketch(sketchOf('forehead', words(0, 200).reverse())))).toBe(1);
    expect(overlap(a, readSketch(sketchOf('forehead', words(500, 200))))).toBe(0);
    const half = overlap(a, readSketch(sketchOf('forehead', words(66, 200)))); // really 0.5
    expect(half).toBeGreaterThan(0.25);
    expect(half).toBeLessThan(0.75);
    expect(sketchOf('forehead', ['Pokémon!', 'The Sims'])).toBe(sketchOf('forehead', ['sims', 'POKEMON']));
  });
  it('reads each game’s own items, and nothing that is not a sketch', () => {
    expect(sketchOf('dial', [{ left: 'Hot', right: 'Cold' }])).toBe(sketchOf('dial', [{ left: 'cold', right: 'hot' }]));
    expect(itemHashes('quiz', [{ name: 'A', clues: [{ clue: 'x', answer: 'Mars' }, { clue: 'y', answer: 'Venus' }, { clue: '', answer: '' }] }]).size).toBe(2);
    expect(itemHashes('hand', ['Why ___?'], { answers: ['Ham', 'Jam'] }).size).toBe(3);
    expect(sketchOf('trivia', ['A | Same? | 1 | 2 | 3 | 4'])).toBe(sketchOf('trivia', ['B | same | 9 | 8 | 7 | 6']));
    for (const bad of [null, 7, 'abc', '<script', 'x'.repeat(7 * (SKETCH_SIZE + 1))]) expect(readSketch(bad)).toEqual([]);
  });
});

describe('the For you order', () => {
  it('puts new packs first, then what is mostly had or a near-copy, then what is owned', () => {
    const packs = [
      pack('own', 'Mine', words(900, 50), { stars: 9 }),
      pack('copy', 'League Champs', words(0, 90)),
      pack('best', 'League', words(0, 100), { stars: 2 }),
      pack('part', 'League Tops', words(10, 30)),
      pack('had', 'Old News', words(300, 50)),
      pack('old', 'Older', words(400, 50), { updated: 50 * DAY }),
      pack('new', 'Newer', words(500, 50), { updated: 101 * DAY }),
    ];
    const r = rankForYou({ packs, owned: new Set(['own']), known: itemHashes('forehead', words(300, 45)) });
    expect(ids(r.packs)).toEqual(['best', 'new', 'old', 'copy', 'had', 'part', 'own']);
    expect(r.why).toEqual({ copy: { kind: 'like', name: 'League' }, part: { kind: 'like', name: 'League' }, had: { kind: 'mine' } });
  });
  it('never calls a pack a copy of a skipped one, and goes by the name without sketches', () => {
    const twins = [pack('a', 'Food', words(0, 60), { stars: 5 }), pack('b', 'Snacks', words(0, 60))];
    expect(rankForYou({ packs: twins, owned: none, skipped: (id) => id === 'a', known: none }).why).toEqual({ a: { kind: 'like', name: 'Snacks' } });
    const bare = [pack('a', 'Pokémon', [], { count: 80 }), pack('b', 'pokemon', [], { count: 40 }), pack('c', 'Cars', [], { count: 40 })];
    expect(rankForYou({ packs: bare, owned: none, known: none }).why).toEqual({ b: { kind: 'like', name: 'Pokémon' } });
  });
});

describe('searching Community', () => {
  const list = [
    pack('lol', 'League of Legends Champions', []), pack('zzz', 'Zenless Zone Zero', []), pack('mc', 'McDonald’s Menu Items', []),
    pack('poke', 'Pokémon', []), pack('sw', 'Star Wars', []), pack('ninja', 'SharkNinja Products', []),
    pack('sponge', 'Bikini Bottom Bash', [], { blurb: 'SpongeBob and friends', username: 'Sneaky Otter' }),
  ];
  const find = (q: string) => ids(searchPacks(list, q));
  it('forgives slips, spaces, accents and initials', () => {
    expect(find('leauge')).toEqual(['lol']);
    expect(find('pokmon')).toEqual(['poke']);
    expect(find('zzz')).toEqual(['zzz']);
    expect(find('mcdonalds')).toEqual(['mc']);
    expect(find('sponge bob')).toEqual(['sponge']);
    expect(find('star')).toEqual(['sw']); // not "Shar(k)", one slip away
    expect(find('otter')).toEqual(['sponge']);
    expect(find('xyzzy')).toEqual([]);
    expect(find('  ')).toEqual(ids(list));
  });
  it('needs every word, and puts a name before a description', () => {
    expect(find('league wars')).toEqual([]);
    expect(ids(searchPacks([pack('b', 'Mix', [], { blurb: 'With cars' }), pack('n', 'Cars', [])], 'cars'))).toEqual(['n', 'b']);
  });
  it('leans a free request toward names it mentions', () => {
    expect(ids(leaning(list, 'something like pokemon please')).slice(0, 2)).toEqual(['poke', 'lol']);
  });
});
