// Pack files: packs saved to a file to keep or send to friends, and read back in on any phone.
// A file is {"jerkBox": 1, "game": "<game id>", "packs": [...]} (the marker keeps the app's first
// name, so files from before the rename and phones not yet updated still read), each pack in its stored shape, as
// stored at that moment, without the fields that only mean something on one phone (custom, added, the shared mark,
// `about`; a description an older version made from the request is the neutral one instead); a private
// pack says so (`"private": true`), so its copy imports private and is never shared by hand by mistake. Reading a file
// checks every item with that game's own rules (the ones its pack editor or paste route uses),
// drops the items that fail with a count, and saves each pack as the player's own under an id
// nothing on the phone uses yet, so an import never overwrites a pack and never comes in marked shared.
import { APP, gameName, GAMES, RETIRED_GAMES, type PackGameId } from '../app.config';
import {
  customBrawl, customDecks, customGibberish, customHand, customQuick, customQuiz, customSalad, customLikely, customRather, customSketch, customSnark, customSpectra, customTaboo, customTrivia,
} from './packs/stores';
import { slugify, madeFromRequest, neutralDescription } from './packTypes';
import type {
  BrawlPack, GibberishCard, HandPack, SketchPack, GibberishPack, QuickPack, QuizBoard, QuizCategory, RatherPack, SnarkPack, TriviaPack, LikelyPack,
  PackTransferGameId, SaladPack, Spectrum, SpectrumPack, TabooCard, TabooPack, WordDeck, Marks,
} from './packTypes';
import { MAX_ITEM_CHARS, MAX_WORDS_PER_ITEM } from '../games/forehead/words';
import { DEFAULT_ICON, oneIcon } from './icon';
import { parsePair } from '../games/dial/generate';
import { cardId as spectrumId } from '../games/dial/state';
import { checkCard } from '../games/gibberish/parse';
import { boardSize, MAX_CATEGORIES, MAX_LEVELS, sizeProblem, tidyBoard } from '../games/quiz/board';
import { cleanPrompt, promptError } from '../games/quick/parse';
import { promptProblem } from '../games/snark/prompts';
import { readFinals } from '../games/snark/finals';
import { ANSWER_MAX } from '../games/snark/logic';
import { cardId as tabooId, cardProblems, tidy as tidyTaboo } from '../games/taboo/cards';
import { checked, type ListSpec } from './listSpec';
import { freshId, freshName, partCount, splitPack } from './splitPack';
import { newPid as randomId } from './room/code';
import { SHAPE } from './libraryShape';
import { sanitizeSaladSecrets } from '../games/salad/packRules';
import { unitOf } from './packUnits';
import { readCover, type CoverSpec } from './coverShape';
import { coverOf, setThumb } from './packThumbs.svelte';

export { freshId, freshName };
import { BRAWL_LISTS } from '../games/brawl/rules';
import { HAND_LISTS } from '../games/hand/rules';
import { SKETCH_LISTS } from '../games/sketch/rules';
import { RATHER_LISTS } from '../games/rather/rules';
import { TRIVIA_LISTS } from '../games/trivia/rules';
import { LIKELY_LISTS } from '../games/likely/rules';

export const FORMAT = 1;
export const MAX_FILE_BYTES = 1_000_000;
/** Limits of the file format, well above any pack made so far. */
export const MAX_PACKS = 100;
export const MAX_ITEMS = 1000;

export type AnyPack = WordDeck | SpectrumPack | GibberishPack | QuizBoard | QuickPack | SnarkPack | TabooPack | BrawlPack | SketchPack | HandPack | RatherPack | TriviaPack | LikelyPack;
export type TransferPack = AnyPack | SaladPack;
type Field = 'words' | 'cards' | 'categories' | 'prompts' | 'titles' | 'answers' | 'ideas' | 'questions';

/** Games whose packs are plain text lists, checked by their specs (listPack.ts). */
const LIST_SPECS: Partial<Record<PackGameId, readonly ListSpec[]>> = { brawl: BRAWL_LISTS, hand: HAND_LISTS, sketch: SKETCH_LISTS, rather: RATHER_LISTS, trivia: TRIVIA_LISTS, likely: LIKELY_LISTS };

/**
 * Each game's item lists, the main one first: what the Community library calls a pack's items.
 * Bad Hand's answers and Sketchy's ideas go beside them (`packParts` extra).
 */
const LISTS: Record<PackGameId, readonly Field[]> = {
  forehead: ['words'], dial: ['cards'], gibberish: ['cards'], quiz: ['categories'], quick: ['prompts'], snark: ['prompts'], taboo: ['cards'],
  brawl: ['titles'], hand: ['prompts', 'answers'], sketch: ['words', 'ideas'], rather: ['prompts'], trivia: ['questions'], likely: ['prompts'],
};
const FIELD = (game: PackGameId): Field => LISTS[game][0];

export { unitOf };

export const NOT_A_PACK_FILE = `This isn't a ${APP.name} pack file.`;

// ---- Writing

/**
 * The pack as it goes in a file or to the library: id, name, emoji (Heads Down. only), blurb and
 * items (Snark Tank: stock answers and finals too, when it has them; Bad Hand and Sketchy: both
 * their lists). A description made from the request (`madeFromRequest`) never goes: the neutral
 * one does instead.
 */
function plain(game: PackTransferGameId, p: TransferPack): Record<string, unknown> {
  const { safety, finals } = game === 'snark' ? (p as SnarkPack) : {};
  const lists = game === 'salad' ? { secrets: (p as SaladPack).secrets }
    : Object.fromEntries(LISTS[game].map((f) => [f, (p as unknown as Record<Field, unknown>)[f] ?? []]));
  return {
    id: p.id, name: p.name, ...(game === 'forehead' ? { emoji: (p as WordDeck).emoji } : {}), blurb: madeFromRequest(p.blurb) ? neutralDescription(game) : p.blurb,
    ...lists, ...(safety ? { safety } : {}), ...(finals ? { finals } : {}),
  };
}

/** The name of a game's (main) items field in a pack ('words', 'cards', …). */
export const itemsField = (game: PackGameId): Field => FIELD(game);

/** Every item list of a game's packs, the main one first (Bad Hand: prompts, answers). */
export const listFields = (game: PackGameId): readonly Field[] => LISTS[game];

/**
 * A pack's (main) items, and the fields beside them a file keeps (emoji; Snark Tank's stock
 * answers and finals; Bad Hand's answers, Sketchy's ideas).
 */
export function packParts(game: PackGameId, p: AnyPack): { items: unknown[]; extra: Record<string, unknown> } {
  const { [FIELD(game)]: items, id: _id, name: _name, blurb: _blurb, ...extra } = plain(game, p);
  return { items: items as unknown[], extra };
}

/** `n` of a list called `many` (plural): "1 word", "16 finals", "1 category". */
const counted = (n: number, many: string): string => `${n} ${n !== 1 ? many : many === 'categories' ? 'category' : many.slice(0, -1)}`;

/**
 * What a pack carries to the Community library, in a few words, the same way in every game and
 * counted from what is sent (`packParts`): "60 words"; Bad Hand's and Sketchy's two lists ("30
 * prompts, 120 answers"); Snark Tank's stock answers and finals beside its prompts ("80 prompts,
 * 80 stock answers, 16 finals"); a Big Board's "5 categories, 25 clues" (`boardSize`). A list
 * beside the main one is named only when it has something. A designed cover adds ", cover". `brief`, for a phone's width: Snark
 * Tank's "answers", a Big Board's clues only.
 */
export function packPayload(game: PackGameId, pack: AnyPack, brief = false): string {
  const cover = pack.id && coverOf(game, pack.id) ? ', cover' : '';
  if (game === 'quiz') return boardSize(pack as QuizBoard, brief) + cover;
  const { items, extra } = packParts(game, pack);
  const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
  const [main, ...rest] = LISTS[game];
  const lists: [unknown[], string][] = [[items, rest.length ? main : unitOf(game)], ...rest.map((f): [unknown[], string] => [list(extra[f]), f])];
  if (game === 'snark') {
    const safety = extra.safety && typeof extra.safety === 'object' ? Object.keys(extra.safety) : [];
    lists.push([safety, brief ? 'answers' : 'stock answers'], [list(extra.finals), 'finals']);
  }
  return lists.filter(([l], i) => i === 0 || l.length > 0).map(([l, many]) => counted(l.length, many)).join(', ') + cover;
}

/** A pack of `game` holding only `items`, as its main list: what a review's kept items save as when nothing else goes with them. */
export const listedPack = (game: PackGameId, items: readonly unknown[]): AnyPack =>
  ({ id: '', name: '', blurb: '', [FIELD(game)]: [...items] }) as unknown as AnyPack;

export function snapshotTransferPack(game: PackTransferGameId, pack: TransferPack): Record<string, unknown> {
  const cover = coverOf(game, pack.id);
  return { ...plain(game, pack), ...(cover ? { cover } : {}), ...(pack.private === true ? { private: true } : {}) };
}

export function exportFile(game: PackGameId, packs: readonly AnyPack[]): string {
  const packed = packs.map((p) => snapshotTransferPack(game, p));
  return JSON.stringify({ jerkBox: FORMAT, game, packs: packed }, null, 2);
}

/** "heads-down-movies.partybox.txt", or "…-my-packs.partybox.txt" for every pack of one phone. */
export const fileName = (game: PackGameId, packId?: string): string =>
  `${slugify(gameName(game))}-${packId ? slugify(packId) : 'my-packs'}.partybox.txt`;

/**
 * The file to hand over. Plain text, because Chrome on Android shares only some file types
 * (text and media, not JSON: share_service_impl.cc), and a pack file should go straight to a chat.
 */
export const packFile = (game: PackGameId, packs: readonly AnyPack[], packId?: string): File =>
  new File([exportFile(game, packs)], fileName(game, packId), { type: 'text/plain' });

/**
 * One pack's file ("Export" in a pack editor): the pack as stored at this moment, with its stored
 * marks (a built-in not edited here: as shipped), never an editor's copy, which may be stale (made
 * private in another tab since); null when it is no longer on this phone.
 */
export function exportPack(game: PackGameId, id: string): File | null {
  const now = STORES[game].saved().find((p) => p.id === id) ?? STORES[game].builtins().find((p) => p.id === id);
  return now ? packFile(game, [now], now.id) : null;
}

/** What the import button accepts: these files, and JSON ones saved by hand. */
export const PACK_FILE_ACCEPT = '.txt,.json,.csv,.tsv,.md,text/plain,application/json,text/csv,text/tab-separated-values,text/markdown';

// ---- Reading

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown): string => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '');

interface Kept<T> { items: T[]; skipped: number }

/** Each raw item through `read` (null drops it); `key` drops repeats. */
function keep<T>(raw: unknown[], read: (x: unknown, kept: T[]) => T | null, key?: (t: T) => string): Kept<T> {
  const items: T[] = [];
  const seen = new Set<string>();
  for (const x of raw.slice(0, MAX_ITEMS)) {
    const t = read(x, items);
    if (t === null || (key && seen.has(key(t)))) continue;
    if (key) seen.add(key(t));
    items.push(t);
  }
  return { items, skipped: raw.length - items.length };
}

/** A Heads Down. word: what the deck editor takes, within the generated words' limits. */
function word(x: unknown): string | null {
  const w = text(x);
  return w && w.length <= MAX_ITEM_CHARS && w.split(' ').length <= MAX_WORDS_PER_ITEM ? w : null;
}

const spectrum = (x: unknown): Spectrum | null =>
  isObj(x) && typeof x.left === 'string' && typeof x.right === 'string' ? parsePair(`${x.left} | ${x.right}`) : null;

function gibberish(x: unknown, kept: GibberishCard[]): GibberishCard | null {
  if (!isObj(x) || typeof x.phrase !== 'string' || typeof x.answer !== 'string') return null;
  return checkCard({ phrase: x.phrase, answer: x.answer, hint: typeof x.hint === 'string' ? x.hint : '' }, kept).card;
}

function quick(x: unknown, kept: string[]): string | null {
  const p = typeof x === 'string' ? cleanPrompt(x) : '';
  return p && !promptError(p, kept) ? p : null;
}

function snark(x: unknown): string | null {
  const q = text(x);
  return q && !promptProblem(q) ? q : null;
}

/** A Snark pack's stock answers, kept only for prompts the pack still has (1–80 characters each). */
function safety(x: unknown, prompts: string[]): Record<string, string> | null {
  if (!isObj(x)) return null;
  const have = new Set(prompts);
  const out = Object.entries(x).flatMap(([q, a]) => {
    const t = text(a);
    return have.has(text(q)) && t && t.length <= ANSWER_MAX ? [[text(q), t]] : [];
  });
  return out.length ? Object.fromEntries(out) : null;
}

/** A Snark pack's optional extras; absent fields stay absent, so packs without them read back unchanged. */
function snarkExtras(raw: Record<string, unknown>, prompts: string[]): Partial<SnarkPack> {
  const stock = safety(raw.safety, prompts);
  const finals = Array.isArray(raw.finals) ? readFinals(raw.finals.slice(0, MAX_ITEMS)).finals : [];
  return { ...(stock ? { safety: stock } : {}), ...(finals.length ? { finals } : {}) };
}

function taboo(x: unknown): TabooCard | null {
  if (!isObj(x) || typeof x.word !== 'string' || !Array.isArray(x.banned) || !x.banned.every((b) => typeof b === 'string')) return null;
  const card = tidyTaboo({ word: x.word, banned: x.banned as string[] });
  return cardProblems(card).length ? null : card;
}

/**
 * A Big Board's categories as the phone's board maker allows them: 1–8 categories of 1–10 clues,
 * every category the same length. Like a pasted board, a broken clue becomes an empty tile,
 * anything past 8 × 10 is cut off and shorter categories get empty tiles.
 */
function board(raw: unknown[]): Kept<QuizCategory> & { clues: number } {
  let skipped = 0;
  const cats: QuizCategory[] = [];
  for (const c of raw) {
    if (!isObj(c) || !Array.isArray(c.clues)) { skipped++; continue; }
    const clues = c.clues.map((k) => {
      if (isObj(k) && typeof k.clue === 'string' && typeof k.answer === 'string') return { clue: k.clue, answer: k.answer };
      skipped++;
      return { clue: '', answer: '' };
    });
    cats.push({ name: typeof c.name === 'string' ? c.name.slice(0, 40) : '', clues });
  }
  for (const c of cats.slice(MAX_CATEGORIES)) skipped += c.clues.length;
  const kept = cats.slice(0, MAX_CATEGORIES);
  for (const c of kept) skipped += Math.max(0, c.clues.length - MAX_LEVELS);
  const len = Math.min(MAX_LEVELS, Math.max(0, ...kept.map((c) => c.clues.length)));
  const items = kept.map((c) => ({ name: c.name, clues: Array.from({ length: len }, (_, r) => c.clues[r] ?? { clue: '', answer: '' }) }));
  const clues = items.reduce((n, c) => n + c.clues.filter((k) => k.clue.trim() || k.answer.trim()).length, 0);
  return { items, skipped, clues };
}

function items(game: PackGameId, raw: unknown[], field: Field): Kept<unknown> & { usable: number } {
  const done = <T>(k: Kept<T>) => ({ ...k, usable: k.items.length });
  const spec = LIST_SPECS[game]?.find((s) => s.field === field);
  if (spec) return done(keep(raw, (x) => checked(spec, x), spec.key));
  switch (game) {
    case 'forehead': return done(keep(raw, word, (w) => w.toLowerCase()));
    case 'dial': return done(keep(raw, spectrum, spectrumId));
    case 'gibberish': return done(keep(raw, gibberish));
    case 'quick': return done(keep(raw, quick));
    case 'snark': return done(keep(raw, snark, (q) => q.toLowerCase()));
    case 'taboo': return done(keep(raw, taboo, tabooId));
    case 'quiz': { const b = board(raw); return { items: b.items, skipped: b.skipped, usable: b.clues }; }
    default: return { items: [], skipped: raw.length, usable: 0 };
  }
}

type ReadPack = { pack: AnyPack; skipped: number } | { problem: string; skipped?: number };

function packBase(raw: Record<string, unknown>, name: string) {
  const cover = readCover(raw.cover);
  return { id: slugify(text(raw.id) || name), name, blurb: text(raw.blurb).slice(0, 80), ...(raw.private === true ? { private: true } : {}), ...(cover ? { cover } : {}) };
}

function readPack(game: PackGameId, raw: unknown): ReadPack {
  if (!isObj(raw)) return { problem: 'One pack in the file is damaged.' };
  const name = text(raw.name).slice(0, 40) || 'My pack';
  // A two-list pack may leave one list out (a Sketchy pack of ideas only); never every list.
  const fields = LISTS[game];
  if (!fields.some((f) => Array.isArray(raw[f]))) return { problem: `“${name}” has no ${unitOf(game)} in it.` };
  const lists = fields.map((f) => items(game, Array.isArray(raw[f]) ? raw[f] : [], f));
  const got = { usable: lists.reduce((n, l) => n + l.usable, 0), skipped: lists.reduce((n, l) => n + l.skipped, 0) };
  if (!got.usable && got.skipped) return { problem: `None of the ${unitOf(game)} in “${name}” could be used.`, skipped: got.skipped };
  // A private pack's file says so; older files and every other pack have no such field.
  const base = packBase(raw, name);
  const fieldsRead = Object.fromEntries(fields.map((f, i) => [f, lists[i].items]));
  if (game === 'quiz') {
    const b = { ...base, categories: lists[0].items as QuizCategory[] };
    const why = sizeProblem(b);
    return why ? { problem: `“${name}” cannot be played: ${why}.`, skipped: got.skipped } : { pack: tidyBoard(b), skipped: got.skipped };
  }
  // Any one character is an icon (older files have one of the 14 the picker used to offer).
  const extra = game === 'forehead' ? { emoji: oneIcon(text(raw.emoji)) || DEFAULT_ICON }
    : game === 'snark' ? snarkExtras(raw, lists[0].items as string[]) : {};
  return { pack: { ...base, ...extra, ...fieldsRead } as unknown as AnyPack, skipped: got.skipped };
}

export function sanitizeTransferPack(game: PackTransferGameId, raw: unknown):
  { ok: true; pack: TransferPack; dropped: number; warnings: string[] } | { ok: false; error: string; dropped: number } {
  if (!isObj(raw)) return { ok: false, error: 'One pack in the file is damaged.', dropped: 0 };
  let pack: TransferPack;
  let dropped: number;
  const warnings: string[] = [];
  if (game === 'salad') {
    const name = text(raw.name).slice(0, 40) || 'My pack';
    if (!Array.isArray(raw.secrets)) return { ok: false, error: `“${name}” has no secrets in it.`, dropped: 0 };
    const { secrets } = sanitizeSaladSecrets(raw.secrets.slice(0, MAX_ITEMS));
    dropped = raw.secrets.length - secrets.length;
    if (!secrets.length) return { ok: false, error: dropped ? `None of the secrets in “${name}” could be used.` : `“${name}” has no secrets in it.`, dropped };
    pack = { ...packBase(raw, name), secrets };
  } else {
    const result = readPack(game, raw);
    if ('problem' in result) return { ok: false, error: result.problem, dropped: result.skipped ?? 0 };
    pack = result.pack;
    dropped = result.skipped;
    const hasItems = game === 'quiz'
      ? (pack as QuizBoard).categories.some((c) => c.clues.some((k) => k.clue.trim() || k.answer.trim()))
      : LISTS[game].some((f) => Array.isArray((pack as unknown as Record<string, unknown>)[f]) && ((pack as unknown as Record<string, unknown[]>)[f].length > 0));
    if (!hasItems) return { ok: false, error: `“${pack.name}” has no ${unitOf(game)} in it.`, dropped };
    if (game === 'snark') {
      const { safety, finals } = pack as SnarkPack;
      if ('safety' in raw && (!isObj(raw.safety) || Object.keys(raw.safety).length > Object.keys(safety ?? {}).length))
        warnings.push('Discarded invalid or unmatched stock answers.');
      if ('finals' in raw && (!Array.isArray(raw.finals) || raw.finals.length > (finals?.length ?? 0)))
        warnings.push('Discarded invalid or excess finals.');
    }
  }
  if (dropped) warnings.push(`${dropped} ${unitOf(game, dropped)} skipped.`);
  return { ok: true, pack, dropped, warnings };
}

export interface ReadResult { packs: AnyPack[]; /** Items dropped across all packs. */ skipped: number; /** Packs left out, and why. */ problems: string[] }

/** A pack file's packs for `game`, or a plain-words reason it cannot be imported. */
export function readFile(content: string, game: PackGameId): ReadResult | { error: string } {
  if (content.length > MAX_FILE_BYTES || new TextEncoder().encode(content).length > MAX_FILE_BYTES)
    return { error: tooBigMessage(content.slice(0, HEAD_BYTES), game) };
  const data = parseFile(content);
  return data === null ? { error: NOT_A_PACK_FILE } : readData(data, game);
}

export { readFile as parsePackFile };

const TOO_BIG = 'That file is too big to be a pack file.';
const retiredMessage = (name: string): string => `${name} is no longer in ${APP.name}.`;

/** How much of a file's start `tooBigMessage` needs. */
export const HEAD_BYTES = 200;

/**
 * Why a file over the size limit is refused, from its first bytes: by name when it is a pack
 * file of a game no longer in the app (an Earworm clip pack ran to 40 MB), else as too big.
 */
export function tooBigMessage(head: string, game?: PackTransferGameId, fallback = TOO_BIG): string {
  const json = /^\s*\{\s*"jerkBox"\s*:\s*(\d+)\s*,\s*"game"\s*:\s*"([a-z]+)"/.exec(head);
  const csv = /^\s*partybox_version[,\t]game[,\t].*?\r?\n(\d+)[,\t]([a-z]+)[,\t]/i.exec(head);
  const markdown = /^\s*# Pack:.*?\r?\nGame: ([a-z]+)\s/.exec(head);
  const id = json?.[2] ?? csv?.[2] ?? markdown?.[1];
  return id ? packHeaderProblem(game ?? id, id, Number(json?.[1] ?? csv?.[1] ?? FORMAT)) ?? fallback : fallback;
}

export function packHeaderProblem(game: string, id: unknown, version: unknown): string | undefined {
  if (typeof version !== 'number' || typeof id !== 'string') return NOT_A_PACK_FILE;
  if (version > FORMAT) return `This pack file is from a newer ${APP.name}. Go back to the main menu, wait a moment for the update, then try again.`;
  if (version !== FORMAT) return NOT_A_PACK_FILE;
  if (Object.hasOwn(RETIRED_GAMES, id)) return retiredMessage(RETIRED_GAMES[id]);
  if (id === game) return;
  const other = GAMES.find(g => g.id === id);
  return other ? `This file is a ${other.name} pack; open ${other.name} to import it.` : NOT_A_PACK_FILE;
}

/** The file's JSON, or null when it is not JSON at all. */
function parseFile(content: string): unknown {
  try { return JSON.parse(content); } catch { return null; }
}

/** The packs for `game` in a parsed pack file, or a plain-words reason it cannot be imported. */
function readData(data: unknown, game: PackGameId): ReadResult | { error: string } {
  if (!isObj(data) || typeof data.jerkBox !== 'number' || typeof data.game !== 'string' || !Array.isArray(data.packs)) return { error: NOT_A_PACK_FILE };
  const error = packHeaderProblem(game, data.game, data.jerkBox);
  if (error) return { error };
  if (!data.packs.length) return { error: 'This file has no packs in it.' };
  const packs: AnyPack[] = [];
  const problems: string[] = [];
  let skipped = 0;
  for (const raw of data.packs.slice(0, MAX_PACKS)) {
    const r = readPack(game, raw);
    if ('problem' in r) problems.push(r.problem);
    else { packs.push(r.pack); skipped += r.skipped; }
  }
  if (data.packs.length > MAX_PACKS) problems.push(`Only the first ${MAX_PACKS} packs were read.`);
  if (!packs.length) return { error: problems.join(' ') };
  return { packs, skipped, problems };
}

// ---- Saving on this phone

interface PackStore { saved(): AnyPack[]; putAll(p: readonly AnyPack[], fresh?: (p: AnyPack) => Marks): boolean; markShared(id: string, blurb?: string): boolean; unshare(id: string): boolean; setPrivate(id: string, on: boolean): boolean; isBuiltin(id: string): boolean; names(): string[]; builtins(): readonly AnyPack[] }
const STORES = {
  salad: customSalad,
  forehead: customDecks, dial: customSpectra, gibberish: customGibberish, quiz: customQuiz,
  quick: customQuick, snark: customSnark, taboo: customTaboo, brawl: customBrawl, hand: customHand, sketch: customSketch, rather: customRather, trivia: customTrivia, likely: customLikely,
} as Record<PackGameId, PackStore> & { salad: typeof customSalad };

/** Every pack saved on this phone for a game: the player's own and their edits of built-ins. */
export const savedPacks = (game: PackGameId): AnyPack[] => STORES[game].saved();

/** The player's own pack as saved on this phone (never a built-in or its edit), or undefined. */
export const ownPack = (game: PackGameId, id: string): AnyPack | undefined =>
  STORES[game].isBuiltin(id) ? undefined : STORES[game].saved().find((p) => p.id === id);

/** The player's own packs on this phone (never a built-in's edit). */
export const ownPacks = (game: PackGameId): AnyPack[] => STORES[game].saved().filter((p) => !STORES[game].isBuiltin(p.id));

/** Marks the player's own saved pack as shared with the description it went with, changing nothing else; false when it is gone or private. */
export const markPackShared = (game: PackGameId, id: string, blurb?: string): boolean => STORES[game].markShared(id, blurb);

/** Takes the shared mark off the player's own saved pack (Private untouched); false when it is gone. */
export const unsharePack = (game: PackGameId, id: string): boolean => STORES[game].unshare(id);

/** Makes the player's own saved pack private (no longer marked shared) or not; false when it is gone. */
export const setPackPrivate = (game: PackGameId, id: string, on: boolean): boolean => STORES[game].setPrivate(id, on);

/** True for a built-in pack's id (an edit of one is saved under it). */
export const isBuiltinPack = (game: PackGameId, id: string): boolean => STORES[game].isBuiltin(id);

/** A game's built-in packs as shipped. */
export const builtinPacks = (game: PackGameId): readonly AnyPack[] => STORES[game].builtins();

/** `name`, or `name (2)`, … : the first that no built-in or saved pack of `game` is called (any case). */
export function freshPackName(game: PackGameId, name: string): string {
  const names = new Set(STORES[game].names().map((n) => n.toLowerCase()));
  return freshName(name, (x) => names.has(x));
}

/**
 * Names for new packs of the player's own that nothing uses: no built-in or saved pack, and no
 * other name given out here (nor `own`, saved yet or not). A split-off part (`part`) gets a random id: no pack
 * deleted or shared before, in any tab, ever had it, so sharing it never replaces another's entry.
 */
function namer(game: PackTransferGameId, own?: AnyPack) {
  const store = STORES[game];
  const ids = new Set([...store.saved(), ...(own ? [own] : [])].map((p) => p.id));
  const names = new Set([...store.names(), ...(own ? [own.name] : [])].map((n) => n.toLowerCase()));
  return (p: { id: string; name: string }, part = false): { id: string; name: string } => {
    const id = part ? `${p.id}-${randomId()}` : freshId(p.id, (x) => ids.has(x) || store.isBuiltin(x));
    const name = freshName(p.name, (x) => names.has(x));
    ids.add(id);
    names.add(name.toLowerCase());
    return { id, name };
  };
}

const fieldsOf = (game: PackGameId): readonly string[] => (LIST_SPECS[game] ?? []).map((s) => s.field);

/** How many packs saving `pack` makes (`putSplit`: more than one when a list is too long for one, the Community library's limit). */
export const partsOf = (game: PackGameId, pack: object): number => partCount(pack, fieldsOf(game), SHAPE.itemsMax);

/** True when a list pack has a list too long for one pack (the Community library's limit). */
export const tooLong = (game: PackGameId, pack: object): boolean => partsOf(game, pack) > 1;

/** What a save that found no room says. */
export const NO_ROOM = 'There is no room left on this device to save that. Nothing was changed.';

/**
 * Saves the player's own list pack under its own id, as several packs when it is too long for one:
 * all of them, or none (an empty list) when there is no room. A part split off is a new pack of the
 * player's own, never marked shared (only its own upload can do that): it keeps only Private, from
 * the pack as stored now (never the copy handed in), so a private pack's parts stay private.
 */
export function putSplit<P extends object>(game: PackGameId, pack: P): P[] {
  const own = pack as unknown as AnyPack;
  const fresh = namer(game, own);
  const parts = splitPack(own, fieldsOf(game), SHAPE.itemsMax, () => fresh(own, true));
  const was = ownPack(game, own.id);
  return STORES[game].putAll(parts, () => (was?.private === true ? { private: true } : {})) ? (parts as unknown as P[]) : [];
}

/**
 * Where a split put the rest of a pack, for the note after the save: "the rest are in “Mine (2)”",
 * and, when the pack itself is (or is being) shared, that the rest is not.
 */
export function restNote(names: readonly string[], shared: boolean): string {
  return `the rest are in ${names.map((n) => `“${n}”`).join(' and ')}${shared ? ', not shared to Community' : ''}`;
}

/**
 * What a make page says once a new pack was too long for one (`names`: every part, the first
 * first). `held`: the save would have published it had it fitted, so it says that none of it went
 * and how to share it ("Too many for one pack: “Mine” and “Mine (2)” are on this phone, not shared.
 * Share each from its editor."); else only where the rest went.
 */
export function splitNote(names: readonly string[], held: boolean): string {
  if (!held) return `Too many for one pack: ${restNote(names.slice(1), false)}.`;
  return `Too many for one pack: ${names.map((n) => `“${n}”`).join(' and ')} are on this phone, not shared. Share each from its editor.`;
}

/**
 * The packs as `savePacks` would save them now: each under an id no built-in or saved pack uses,
 * and a name none uses either, so two tiles never look alike; one too long is several.
 */
function asSaved(game: PackGameId, packs: readonly AnyPack[]): AnyPack[] {
  const fresh = namer(game);
  return packs.flatMap((p) => splitPack({ ...p, ...fresh(p) }, fieldsOf(game), SHAPE.itemsMax, () => fresh(p, true)));
}

/** The names `savePacks` would save the packs under now. */
export const savedNames = (game: PackGameId, packs: readonly AnyPack[]): string[] => asSaved(game, packs).map((p) => p.name);

/** The packs without the covers they came in with, and those covers by the packs' ids. */
function coversOff<P extends TransferPack>(packs: readonly P[]): { out: P[]; covers: Map<string, CoverSpec> } {
  const covers = new Map<string, CoverSpec>();
  const out = packs.map((p) => {
    const { cover, ...rest } = p;
    if (cover) covers.set(p.id, cover);
    return rest as P;
  });
  return { out, covers };
}
/** A cover that finds no room is left out: the pack is saved all the same. */
function putCovers(game: PackTransferGameId, covers: ReadonlyMap<string, CoverSpec>): void {
  for (const [id, cover] of covers) void setThumb(game, id, cover, () => {});
}

/**
 * Saves the packs as the player's own (`asSaved`): all of them, or none (an empty list) when there
 * is no room. A pack read private from a file (`readPack`) is saved private; none is marked shared.
 */
export function savePacks(game: PackGameId, packs: readonly AnyPack[]): AnyPack[] {
  const { out, covers } = coversOff(asSaved(game, packs));
  const saved = STORES[game].putAll(out, (p) => (p.private === true ? { private: true } : {}));
  if (saved) putCovers(game, covers);
  return saved ? out : [];
}

export function savedTransferPacks(game: PackTransferGameId): TransferPack[] {
  return STORES[game].saved();
}

export function currentTransferPack(game: PackTransferGameId, id: string): TransferPack | null {
  return savedTransferPacks(game).find((p) => p.id === id) ?? STORES[game].builtins().find((p) => p.id === id) ?? null;
}

export function commitTransferPacks(game: PackTransferGameId, packs: readonly TransferPack[]):
  { ok: true; ids: string[]; names: string[] } | { ok: false; error: string } {
  if (!packs.length) return { ok: true, ids: [], names: [] };
  let saved: TransferPack[];
  if (game === 'salad') {
    const fresh = namer(game);
    const { out: batch, covers } = coversOff((packs as readonly SaladPack[]).map((p) => ({ ...p, ...fresh(p) })));
    if (!STORES.salad.putAll(batch, (p) => p.private === true ? { private: true } : {})) return { ok: false, error: NO_ROOM };
    putCovers('salad', covers);
    saved = batch;
  } else {
    saved = savePacks(game, packs as readonly AnyPack[]);
    if (!saved.length) return { ok: false, error: NO_ROOM };
  }
  return { ok: true, ids: saved.map((p) => p.id), names: saved.map((p) => p.name) };
}

export type ImportResult = { saved: AnyPack[]; skipped: number; problems: string[] } | { error: string };

/** Reads a pack file and saves what it holds. */
export function importPacks(game: PackGameId, content: string): ImportResult {
  const r = readFile(content, game);
  if ('error' in r) return r;
  const saved = savePacks(game, r.packs);
  return saved.length ? { saved, skipped: r.skipped, problems: r.problems } : { error: NO_ROOM };
}

/** "Imported 2 packs: Trip, Office. 12 cards skipped." */
export function importMessage(game: PackGameId, r: Exclude<ImportResult, { error: string }>): string {
  const n = r.saved.length;
  const unit = unitOf(game);
  const parts = [`Imported ${n} ${n === 1 ? 'pack' : 'packs'}: ${r.saved.map((p) => p.name).join(', ')}.`];
  if (r.skipped) parts.push(`${r.skipped} ${r.skipped === 1 ? unit.slice(0, -1) : unit} skipped.`);
  return [...parts, ...r.problems].join(' ');
}
