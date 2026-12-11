// "Ask Claude" for Big Board: the prompt carries the quality bar from AGENTS.md, Claude writes one
// line per clue ("Category | level | clue | answer"), easiest row first, and each line lands on
// the board the moment it arrives.
import { streamLines } from '../../lib/claude';
import { SERVER_MAX_TOKENS } from '../../lib/wizard';
import type { QuizBoard } from '../../lib/packTypes';
import { parseStreamLine, streamCell, streamCells, streamLine, type StreamClue } from './parse';
import { MAX_CATEGORIES, MAX_LEVELS } from './board';
import { askedFor, cleanName, nameFrom, NAME_ASK, wizardMade } from '../../lib/wizardAsk';
import type { ChangeGame } from '../../lib/wizardChange';
import type { FixGame } from '../../lib/fixCards';

export const SYSTEM = `You write boards for a team quiz game that a host reads aloud at a house party. Players are adults in their 20s in the US.

A board has categories across and levels down. Level 1 is the easiest clue in its category, the last level the hardest.

Output format: one clue per line, exactly
Category | level | clue | answer
No numbering, no header, no blank lines, no commentary before or after. Use the same spelling of each category name on every line.
Write every category's level 1 first, then every category's level 2, and so on, so the board fills from the easiest row down.

Example lines (do not reuse them):
Space | 1 | This planet, fourth from the Sun, is nicknamed the Red Planet. | Mars
Space | 2 | The first person to walk on the Moon stepped down from this lander's ladder in 1969. | Neil Armstrong

Every clue must meet all of these:
1. Categories have short, fun names of 1 to 3 words, each a different angle on the topic.
2. Each column runs from easiest (level 1, something most of the room gets) to hardest (the last level, a real stretch).
3. Each clue is one or two sentences the host can read aloud in one breath, in your own words. Never copy from a quiz show or game, and no show-style framing ("This is…", answers phrased as questions).
4. Each clue has exactly one right answer, short (1 to 5 words).
5. The answer is never named or spelled out in its own clue or in another clue of the same category.
6. Check every fact. Leave out anything you are not sure of or that may have changed recently.
7. Never repeat a clue or an answer anywhere on the board.`;

const shape = (cats: number, levels: number) =>
  `${cats} ${cats === 1 ? 'category' : 'categories'} with ${levels} ${levels === 1 ? 'level' : 'levels'} each: ${cats * levels} lines in all, levels numbered 1 to ${levels}`;

/** The prompt for a board from the player's `request`, with no name ask. */
const boardAsk = (request: string, cats: number, levels: number, source = '') =>
  `${askedFor(request, 'a mix of everything', source)}\nWrite a board of ${shape(cats, levels)}.`;

/** The prompt for a board from the player's `request`, with a name for it. */
export function buildPrompt(request: string, cats: number, levels: number, source = ''): string {
  return `${boardAsk(request, cats, levels, source)}\n${NAME_ASK}`;
}

const tokensFor = (cats: number, levels: number) => Math.min(SERVER_MAX_TOKENS, Math.max(4000, 600 + cats * levels * 100));

/** Text compared loosely: case and spacing ignored. */
export const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const words = (s: string) => key(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2);

/** True when the clue names its own answer (every longer word of the answer appears in it). */
export function givesAway(clue: string, answer: string): boolean {
  const a = words(answer.replace(/^the\s+/i, ''));
  if (!a.length) return key(clue).includes(key(answer));
  const c = new Set(words(clue));
  return a.every((w) => c.has(w));
}

/**
 * Places one streamed clue on a board being built to `cats` × `levels`, or returns the same board
 * when the line has no place: a category past the count, a level off the board, a tile already
 * filled, a repeated clue or answer, or a clue that gives its answer away. `asWritten`: a tile the
 * player had before a change, put back as it was, without the checks on what Fizzwick writes.
 */
export function placeClue(b: QuizBoard, s: StreamClue, cats: number, levels: number, asWritten = false): QuizBoard {
  if (s.level > levels) return b;
  const all = b.categories.flatMap((c) => c.clues).filter((k) => k.clue);
  if (!asWritten && (all.some((k) => key(k.clue) === key(s.clue) || key(k.answer) === key(s.answer)) || givesAway(s.clue, s.answer))) return b;
  let ci = b.categories.findIndex((c) => key(c.name) === key(s.category));
  let categories = b.categories;
  if (ci < 0) {
    // A blank column ("Category 3" before any of its lines arrived) takes the new name.
    ci = categories.findIndex((c) => c.clues.every((k) => !k.clue));
    if (ci < 0 && categories.length >= cats) return b;
    if (ci < 0) categories = [...categories, { name: s.category, clues: Array.from({ length: levels }, () => ({ clue: '', answer: '' })) }];
    ci = ci < 0 ? categories.length - 1 : ci;
    categories = categories.map((c, i) => (i === ci ? { ...c, name: s.category } : c));
  }
  if (categories[ci].clues[s.level - 1]?.clue) return b;
  return {
    ...b,
    categories: categories.map((c, i) => (i !== ci ? c : { ...c, clues: c.clues.map((k, r) => (r === s.level - 1 ? { clue: s.clue, answer: s.answer } : k)) })),
  };
}

/** An empty board of the asked size, for the stream to fill: the chosen name or a fallback from the request. */
export function emptyBoardFor(request: string, cats: number, levels: number, advanceName = ''): QuizBoard {
  return {
    id: '', name: advanceName.trim() || nameFrom(request, 'My pack'), ...wizardMade('quiz', request),
    categories: Array.from({ length: cats }, (_, i) => ({ name: `Category ${i + 1}`, clues: Array.from({ length: levels }, () => ({ clue: '', answer: '' })) })),
  };
}

/**
 * Streams a board for the player's request; `onBoard` gets the board after every clue that lands
 * (`clue` true) and after Fizzwick names it (`clue` false: nothing new to hear).
 */
export async function generateBoard(opts: {
  topic: string;
  cats: number;
  levels: number;
  onBoard: (b: QuizBoard, clue: boolean) => void;
  signal?: AbortSignal;
  /** A pack to remake, as its source block (lib/remake.ts). */
  source?: string;
  /**
   * The name and description to start with, in place of the request's: a remade board's, from its
   * source. That name stays: Fizzwick is not asked for one.
   */
  start?: Pick<QuizBoard, 'name' | 'blurb' | 'about'>;
  advanceName?: string;
  /** The request holds a private pack's text. */
  isPrivate: boolean;
}): Promise<QuizBoard> {
  const cats = Math.min(MAX_CATEGORIES, Math.max(1, opts.cats));
  const levels = Math.min(MAX_LEVELS, Math.max(1, opts.levels));
  const wantsName = !opts.start && !opts.advanceName?.trim();
  let board = { ...emptyBoardFor(opts.topic, cats, levels, opts.advanceName), ...opts.start };
  await streamLines({
    system: SYSTEM,
    prompt: wantsName ? buildPrompt(opts.topic, cats, levels, opts.source) : boardAsk(opts.topic, cats, levels, opts.source),
    signal: opts.signal,
    maxTokens: tokensFor(cats, levels),
    isPrivate: opts.isPrivate,
    // Nobody can type in the board's name while it streams: Fizzwick's good name replaces the stand-in.
    onName: wantsName ? (raw) => {
      const name = cleanName(raw);
      if (!name) return;
      board = { ...board, name };
      opts.onBoard(board, false);
    } : undefined,
    onLine: (line) => {
      const s = parseStreamLine(line);
      if (!s) return;
      const next = placeClue(board, s, cats, levels);
      if (next === board) return;
      board = next;
      opts.onBoard(board, true);
    },
  });
  return board;
}

/** A stream cell compared loosely. */
const cellKey = (s: string) => key(streamCell(s));

/** A filled tile with where it sits: its category's index and its row. */
export interface BoardTile { clue: StreamClue; at: [category: number, row: number] }

/**
 * The board's filled tiles, row by row, easiest first, as the player wrote them, each with where it
 * sits; rows run to the longest category, so an uneven board loses none. Each category goes by its
 * name ("Category 3" when blank), and a name an earlier category already has by its place too
 * ("Music (3)"), so no two tiles share a category and level.
 */
export function boardTiles(b: QuizBoard): BoardTile[] {
  const levels = Math.max(0, ...b.categories.map((c) => c.clues.length));
  const seen = new Set<string>();
  const names = b.categories.map((c, i) => {
    const name = c.name.trim() || `Category ${i + 1}`;
    const unique = seen.has(cellKey(name)) ? `${name} (${i + 1})` : name;
    seen.add(cellKey(unique));
    return unique;
  });
  return Array.from({ length: levels }, (_, r) => b.categories.flatMap((c, i): BoardTile[] => {
    const k = c.clues[r];
    return k && k.clue.trim() && k.answer.trim() ? [{ clue: { category: names[i], level: r + 1, clue: k.clue, answer: k.answer }, at: [i, r] }] : [];
  })).flat();
}

/** The board's filled tiles, row by row, easiest first, as the player wrote them. */
export const boardClues = (b: QuizBoard): StreamClue[] => boardTiles(b).map((t) => t.clue);

/** A tile compared as it travels in a stream line (case and spacing aside). */
const tileKey = (clue: string, answer: string) => `${key(streamCell(clue))}\u0000${key(streamCell(answer))}`;
const clueKey = (s: StreamClue) => tileKey(s.clue, s.answer);

/**
 * "Ask for changes" on board `before`: the whole board again at its size (a clue is kept when its
 * clue and answer are). His list is `before`'s tiles in safe stream lines. A line that brings back
 * one of those tiles puts the player's own tile back exactly, without the checks on new clues;
 * only new clues are checked (`placeClue`). `place` puts a line's clue on the board being written.
 */
export function boardChange(before: QuizBoard, current: () => QuizBoard): { game: ChangeGame<StreamClue>; place: (b: QuizBoard, s: StreamClue) => QuizBoard } {
  const cats = before.categories.length;
  const levels = Math.max(1, ...before.categories.map((c) => c.clues.length));
  const own = new Map(boardClues(before).map((s) => [clueKey(s), s]));
  const names = new Map(before.categories.map((c) => [key(streamCell(c.name)), c.name]));
  const named = (s: StreamClue): StreamClue => ({ ...s, category: names.get(key(streamCell(s.category))) ?? s.category });
  const mine = (s: StreamClue) => own.get(clueKey(s))?.clue === s.clue;
  const place = (b: QuizBoard, s: StreamClue) => placeClue(b, s, cats, levels, mine(s));
  const read = (line: string): StreamClue | null => {
    const cells = streamCells(line);
    const was = cells && own.get(tileKey(cells.clue, cells.answer));
    const s = was ? named({ ...cells, clue: was.clue, answer: was.answer }) : parseStreamLine(line);
    const b = current();
    return s && place(b, named(s)) !== b ? named(s) : null;
  };
  return {
    place,
    game: {
      system: SYSTEM,
      maxTokens: tokensFor(cats, levels),
      first: (request) => boardAsk(request, cats, levels),
      line: streamLine,
      read,
      keyOf: clueKey,
      describe: () => shape(cats, levels),
      max: cats * levels,
      avoidLine: streamLine,
      avoidKey: clueKey,
    },
  };
}

/**
 * "Fix" on a board: each new clue stays in its category and row (so each column still runs from
 * easiest to hardest) and may keep its answer; no clue or answer may repeat one on the board, and
 * a clue that names its own answer is never offered.
 */
export const FIX: FixGame<StreamClue> = {
  system: SYSTEM,
  line: streamLine,
  read: (line) => {
    const s = parseStreamLine(line);
    return s && !givesAway(s.clue, s.answer) ? s : null;
  },
  // A tile goes by its place (category and level, unique on the board: boardTiles), never by its
  // text, so two tiles with the same clue are marked and replaced on their own.
  keyOf: (s) => `${cellKey(s.category)}|${s.level}`,
  keysOf: (s) => [cellKey(s.clue), `answer:${cellKey(s.answer)}`],
  slotOf: (s) => `${cellKey(s.category)}|${s.level}`,
  role: 'each clue stays in its category and at its level (the line keeps the same category and level), as easy or as hard as that level should be, so each column still runs from easiest to hardest; it may keep its answer',
  tokens: 90,
  avoidLine: streamLine,
  avoidKey: (s) => cellKey(s.clue),
};
