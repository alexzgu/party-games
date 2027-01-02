import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDelimited } from './packDelimited';
import { exportWarning, formatPackExport } from './packExport';
import { parsePackImport } from './packTransfer';
import type { GibberishPack, PackTransferGameId, QuizBoard, SpectrumPack, WordDeck } from './packTypes';
import {
  commitTransferPacks, currentTransferPack, FORMAT, MAX_FILE_BYTES, MAX_PACKS,
  sanitizeTransferPack, snapshotTransferPack, type TransferPack,
} from './packfile';

const meta = { id: 'transfer-fixture', name: 'Transfer fixture', blurb: 'From the party', private: true };
const clue = (clue: string, answer: string) => ({ clue, answer });
const prompt = 'A terrible name for a boat';
const packs: Record<PackTransferGameId, TransferPack> = {
  forehead: { ...meta, emoji: '🦊', words: ['Snow Fox', 'Red Panda'] },
  dial: { ...meta, cards: [{ left: 'Cold', right: 'Hot' }] },
  gibberish: { ...meta, cards: [{ phrase: 'Eye Scream', answer: 'Ice Cream', hint: 'Food' }] },
  quiz: { ...meta, categories: [
    { name: 'Zoo', clues: [clue('', ''), clue('Striped horse', 'Zebra')] },
    { name: 'Art', clues: [clue('Blue plus yellow', 'Green'), clue('Red plus blue', 'Purple')] },
  ] },
  taboo: { ...meta, cards: [{ word: 'Pizza', banned: ['Cheese', 'Slice', 'Pepperoni', 'Italian', 'Delivery'] }] },
  quick: { ...meta, prompts: ['things in a fridge'] },
  snark: { ...meta, prompts: [prompt], safety: { [prompt]: 'The Sinker' },
    finals: [{ prompt: 'Three things you never say on a boat', house: ['Iceberg!', 'Who can swim?', 'Oops'] }] },
  salad: { ...meta, secrets: [{ answer: 'Taco', category: 'thing', level: 'easy', also: ['Tacos', 'Taquito'],
    words: { noun: ['a shell', 'a tortilla', 'a meal'], adjective: ['crunchy', 'folded', 'spicy'],
      verb: ['eat', 'fill', 'fold'], place: ['at home', 'by a truck', 'in town'],
      time: ['after work', 'at lunch', 'before dinner'] } }] },
  brawl: { ...meta, titles: ["World's okayest intern"] },
  rather: { ...meta, prompts: ['read minds or see the future'] },
  likely: { ...meta, prompts: ['miss the flight home'] },
  trivia: { ...meta, questions: ['Science | Which planet is called the Red Planet? | Mars | Venus | Mercury | Jupiter'] },
  sketch: { ...meta, words: ['Canoe'], ideas: ['A bear roasting marshmallows'] },
  hand: { ...meta, prompts: ['My RA wrote me up for ___'], answers: ['A suspiciously large rice cooker'] },
};

const games = Object.keys(packs) as PackTransferGameId[];
const formats = [
  ['json', '.json', 'json'],
  ['csv', '.csv', 'csv'],
  ['text', '.md', 'markdown'],
] as const;

describe.each(games)('%s portable pack', game => {
  const pack = packs[game];
  it('sanitizes and snapshots only portable fields', () => {
    const stored = { ...pack, shared: true, custom: true, added: '2026-12-11' };
    expect(sanitizeTransferPack(game, stored)).toEqual({ ok: true, pack, dropped: 0, warnings: [] });
    expect(snapshotTransferPack(game, stored)).toEqual(pack);
  });

  it('round-trips pasted CSV even with structured text in the blurb', () => {
    const original = { ...pack, blurb: 'A | B, C = D' };
    const result = parsePackImport(game, formatPackExport(game, [original], 'csv').text);
    expect(result).toMatchObject({ format: 'csv', errors: [], warnings: [] });
    expect(result.drafts.map(d => d.pack)).toEqual([original]);
    expect(result.drafts[0]).toMatchObject({ private: true, dropped: 0 });
  });

  it.each(formats)('round-trips %s', (format, ext, detected) => {
    const file = formatPackExport(game, [pack], format);
    expect(file.ext).toBe(ext);
    const result = parsePackImport(game, file.text, { filename: 'pack' + ext });
    expect(result).toMatchObject({ format: detected, errors: [], warnings: [], needsAiSuggestion: false });
    expect(result.drafts.map(d => d.pack)).toEqual([pack]);
    expect(result.drafts[0]).toMatchObject({ private: true, dropped: 0 });
    if (game === 'quiz') expect(result.drafts[0].itemCount).toBe(3);
  });
});

describe('spreadsheet cells', () => {
  it.each([',', '\t'] as const)('reads quoted records with delimiter %j', delimiter => {
    const first = '"a,\t""b"""';
    const second = '"one\r\ntwo"';
    const input = '\uFEFF' + [first, second, ''].join(delimiter) + '\r\n';
    expect(parseDelimited(input, delimiter)).toEqual({ rows: [['a,\t"b"', 'one\r\ntwo', '']] });
  });

  it('reverses formula protection exclusively for Party Box CSV', () => {
    const words = ['=SUM(A1)', '+tax', '-fees', '@home', "'tis"];
    const escaped = words.map(word => "'" + word);
    const file = formatPackExport('forehead', [{ ...meta, emoji: '🦊', words }], 'csv');
    expect(file.text.startsWith('\uFEFF')).toBe(true);
    expect(parseDelimited(file.text, ',').rows.slice(1).map(row => row.at(-1))).toEqual(escaped);
    const party = parsePackImport('forehead', file.text, { filename: 'party.csv' });
    expect(party.drafts[0]?.pack).toMatchObject({ words });
    const thirdParty = parsePackImport('forehead', ['word', ...escaped].join('\r\n'), { filename: 'other.csv' });
    expect(thirdParty.drafts[0]?.pack).toMatchObject({ words: escaped });
  });

  it.each([['csv', ','], ['tsv', '\t']])('maps third-party %s headers by name', (format, delimiter) => {
    const text = '\uFEFFright' + delimiter + 'left\r\nHot' + delimiter + 'Cold';
    const result = parsePackImport('dial', text, { filename: 'third-party.' + format });
    expect(result).toMatchObject({ format, errors: [], drafts: [{ pack: { cards: [{ left: 'Cold', right: 'Hot' }] } }] });
  });
});

const handwritten: [PackTransferGameId, string, object][] = [
  ['dial', 'Cold - Hot', { cards: [{ left: 'Cold', right: 'Hot' }] }],
  ['quiz', '# Space\nRed planet | Mars', { categories: [{ name: 'Space', clues: [clue('Red planet', 'Mars')] }] }],
  ['quiz', '# Symbols\n| Clue | Answer |\n| --- | --- |\n| Read A \\| B | Pipe |',
    { categories: [{ name: 'Symbols', clues: [clue('Read A | B', 'Pipe')] }] }],
  ['gibberish', 'Eye Scream = Ice Cream (Food)', { cards: [{ phrase: 'Eye Scream', answer: 'Ice Cream', hint: 'Food' }] }],
  ['taboo', 'Pizza: Cheese, Slice, Pepperoni, Italian, Delivery', { cards: [
    { word: 'Pizza', banned: ['Cheese', 'Slice', 'Pepperoni', 'Italian', 'Delivery'] },
  ] }],
  ['forehead', '- Salt, Pepper\n2. Sugar', { words: ['Salt, Pepper', 'Sugar'] }],
  ['forehead', 'Salt, Pepper\nBread, Butter', { words: ['Salt, Pepper', 'Bread, Butter'] }],
];

it.each(handwritten)('imports handwritten %s from %j', (game, text, expected) => {
  const result = parsePackImport(game, text);
  expect(result).toMatchObject({ errors: [], warnings: [], drafts: [{ pack: expected, dropped: 0 }] });
});

describe('transfer limits and diagnostics', () => {
  it('warns only beyond the inclusive pack and byte limits', () => {
    const many = Array.from({ length: MAX_PACKS }, (_, i) => ({ ...packs.forehead, id: 'pack-' + i }));
    const raw = formatPackExport('forehead', many, 'json').text;
    const json = raw + ' '.repeat(MAX_FILE_BYTES - new Blob([raw]).size);
    expect(new Blob([json]).size).toBe(MAX_FILE_BYTES);
    expect(exportWarning(many.length, MAX_FILE_BYTES)).toBe('');
    expect(parsePackImport('forehead', json).drafts).toHaveLength(MAX_PACKS);
    expect(exportWarning(many.length, MAX_FILE_BYTES + 1)).toMatch(/1 MB.*separately/);
    expect(parsePackImport('forehead', json + ' ').drafts).toEqual([]);
    many.push(packs.forehead);
    const extra = formatPackExport('forehead', many, 'json').text;
    expect(exportWarning(many.length, new Blob([extra]).size)).toMatch(/100 packs.*separately/);
    expect(parsePackImport('forehead', extra).errors).toEqual(['Too many packs.']);
  });

  it.each(formats)('names the other game in %s, including oversized exports', format => {
    const text = formatPackExport('dial', [packs.dial], format).text;
    for (const maxBytes of [MAX_FILE_BYTES, 10]) {
      expect(parsePackImport('forehead', text, { maxBytes }).errors).toEqual([expect.stringContaining('open Spectrum')]);
    }
  });

  it.each([['song', FORMAT, 'Earworm is no longer in Party Box.'], ['dial', FORMAT + 1, 'newer Party Box']] as const)(
    'identifies %s version %i in a file or its prefix', (game, jerkBox, message) => {
      const json = JSON.stringify({ jerkBox, game, packs: [packs.dial] });
      for (const text of [json, json.padEnd(MAX_FILE_BYTES + 1)]) {
        expect(parsePackImport('forehead', text).errors).toEqual([expect.stringContaining(message)]);
      }
    });
});

describe('rejected imports', () => {
  const cases = [
    JSON.stringify({ jerkBox: FORMAT, game: 'quick', packs: [packs.forehead] }),
    JSON.stringify({ jerkBox: FORMAT + 1, game: 'forehead', packs: [packs.forehead] }),
    '{"words":[\nRed Panda\nSnow Fox',
  ];
  it.each(cases)('rejects JSON without falling back to lines: %s', text => {
    expect(parsePackImport('forehead', text)).toMatchObject({
      format: 'json', drafts: [], errors: [expect.any(String)], needsAiSuggestion: true,
    });
  });

  it('rejects conflicting metadata even after another pack was read', () => {
    const csv = formatPackExport('forehead', [
      packs.forehead, { ...packs.forehead, id: 'other' }, { ...packs.forehead, name: 'Contradiction' },
    ], 'csv');
    expect(parsePackImport('forehead', csv.text)).toMatchObject({
      format: 'csv', drafts: [], errors: [expect.stringMatching(/conflicting metadata/i)],
    });
  });

  it('enforces the file limit in UTF-8 bytes', () => {
    const text = 'é'.repeat(Math.floor(MAX_FILE_BYTES / 2) + 1);
    expect(parsePackImport('forehead', text)).toMatchObject({
      drafts: [], errors: [expect.stringMatching(/too large/i)], needsAiSuggestion: true,
    });
  });

  it('rejects out-of-range Big Board CSV levels without unbounded allocation and skips duplicate occupied levels', () => {
    const csv = [
      'partybox_version,game,pack_id,pack_name,blurb,private,category_index,category,level,clue,answer',
      '1,quiz,p1,Huge,Test,,1,Space,99999999,Red planet,Mars',
    ].join('\r\n');
    const r = parsePackImport('quiz', csv);
    expect(r.drafts).toEqual([]);
    expect(r.errors.length).toBeGreaterThan(0);

    const dupLvl = [
      'partybox_version,game,pack_id,pack_name,blurb,private,category_index,category,level,clue,answer',
      '1,quiz,p1,DupLvl,Test,,1,Space,1,First clue,First answer',
      '1,quiz,p1,DupLvl,Test,,1,Space,1,Overwrite clue,Overwrite answer',
    ].join('\r\n');
    const r2 = parsePackImport('quiz', dupLvl);
    expect(r2.errors).toEqual([]);
    expect((r2.drafts[0].pack as QuizBoard).categories[0].clues).toEqual([{ clue: 'First clue', answer: 'First answer' }]);
    expect(r2.drafts[0].dropped).toBe(1);
  });

  it('keeps duplicate Big Board category names separate across Markdown round-trips', () => {
    const dup: QuizBoard = {
      id: 'dup', name: 'Dupes', blurb: 'Two same-named columns',
      categories: [
        { name: 'Mix', clues: [{ clue: 'C1', answer: 'A1' }, { clue: 'C2', answer: 'A2' }] },
        { name: 'Mix', clues: [{ clue: 'C3', answer: 'A3' }, { clue: 'C4', answer: 'A4' }] },
      ],
    };
    const md = formatPackExport('quiz', [dup], 'text');
    const parsed = parsePackImport('quiz', md.text, { filename: 'dupes.md' });
    expect(parsed.errors).toEqual([]);
    expect((parsed.drafts[0].pack as QuizBoard).categories).toEqual(dup.categories);
    const threeColMd = [
      '## Category: Mix', '| Category | Clue | Answer |', '| --- | --- | --- |', '| Mix | C1 | A1 |',
      '## Category: Mix', '| Category | Clue | Answer |', '| --- | --- | --- |', '| Mix | C2 | A2 |',
    ].join('\n');
    const parsed3 = parsePackImport('quiz', threeColMd, { filename: 'dupes3.md' });
    expect((parsed3.drafts[0].pack as QuizBoard).categories).toHaveLength(2);
  });

  it('does not let CSV sniffing hijack Markdown or comma-containing pipe text', () => {
    const dialText = 'Hot, spicy | Cold, bland\nFast, loud | Slow, quiet';
    const r = parsePackImport('dial', dialText);
    expect(r.errors).toEqual([]);
    expect((r.drafts[0].pack as SpectrumPack).cards).toEqual([
      { left: 'Hot, spicy', right: 'Cold, bland' },
      { left: 'Fast, loud', right: 'Slow, quiet' },
    ]);
    const quoteMd = '"Unclosed quote line\nSecond word';
    const r2 = parsePackImport('forehead', quoteMd, { filename: 'notes.md' });
    expect(r2.errors).toEqual([]);
    expect((r2.drafts[0].pack as WordDeck).words).toHaveLength(2);
  });

  it('round-trips gibberish Markdown values containing quotes, commas, and parentheses', () => {
    const gib: GibberishPack = {
      id: 'gib-special', name: 'Quoted Gib', blurb: 'Edge cases',
      cards: [{ phrase: 'Ray = Bee, (One)', answer: 'A, (B) = C', hint: 'Film (2000)' }],
    };
    const md = formatPackExport('gibberish', [gib], 'text');
    const parsed = parsePackImport('gibberish', md.text, { filename: 'gib.md' });
    expect(parsed.errors).toEqual([]);
    expect((parsed.drafts[0].pack as GibberishPack).cards).toEqual(gib.cards);
  });

  it('parses handwritten gibberish tails with nested, sibling, missing-space, quoted, and stray-quote parens', () => {
    const cases: [string, { phrase: string; answer: string; hint: string }][] = [
      // Nested parens in hint (with and without spaces)
      ['P1 = Answer (Movie (2001))', { phrase: 'P1', answer: 'Answer', hint: 'Movie (2001)' }],
      ['P2 = Answer (Movie(2001))', { phrase: 'P2', answer: 'Answer', hint: 'Movie(2001)' }],
      ['P3 = Answer (A (B (C)))', { phrase: 'P3', answer: 'Answer', hint: 'A (B (C))' }],
      // Sibling parens in hint or answer
      ['P4 = Answer (TV (US) (90s))', { phrase: 'P4', answer: 'Answer', hint: 'TV (US) (90s)' }],
      ['P5 = Foo (Bar) (Hint)', { phrase: 'P5', answer: 'Foo (Bar)', hint: 'Hint' }],
      // Parens in both answer and hint
      ['P6 = Star Wars (1977) (Movie)', { phrase: 'P6', answer: 'Star Wars (1977)', hint: 'Movie' }],
      ['P7 = Spider-Man (2002) (Movie (Action))', { phrase: 'P7', answer: 'Spider-Man (2002)', hint: 'Movie (Action)' }],
      // Stray inch/double quotes in unquoted text
      ['P8 = 12" Sub (Food)', { phrase: 'P8', answer: '12" Sub', hint: 'Food' }],
      ['P9 = 6" Sub (Fast Food (US))', { phrase: 'P9', answer: '6" Sub', hint: 'Fast Food (US)' }],
      ['P10 = Answer (12" Pizza)', { phrase: 'P10', answer: 'Answer', hint: '12" Pizza' }],
      ['P11 = Answer (12" Pizza (NY))', { phrase: 'P11', answer: 'Answer', hint: '12" Pizza (NY)' }],
      ['P12 = Say "hi" (Phrase)', { phrase: 'P12', answer: 'Say "hi"', hint: 'Phrase' }],
      ['P13 = Say "a (b)" (Phrase)', { phrase: 'P13', answer: 'Say "a (b)"', hint: 'Phrase' }],
      // Missing space before outer '('
      ['P14 = Answer(Hint)', { phrase: 'P14', answer: 'Answer', hint: 'Hint' }],
      ['P15 = Answer(Movie (2001))', { phrase: 'P15', answer: 'Answer', hint: 'Movie (2001)' }],
      ['P16 = 12"Sub(Food)', { phrase: 'P16', answer: '12"Sub', hint: 'Food' }],
      // Quoted forms, escaped quotes, backslashes, parens inside quotes, spaces after '('
      ['P17 = "A (B" ("C)D")', { phrase: 'P17', answer: 'A (B', hint: 'C)D' }],
      ['P18 = "Say \\"hi\\" (1)" ( "Hint \\\\ (2)" )', { phrase: 'P18', answer: 'Say "hi" (1)', hint: 'Hint \\ (2)' }],
      ['P19 = "Foo (Bar)" ()', { phrase: 'P19', answer: 'Foo (Bar)', hint: '' }],
      ['P20 = "Foo (Bar)"', { phrase: 'P20', answer: 'Foo (Bar)', hint: '' }],
      ['P21 = Answer ("")', { phrase: 'P21', answer: 'Answer', hint: '' }],
      ['P22 = Answer ("Quote" (2000))', { phrase: 'P22', answer: 'Answer', hint: '"Quote" (2000)' }],
      ['P23 = "Lead" Word (Hint)', { phrase: 'P23', answer: '"Lead" Word', hint: 'Hint' }],
      // Unclosed quotes (graceful handling, no hang or crash)
      ['P24 = "Unclosed (Hint)', { phrase: 'P24', answer: '"Unclosed', hint: 'Hint' }],
      ['P25 = Answer ("Unclosed)', { phrase: 'P25', answer: 'Answer', hint: '"Unclosed' }],
      ['P26 = Answer ("Unclosed"', { phrase: 'P26', answer: 'Answer ("Unclosed"', hint: '' }],
      ['P27 = "Trailing\\', { phrase: 'P27', answer: '"Trailing\\', hint: '' }],
      // Unbalanced parens (graceful fallback)
      ['P28 = Answer (Hint))', { phrase: 'P28', answer: 'Answer (Hint))', hint: '' }],
      ['P29 = Answer ((Hint)', { phrase: 'P29', answer: 'Answer ((Hint)', hint: '' }],
      ['P30 = Answer (Movie (2001)', { phrase: 'P30', answer: 'Answer (Movie (2001)', hint: '' }],
      ['P31 = Answer (Hint', { phrase: 'P31', answer: 'Answer (Hint', hint: '' }],
      ['P32 = Answer )', { phrase: 'P32', answer: 'Answer )', hint: '' }],
      ['P33 = (Hint)', { phrase: 'P33', answer: '(Hint)', hint: '' }],
      ['P34 = (A (B))', { phrase: 'P34', answer: '(A (B))', hint: '' }],
      // Literal ')' in answer with valid hint (matches packExport output)
      ['P35 = Smiley :) (Emoji)', { phrase: 'P35', answer: 'Smiley :)', hint: 'Emoji' }],
    ];
    for (const [line, expected] of cases) {
      const parsed = parsePackImport('gibberish', line);
      expect(parsed.errors, line).toEqual([]);
      expect((parsed.drafts[0].pack as GibberishPack).cards, line).toEqual([expected]);
    }
  });

  it('round-trips gibberish Markdown exports with nested parens, quotes, escapes, and inch marks', () => {
    const gib: GibberishPack = {
      id: 'gib-nested', name: 'Nested Gib', blurb: 'Export round-trip',
      cards: [
        { phrase: 'P1', answer: 'Star Wars (1977)', hint: 'Movie (Sci-Fi (Classic))' },
        { phrase: 'P2', answer: '12" Sub', hint: 'Fast Food (US)' },
        { phrase: 'P3', answer: 'Say "hi" (1)', hint: '12" Pizza (NY)' },
        { phrase: 'P4', answer: '"Quoted" \\ (A)', hint: '"Hint" \\ (B)' },
        { phrase: 'P5', answer: 'Only (Parens)', hint: '' },
        { phrase: 'P6', answer: 'Smiley :)', hint: 'Emoji (Text)' },
        { phrase: 'P7', answer: 'Trail\\', hint: 'Backslash' },
        { phrase: 'P8', answer: 'Ends"', hint: 'Inches"' },
        { phrase: 'P9', answer: 'Alpha = (Beta)', hint: '((Unbalanced' },
      ],
    };
    const md = formatPackExport('gibberish', [gib], 'text');
    const parsed = parsePackImport('gibberish', md.text, { filename: 'nested.md' });
    expect(parsed.errors).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect((parsed.drafts[0].pack as GibberishPack).cards).toEqual(gib.cards);
  });

  it('skips malformed bracket/JSON cells instead of crashing import and rejects empty-array packs', () => {
    const saladCsv = [
      'answer,category,level,also,words',
      'BadRow,thing,easy,[unclosed,{not-json',
      'GoodRow,thing,easy,[],["a"]',
    ].join('\n');
    const r = parsePackImport('salad', saladCsv, { filename: 'bad.csv' });
    expect(r.format).toBe('csv');
    expect(sanitizeTransferPack('forehead', { name: 'Empty', blurb: '', words: [] }).ok).toBe(false);
    expect(sanitizeTransferPack('salad', { name: 'Empty', blurb: '', secrets: [] }).ok).toBe(false);
  });
});

afterEach(() => vi.unstubAllGlobals());

it.each(['forehead', 'salad'] as const)('previews %s locally and saves private copies under fresh names and IDs', game => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => memory.set(key, value)),
    removeItem: vi.fn((key: string) => memory.delete(key)),
    clear: vi.fn(() => memory.clear()),
  };
  const fetch = vi.fn(() => { throw new Error('Unexpected network request'); });
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('fetch', fetch);
  const pack = packs[game];
  const preview = parsePackImport(game, formatPackExport(game, [pack], 'json').text);
  expect(preview.drafts.map(d => d.pack)).toEqual([pack]);
  expect(storage.setItem).not.toHaveBeenCalled();
  expect(storage.removeItem).not.toHaveBeenCalled();
  expect(storage.clear).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();

  const first = preview.drafts[0].pack;
  expect(commitTransferPacks(game, [first])).toEqual({ ok: true, ids: [pack.id], names: [pack.name] });
  const copy = { ...first, blurb: 'Second copy' };
  const nextId = pack.id + '-2';
  const nextName = pack.name + ' (2)';
  expect(commitTransferPacks(game, [copy])).toEqual({ ok: true, ids: [nextId], names: [nextName] });
  expect(currentTransferPack(game, pack.id)).toMatchObject(pack);
  expect(currentTransferPack(game, nextId)).toMatchObject({ ...copy, id: nextId, name: nextName, custom: true });
  expect(fetch).not.toHaveBeenCalled();
});
