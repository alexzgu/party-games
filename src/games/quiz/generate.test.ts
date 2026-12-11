// "Ask Claude" end to end without a key or the network: fetch is stubbed with a fake streamed
// answer, so this runs the real SDK stream, line splitting and board building.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';
import { boardChange, boardClues, boardTiles, buildPrompt, FIX, generateBoard, givesAway, placeClue, emptyBoardFor, SYSTEM } from './generate';
import { parseStreamLine, streamLine } from './parse';
import { changeTurns, parts, tally } from '../../lib/wizardChange';
import { NAME_ASK } from '../../lib/wizardAsk';
import { fakeStream } from '../../lib/testing';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';

const ANSWER = [
  'Here is your board:',
  'Space | 1 | This planet is nicknamed the Red Planet. | Mars',
  'Snacks | 1 | Movie theaters sell it by the bucket, often buttered. | Popcorn',
  'Space | 2 | The first person to walk on the Moon did it in 1969. | Neil Armstrong',
  'Snacks | 2 | This snack is just Mars again. | Mars',
  'Snacks | 2 | This Italian flatbread snack is Pizza. | Pizza',
  'Snacks | 2 | Tortilla chips piled with melted cheese and toppings. | Nachos',
  'Extra | 1 | A third category nobody asked for. | Nope',
  'Space | 3 | Off the board. | Pluto',
].join('\n');

afterEach(() => { vi.unstubAllGlobals(); settings.apiKey = ''; });

describe('Ask Claude for a board', () => {
  it('fills the board live from a streamed answer, skipping repeats, giveaways and extras', async () => {
    settings.apiKey = 'sk-test';
    const calls: { url: string; body: { system: string; messages: { content: string }[] } }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return fakeStream(ANSWER);
    }));
    const seen: number[] = [];
    const board = await generateBoard({ topic: 'space and snacks', advanceName: '  ', cats: 2, levels: 2, isPrivate: false, onBoard: (b) => seen.push(b.categories.flatMap((c) => c.clues).filter((k) => k.clue).length) });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/v1\/messages/);
    expect(calls[0].body.system).toBe(SYSTEM);
    expect(calls[0].body.messages[0].content).toContain('2 categories with 2 levels');
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(board.name).toBe('Space and Snacks');
    expect(board.categories).toEqual([
      { name: 'Space', clues: [{ clue: 'This planet is nicknamed the Red Planet.', answer: 'Mars' }, { clue: 'The first person to walk on the Moon did it in 1969.', answer: 'Neil Armstrong' }] },
      { name: 'Snacks', clues: [{ clue: 'Movie theaters sell it by the bucket, often buttered.', answer: 'Popcorn' }, { clue: 'Tortilla chips piled with melted cheese and toppings.', answer: 'Nachos' }] },
    ]);
  });
  it("names the board with Fizzwick's suggestion, never as a clue, and keeps the long request out of the description", async () => {
    settings.apiKey = 'sk-test';
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)).messages[0].content);
      return fakeStream(`Name: out of this world\n${ANSWER}`);
    }));
    const request = 'space and snacks for a crowd that loves sci-fi movies, '.repeat(5).trim();
    const names: string[] = [];
    const board = await generateBoard({ topic: request, advanceName: '', cats: 2, levels: 2, isPrivate: false, onBoard: (b) => names.push(b.name) });
    expect(sent[0]).toContain(`The player asks for: ${request}`);
    expect(sent[0]).toMatch(/"Name: "/);
    expect(names[0]).toBe('Out of This World');
    expect(board.name).toBe('Out of This World');
    expect(board.categories.map((c) => c.name)).toEqual(['Space', 'Snacks']);
    expect(board.blurb.length).toBeLessThanOrEqual(80);
    // The request is never its description: it is kept on this phone as what the board is about.
    expect([board.blurb, board.about]).toEqual(['A Big Board pack', request]);
  });
  it.each([
    { start: undefined, expected: 'NASA night' },
    { start: { name: 'Original board', blurb: 'Source description' }, expected: 'Original board' },
  ])('keeps "$expected" on the partial draft without asking for a name', async ({ start, expected }) => {
    settings.apiKey = 'sk-test';
    const prompts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: RequestInfo, init?: RequestInit) => {
      prompts.push(JSON.parse(String(init?.body)).messages[0].content);
      return fakeStream('Name: Model pick\nSpace | 1 | The red planet. | Mars');
    }));
    const updates: string[] = [];
    const board = await generateBoard({
      topic: 'space', cats: 1, levels: 2, advanceName: '  NASA night  ', start, isPrivate: true,
      onBoard: (draft) => updates.push(draft.name),
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toContain(NAME_ASK);
    expect(updates).toEqual([expected]);
    expect(board.name).toBe(expected);
    expect(board.about).toBe('space');
    expect(board.categories[0].clues.map((tile) => tile.answer)).toEqual(['Mars', '']);
  });
  it('keeps a category whose name starts with "Name-", and makes no sound for the name alone', async () => {
    settings.apiKey = 'sk-test';
    vi.stubGlobal('fetch', vi.fn(async () => fakeStream([
      'Name: Snack Attack',
      'Name-Brand Snacks | 1 | This cheese cracker is shaped like a small fish. | Goldfish',
      'Name-Brand Snacks | 2 | This sandwich cookie has a cream filling between two dark wafers. | Oreo',
    ].join('\n'))));
    const updates: boolean[] = [];
    const board = await generateBoard({ topic: 'snacks', cats: 1, levels: 2, isPrivate: false, onBoard: (_b, clue) => updates.push(clue) });
    expect(board.name).toBe('Snack Attack');
    expect(board.categories).toEqual([{ name: 'Name-Brand Snacks', clues: [
      { clue: 'This cheese cracker is shaped like a small fish.', answer: 'Goldfish' },
      { clue: 'This sandwich cookie has a cream filling between two dark wafers.', answer: 'Oreo' },
    ] }]);
    expect(updates).toEqual([false, true, true]);
  });
  it('clamps max_tokens to SERVER_MAX_TOKENS even on the largest 8x10 board', async () => {
    settings.apiKey = 'sk-test';
    const maxTokens: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      maxTokens.push(JSON.parse(String(init?.body)).max_tokens);
      return fakeStream('');
    }));
    await generateBoard({ topic: 'everything', cats: 8, levels: 10, isPrivate: false, onBoard: () => {} });
    expect(maxTokens).toEqual([SERVER_MAX_TOKENS]);
  });
  it('says what went wrong without a key', async () => {
    await expect(generateBoard({ topic: 'x', cats: 1, levels: 1, isPrivate: false, onBoard: () => {} })).rejects.toThrow(/isn't on this phone yet/);
  });
});

describe('placing clues', () => {
  it('spots a clue that names its own answer', () => {
    expect(givesAway('Neil Armstrong was first on the Moon', 'Neil Armstrong')).toBe(true);
    expect(givesAway('A Disney mermaid', 'The Little Mermaid')).toBe(false);
    expect(givesAway('The first person on the Moon', 'Neil Armstrong')).toBe(false);
  });
  it('fills a tile once, and only inside the asked size', () => {
    let b = emptyBoardFor('t', 1, 2);
    b = placeClue(b, { category: 'A', level: 1, clue: 'c1', answer: 'a1' }, 1, 2);
    expect(placeClue(b, { category: 'A', level: 1, clue: 'c2', answer: 'a2' }, 1, 2)).toBe(b);
    expect(placeClue(b, { category: 'B', level: 2, clue: 'c3', answer: 'a3' }, 1, 2)).toBe(b);
    expect(placeClue(b, { category: 'A', level: 3, clue: 'c4', answer: 'a4' }, 1, 2)).toBe(b);
  });
  it('asks for the right size', () => {
    expect(buildPrompt('Cats', 1, 3)).toContain('1 category with 3 levels each: 3 lines');
  });
});

describe('asking for changes on a board', () => {
  const board = {
    id: '', name: 'Space and Snacks', blurb: '',
    categories: [
      { name: 'Space', clues: [{ clue: 'This planet is nicknamed the Red Planet.', answer: 'Mars' }, { clue: '', answer: '' }] },
      { name: 'Snacks', clues: [{ clue: 'Sold by the bucket at the movies.', answer: 'Popcorn' }, { clue: 'Chips piled with melted cheese.', answer: 'Nachos' }] },
    ],
  };
  /** The board's lines as the change's block of the list as kept carries them, each without its "- ". */
  const keptIn = (turns: { content: string }[]) => (/<kept>\n([^]*?)\n<\/kept>/.exec(turns[0].content)?.[1] ?? '').split('\n').map((l) => l.replace(/^- /, ''));
  const turnsFor = (b: typeof board) => {
    const { game } = boardChange(b, () => b);
    const o = { request: 'space and snacks', asked: game.max, kept: boardClues(b), removed: [], earlier: [], ask: 'harder', avoid: [], named: true };
    return { game, part: parts(game, o.kept, o.asked)[0], turns: changeTurns(game, o, parts(game, o.kept, o.asked)[0]) };
  };

  it('writes each clue back in the line Fizzwick writes', () => {
    for (const s of boardClues(board)) expect(parseStreamLine(streamLine(s))).toEqual(s);
    expect(parseStreamLine(streamLine({ category: 'Old TV', level: 10, clue: 'A show about nothing, set in New York.', answer: 'Seinfeld' }))).toEqual({ category: 'Old TV', level: 10, clue: 'A show about nothing, set in New York.', answer: 'Seinfeld' });
  });

  it('sends the board as it stands, row by row, and asks for the whole board again at its size', () => {
    const { turns, part } = turnsFor(board);
    expect(turns.map((t) => t.role)).toEqual(['user']);
    expect(turns[0].content.startsWith(`${buildPrompt('space and snacks', 2, 2).replace(`\n${NAME_ASK}`, '')}\n\n`)).toBe(true);
    expect(keptIn(turns)).toEqual(['Space | 1 | This planet is nicknamed the Red Planet. | Mars', 'Snacks | 1 | Sold by the bucket at the movies. | Popcorn', 'Snacks | 2 | Chips piled with melted cheese. | Nachos']);
    expect(part.counts).toEqual({ all: 4 });
    expect(turns[0].content).toContain('Write the whole list again: exactly 2 categories with 2 levels each: 4 lines in all');
    expect(turns[0].content.endsWith(NAME_ASK)).toBe(true);
  });

  it('counts a clue as kept only when its clue and answer are both unchanged', () => {
    const { game } = boardChange(board, () => board);
    const after = [
      { category: 'Planets', level: 1, clue: 'This planet is nicknamed the Red Planet.', answer: 'Mars' },
      { category: 'Snacks', level: 1, clue: 'Sold by the bucket at the movies.', answer: 'Kettle corn' },
    ];
    expect(tally(boardClues(board), after, game.keyOf)).toEqual({ kept: 1, replaced: 1 });
  });

  it("puts the player's own tiles back word for word, whatever they typed in them", () => {
    const own = {
      id: '', name: 'Bands', blurb: '',
      categories: [
        { name: 'Rock | Roll', clues: [{ clue: 'This band is AC|DC.', answer: 'AC|DC' }, { clue: 'A first line\nand a second', answer: 'Two  lines' }] },
        { name: 'Pop', clues: [{ clue: 'Repeats Mars.', answer: 'Mars' }, { clue: 'Repeats Mars again.', answer: 'Mars' }] },
      ],
    };
    const { turns } = turnsFor(own);
    const lines = keptIn(turns);
    expect(lines).toHaveLength(4);
    for (const l of lines) expect(l.split('|')).toHaveLength(4);
    let cur = { ...own, categories: own.categories.map((c) => ({ ...c, clues: c.clues.map(() => ({ clue: '', answer: '' })) })) };
    const { game, place } = boardChange(own, () => cur);
    for (const l of lines) {
      const s = game.read(l, '');
      expect(s).not.toBeNull();
      cur = place(cur, s!);
    }
    expect(cur.categories).toEqual(own.categories);
  });

  it('checks only new clues', () => {
    const cur = { ...board, categories: board.categories.map((c) => ({ ...c, clues: c.clues.map(() => ({ clue: '', answer: '' })) })) };
    const { game } = boardChange(board, () => cur);
    expect(game.read('Space | 2 | This is the planet Mars. | Mars', '')).toBeNull(); // gives its answer away
    expect(game.read('Space | 2 | The largest planet. | Jupiter', '')).toEqual({ category: 'Space', level: 2, clue: 'The largest planet.', answer: 'Jupiter' });
  });
});

describe('Fix on a board', () => {
  const tile = (clue: string, answer: string) => ({ clue, answer });
  it('goes by each tile\'s place: two tiles with the same clue are two cards, and an uneven board loses none', () => {
    const b = {
      id: 'b', name: 'B', blurb: '', categories: [
        { name: 'Music', clues: [tile('Same clue.', 'One')] },
        { name: 'Music', clues: [tile('Same clue.', 'Two'), tile('Deeper.', 'Three')] },
        { name: '', clues: [tile('', ''), tile('Blank name.', 'Four')] },
      ],
    };
    const tiles = boardTiles(b);
    expect(tiles.map((t) => t.at)).toEqual([[0, 0], [1, 0], [1, 1], [2, 1]]);
    expect(tiles.map((t) => t.clue.category)).toEqual(['Music', 'Music (2)', 'Music (2)', 'Category 3']);
    const keys = tiles.map((t) => FIX.keyOf(t.clue));
    expect(new Set(keys).size).toBe(4);
    expect(boardClues(b)).toEqual(tiles.map((t) => t.clue));
  });
});
