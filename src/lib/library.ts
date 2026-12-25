// The Community library on the wizard server (worker/src/libraryRoutes.ts): packs Fizzwick made
// for friends, shared automatically from phones with a magic-words pass, and the phone's own packs
// a player shares with "Share to Community". Anyone can browse, preview and import; sharing by
// hand and starring need a pass. Everything fetched is rebuilt field by field
// (libraryShape.ts) before it is shown or kept; an imported pack then goes through the pack-file
// checks (packfile.ts), so it is saved exactly like a pack file.
import type { PackGameId } from '../app.config';
import { madeFromRequest, neutralDescription, slugify } from './packTypes';
import { ensureBuiltins } from './packs/builtins';
import { viaPass } from './wizardRoute';
import { libraryOn } from './libraryGames';
import { libraryNote } from './libraryBus';
import { cleanExtra, cleanItems, cleanPublish, itemCount, SHAPE, text } from './libraryShape';
import { builtinPacks, FORMAT, isBuiltinPack, itemsField, listFields, markPackShared, NO_ROOM, ownPack, ownPacks, packParts, readFile, savedNames, savePacks, setPackPrivate, unitOf, unsharePack, type AnyPack, type ImportResult } from './packfile';
import { doneSending, isSending, lastShared, noteShared, startSending, type SharedRecord } from './shareLog.svelte';
import { saveSettings, settings } from './settings.svelte';
import { getUsername } from './username';
import { cleanUsername } from './usernameShape';
import { coverKey, readCover, type CoverSpec } from './coverShape';
import { coverOf, ensureThumbs, thumbsRead } from './packThumbs.svelte';
import { itemHashes, readSketch } from './packSketch';
import { WIZARD_SERVER } from './wizardServer';
import { BLURB_MAX } from './wizardAsk';
import { aboutOf } from './addMore';
import { cardId as spectrumKey } from '../games/dial/state';
import { answerKey } from '../games/gibberish/parse';
import { promptKey } from '../games/quick/logic';
import { cardId as tabooKey } from '../games/taboo/cards';
import { finalsNote, readFinals } from '../games/snark/finals';
import { emptyTiles } from '../games/quiz/board';
import { titleKey } from '../games/brawl/rules';
import { promptKey as handPromptKey, sameKey as handKey } from '../games/hand/rules';
import { sameKey as sketchKey } from '../games/sketch/rules';
import { ratherKey } from '../games/rather/rules';
import { triviaKey } from '../games/trivia/rules';
import { likelyKey } from '../games/likely/rules';

export { LIBRARY_GAMES, libraryOn } from './libraryGames';
export { libraryNote, onLibraryNote } from './libraryBus';

/** True when this phone has a magic-words pass (what starring needs). */
export const hasPass = (): boolean => !!WIZARD_SERVER && settings.wizardPass.trim().length > 0;

/** True when the wizard on this phone works through a pass, so the packs it makes are shared. */
export const sharesPacks = (): boolean => viaPass();

/**
 * Whether every wizard run behind the items on screen went through a pass. Call it as each run
 * starts, with what it said before and how many items are already on screen (none: a fresh start).
 */
export const passedSoFar = (before: boolean, onScreen: number): boolean => (onScreen === 0 || before) && viaPass();

/** What a pack carries that decides whether it is shared: its marks, and its id (a built-in's is never shared). */
export interface ShareMarks { id: string; shared?: boolean; private?: boolean }

/**
 * The one rule for whether saving what Fizzwick wrote publishes it, in every game: only a new pack
 * does (the caller says so: a save that adds to, fixes or changes a saved pack never publishes; its
 * editor's "Share changes" does, with the whole pack on screen), the game has the library, every
 * run behind the items on screen went through a pass (`byPass`, `passedSoFar`), and the phone has
 * a pass now.
 */
export function sharesOnSave(game: string, byPass: boolean): boolean {
  return libraryOn(game) && byPass && hasPass();
}

/**
 * `pack` with its share mark after a wizard run, before it is saved. `byPass`: the run went
 * through a pass (`passedSoFar`). A pack the run `made` is marked when the run was through a
 * pass; one it added to keeps its mark only when it had one and the run was through a pass, so
 * a single run on the host's key or an invite link, or a start as a pasted, hand-made,
 * imported or built-in pack, keeps it unshared for good. A private pack is never marked. A pack
 * file never carries the mark.
 */
export function afterRun<P extends { shared?: boolean; private?: boolean }>(pack: P, byPass: boolean, made: boolean): P {
  const { shared, ...rest } = pack;
  return (byPass && pack.private !== true && (made || shared === true) ? { ...rest, shared: true } : rest) as P;
}

/**
 * What a share sends besides the pack's content: exactly the description the line on screen
 * rendered, and whether the pack stays out of Community. `shown`: the line that says all this
 * (ShareLine.svelte) was on screen when it was read (`ShareChoice.value`); nothing is published
 * without it. `print`: the content that line was shown for (`packPrint`), so what goes is what it
 * described; a pack changed since (another tab) is refused, and none is published without one.
 */
export interface ShareValue { readonly description: string; readonly private: boolean; readonly shown: boolean; readonly print: string | null }
/**
 * A wizard review's share: also whether every run behind the items went through a pass. Its
 * print is the content the review saved (`shareWizardPack`), not one the line was shown for.
 */
export interface WizardShare extends Omit<ShareValue, 'print'> { readonly byPass: boolean }

/** The description a pack is shared with until the player writes one: the game's name only. */
export { neutralDescription };

/** The most characters a shared description may have (the pack editors' limit). */
export const DESCRIPTION_MAX = BLURB_MAX;

/** `s` cut to at most `max` characters, never inside one (an emoji with its joiners and modifiers stays whole or goes). */
export function cutChars(s: string, max: number): string {
  let out = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)) {
    if (out.length + segment.length > max) break;
    out += segment;
  }
  return out;
}

/** A typed description as shared: spaces squeezed, at most `DESCRIPTION_MAX` characters (whole ones); an empty one is the neutral one. */
export function cleanDescription(game: PackGameId, typed: string): string {
  // Control characters are spaces; invisible format characters go, but the joiner inside emoji stays.
  const t = cutChars(typed.replace(/\p{Cc}/gu, ' ').replace(/\p{Cf}/gu, (c) => (c === '\u200D' ? c : '')).replace(/\s+/g, ' ').trim(), DESCRIPTION_MAX).trim();
  return t || neutralDescription(game);
}

/**
 * A pack's description when the player wrote it, else '': empty, a wizard pack's own
 * ("Conjured by Fizzwick: <request>"), the app's placeholders and the neutral descriptions are
 * not the player's, so a share never starts from them.
 */
export function ownDescription(blurb: string): string {
  const b = blurb.trim();
  return !b || madeFromRequest(b) || !aboutOf(b) ? '' : b;
}

/** What a make page says, once, while it shares. */
export const SHARED_NOTE = 'Packs Fizzwick makes are shared in the Community library unless you switch on Private before saving.';
export const SHARE_FAILED = "Couldn't share to the library";
/** What a private pack the library already has says: its copy there stays, never updated again. */
export const STOPS_UPDATES = 'Already shared: this stops updates';

export interface LibraryPack {
  id: string;
  game: PackGameId;
  name: string;
  blurb: string;
  count: number;
  stars: number;
  /** Milliseconds since 1970. */
  created: number;
  updated: number;
  /** Only when the list was asked for with a pass. */
  starred?: boolean;
  /** The sharing phone's username; packs shared before usernames have none. */
  username?: string;
  /** Its designed cover, when it was shared with one. */
  cover?: CoverSpec;
  /** Its fingerprint (packSketch.ts), in the catalog only. */
  sketch?: string;
}

export interface LibraryFull extends LibraryPack {
  /** Rebuilt with the game's own fields only. */
  items: unknown[];
  extra: Record<string, unknown>;
  /** The pack as importing saves it, read once: the preview shows this and Import saves this. */
  ready?: ReadLibrary;
  /** Things of the pack an import leaves out (not usable here, or in a built-in pack). */
  leftOut?: number;
}

/** The list's orders: `foryou` is worked out on the phone from the catalog (communityRank.ts), the others by the server. */
export type Sort = 'foryou' | 'stars' | 'new';
export type Failure = 'offline' | 'server' | 'missing' | 'pass' | 'limited' | 'big' | 'broken' | 'private' | 'unseen' | 'changed' | 'stopped' | 'madePrivate';
export type Got<T> = ({ ok: true } & T) | { ok: false; reason: Failure; message?: string };

async function limitMessage(res: Response, method = 'GET'): Promise<string | undefined> {
  const body = await res.json().catch(() => null);
  const message: unknown = body?.error?.message;
  if (typeof message === 'string' && message.length <= 160 && message.trim()
    && !/[<>\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(message)) return message.trim();

  // The Worker sends whole seconds. A daily reset can be less than a minute away.
  const retry = res.headers.get('Retry-After');
  if (!retry || !/^\d+$/.test(retry)) return undefined;
  return method !== 'GET' || Number(retry) > 60
    ? 'The library has reached its daily limit. Try again after it resets.'
    : 'The library is busy. Wait a minute, then try again.';
}

async function call(path: string, init: RequestInit = {}, withPass = false, server = WIZARD_SERVER): Promise<Got<{ body: Record<string, unknown> }>> {
  const headers = new Headers(init.headers);
  const pass = withPass && hasPass() ? settings.wizardPass.trim() : '';
  if (pass) headers.set('authorization', `Bearer ${pass}`);
  let res: Response;
  try {
    res = await fetch(`${server}${path}`, { ...init, headers, cache: 'no-store', referrerPolicy: 'no-referrer' });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (!res.ok) {
    // The server no longer takes this pass (expired, or the words changed): forget it, as the
    // wizard does, so the phone asks for the words again. A newer pass saved meanwhile stays.
    if (res.status === 401 && pass && settings.wizardPass.trim() === pass) {
      settings.wizardPass = '';
      saveSettings();
    }
    if (res.status === 429) {
      const message = await limitMessage(res, init.method);
      return message ? { ok: false, reason: 'limited', message } : { ok: false, reason: 'limited' };
    }
    const reason: Failure = res.status === 401 ? 'pass' : res.status === 404 ? 'missing' : res.status === 413 ? 'big' : res.status >= 500 ? 'server' : 'broken';
    return { ok: false, reason };
  }
  const body = await res.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body) ? { ok: true, body } : { ok: false, reason: 'broken' };
}

const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) ? x : 0);

/** A listed pack rebuilt from its known fields, or null. */
function summaryOf(game: PackGameId, x: unknown): LibraryPack | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  const id = typeof r.id === 'string' && /^[\w-]{1,32}$/.test(r.id) ? r.id : null;
  const name = text(r.name, 60);
  if (!id || !name || r.game !== game) return null;
  const username = cleanUsername(r.username);
  const cover = readCover(r.cover);
  return {
    id, game, name, blurb: text(r.blurb, 140, true) ?? '', count: num(r.count), stars: num(r.stars), created: num(r.created), updated: num(r.updated),
    ...(typeof r.starred === 'boolean' ? { starred: r.starred } : {}),
    ...(username ? { username } : {}),
    ...(cover ? { cover } : {}),
  };
}

/**
 * One page of a game's packs: most stars first, or newest; `q` searches names and descriptions.
 * `pass: false` asks without the pass even when there is one: the list then has no `starred`
 * marks, and an unsearched page comes from the server's shared edge cache instead of the database.
 */
export async function listPacks(game: PackGameId, o: { q?: string; sort?: Exclude<Sort, 'foryou'>; page?: number; signal?: AbortSignal; pass?: boolean } = {}): Promise<Got<{ packs: LibraryPack[]; more: boolean }>> {
  const params = new URLSearchParams({ game, sort: o.sort ?? 'stars', page: String(o.page ?? 1) });
  if (o.q?.trim()) params.set('q', o.q.trim());
  const r = await call(`/library/packs?${params}`, { signal: o.signal }, o.pass ?? true);
  if (!r.ok) return r;
  if (!Array.isArray(r.body.packs)) return { ok: false, reason: 'broken' };
  const packs = r.body.packs.slice(0, 100).map((p) => summaryOf(game, p)).filter((p): p is LibraryPack => p !== null);
  return { ok: true, packs, more: r.body.more === true };
}

/** Packs an older server's catalog stopped at, without saying whether there were more. */
const OLD_CATALOG = 150;

/**
 * Every pack of a game, without its items but with its sketch (up to the server's 400, most stars
 * first; `more` when there are others), asked for without the pass; the first page of the list
 * from a server without the catalog.
 */
export async function getCatalog(game: PackGameId, signal?: AbortSignal): Promise<Got<{ packs: LibraryPack[]; more: boolean }>> {
  const r = await call(`/library/catalog?game=${encodeURIComponent(game)}`, { signal });
  if (!r.ok || !Array.isArray(r.body.packs)) {
    return !r.ok && r.reason !== 'missing' && r.reason !== 'broken' ? r : listPacks(game, { sort: 'stars', signal, pass: false });
  }
  const raw = r.body.packs.slice(0, 1000);
  const packs = raw.flatMap((x) => {
    const pack = summaryOf(game, x);
    const sketch: unknown = (x as { sketch?: unknown } | null)?.sketch;
    return pack ? [{ ...pack, ...(typeof sketch === 'string' && readSketch(sketch).length ? { sketch } : {}) }] : [];
  });
  return { ok: true, packs, more: typeof r.body.more === 'boolean' ? r.body.more : raw.length >= OLD_CATALOG };
}

/** The numbers of everything in this phone's packs of a game, built-in ones too: what "For you" compares listed packs with, here only. */
export async function knownItems(game: PackGameId): Promise<Set<number>> {
  try { await ensureBuiltins(game); } catch { /* offline: its own packs only */ }
  const known = new Set<number>();
  for (const p of [...builtinPacks(game), ...ownPacks(game)]) {
    const { items, extra } = packParts(game, p);
    for (const n of itemHashes(game, items, extra)) known.add(n);
  }
  return known;
}

/** One pack whole, rebuilt with its game's own fields (anything else in the answer is never read). */
export async function getPack(game: PackGameId, id: string, signal?: AbortSignal): Promise<Got<{ pack: LibraryFull }>> {
  const r = await call(`/library/packs/${encodeURIComponent(id)}`, { signal }, true);
  if (!r.ok) return r;
  try { await ensureBuiltins(game); } catch { return { ok: false, reason: 'offline' }; }
  if (signal?.aborted) return { ok: false, reason: 'stopped' };
  const raw = r.body.pack as Record<string, unknown> | undefined;
  const summary = summaryOf(game, raw);
  const items = cleanItems(game, raw?.items);
  if (!summary || 'problem' in items) return { ok: false, reason: 'broken' };
  return { ok: true, pack: asImported(game, { ...summary, items: items.items, extra: cleanExtra(game, raw?.extra, items.items) }, raw ?? {}) };
}

export async function starPack(id: string, on: boolean): Promise<Got<{ stars: number; starred: boolean }>> {
  const r = await call(`/library/packs/${encodeURIComponent(id)}/star`, { method: on ? 'POST' : 'DELETE' }, true);
  return r.ok ? { ok: true, stars: num(r.body.stars), starred: r.body.starred === true } : r;
}

/** What of a pack goes to the library, or into a pack file: its name, description, items and the fields beside them. */
function contentOf(game: PackGameId, pack: AnyPack) {
  return { name: pack.name.slice(0, 60), blurb: pack.blurb.slice(0, 140), ...packParts(game, pack) };
}

/**
 * Publishes the whole pack with this phone's username and exactly the description of `share` (what
 * the line on screen rendered): the version saved on this phone, and only when it is the content
 * that line was shown for (`share.print`; another tab may have changed it since: 'changed'); a
 * pack that is not saved here (its save failed, or it was deleted) is never sent. A private pack,
 * a share set to private, or a share whose line was not on screen (`share.shown`) never leaves
 * the phone: every share, automatic or by hand, comes through here, and this refuses it before
 * anything is sent. The same pass, game and id update the entry made before; a pack whose id
 * changed since keeps the id the library knows. While it is on its way the pack counts as sending,
 * and the upload is aborted when the pack is made private (customStore.ts `setPrivate`) or `signal`
 * aborts (the screen that started it went): 'stopped'. The server may have taken a stopped
 * upload already, so the phone then keeps a record that the library may have it (the line says
 * "Already shared" once it is private) without ever marking it shared. Once the server takes it,
 * the saved pack is marked shared with that description as its own (`markPackShared`: the only
 * way a pack is marked shared, so never by a save alone), and what was sent is noted
 * (`packPrint`), so the pack's editor can tell when it has changed since. A pack made private
 * while the upload was on its way in a tab that could not abort it (another tab's) is read from
 * storage again here: noted as taken, never marked shared, and the result is 'madePrivate'.
 */
export async function publishPack(game: PackGameId, pack: AnyPack, share: ShareValue, signal?: AbortSignal): Promise<Got<{ id: string }>> {
  const saved = ownPack(game, pack.id);
  if (share.private || pack.private === true || saved?.private === true) return { ok: false, reason: 'private' };
  if (!share.shown) return { ok: false, reason: 'unseen' };
  if (unsendable(game, saved ?? pack)) return { ok: false, reason: 'broken' };
  if (!saved) return { ok: false, reason: 'missing' };
  if (share.print === null || share.print !== packPrint(game, saved)) return { ok: false, reason: 'changed' };
  if (signal?.aborted) return { ok: false, reason: 'stopped' };
  const sent = { ...saved, blurb: cleanDescription(game, share.description) };
  const localId = lastShared(game, sent.id)?.localId ?? sent.id;
  const ctrl = startSending(game, sent.id);
  const follow = () => ctrl.abort();
  signal?.addEventListener('abort', follow, { once: true });
  let r: Awaited<ReturnType<typeof call>>;
  let cover: CoverSpec | undefined;
  try {
    // A designed cover goes with the pack (the line on screen says so); a photo never does.
    if (!thumbsRead() && globalThis.indexedDB) await ensureThumbs();
    if (ctrl.signal.aborted) return { ok: false, reason: 'stopped' };
    cover = coverOf(game, sent.id);
    const body = { game, ...contentOf(game, sent), localId, username: getUsername(), ...(cover ? { cover } : {}) };
    r = await call('/library/packs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: ctrl.signal }, true);
  } finally {
    signal?.removeEventListener('abort', follow);
    doneSending(game, sent.id, ctrl);
  }
  if (!r.ok && ctrl.signal.aborted) {
    // It may have reached the server: the library may have this version. Kept as a record that
    // matches no version (so the pack never reads as shared as it is), the id the library knows kept.
    const was = lastShared(game, sent.id)?.communityId;
    if (ownPack(game, sent.id)) noteShared(game, sent.id, { print: '', localId, ...(was ? { communityId: was } : {}) });
    return { ok: false, reason: 'stopped' };
  }
  if (!r.ok) return r;
  // Read from storage again: made private meanwhile (another tab), it is never marked shared.
  const marked = markPackShared(game, sent.id, sent.blurb);
  const communityId = typeof r.body.id === 'string' ? r.body.id : lastShared(game, sent.id)?.communityId;
  // Deleted meanwhile: nothing is kept of it, so a new pack under its id was never shared.
  if (ownPack(game, sent.id)) noteShared(game, sent.id, { print: packPrint(game, sent), localId, ...(communityId ? { communityId } : {}), ...(cover ? { cover: coverKey(cover) } : {}) });
  // The library took it, but the pack is private now: the screen says "Already shared: this stops updates".
  if (!marked && ownPack(game, sent.id)?.private === true) return { ok: false, reason: 'madePrivate' };
  return { ok: true, id: String(r.body.id) };
}

/** A short fingerprint of what of `pack` the library gets: equal prints, same shared version. */
export function packPrint(game: PackGameId, pack: AnyPack): string {
  const s = JSON.stringify(contentOf(game, pack));
  let h = 0x811c9dc5; // FNV-1a, 32 bits
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${s.length.toString(36)}.${(h >>> 0).toString(36)}`;
}

// ---- Sharing a pack by hand ("Share to Community" in a pack editor)

/**
 * True for a pack a player may share by hand: their own pack, saved on this phone, in a game
 * with the library. Never a built-in pack or an edit of one, and never one imported from the
 * Community library (it is there already). Pasted, hand-made, wizard-made and file-imported
 * packs all qualify.
 */
export const canShare = (game: string, pack: AnyPack): boolean =>
  libraryOn(game) && !!pack.id && !isBuiltinPack(game, pack.id) && pack.fromLibrary !== true;

/** The pack as saved on this phone with its marks and description, for an editor's copy after a share or a switch to private. */
export function withMarksOf<P extends { blurb: string; shared?: boolean; private?: boolean }>(pack: P, saved: AnyPack): P {
  const { shared: _s, private: _p, ...rest } = pack;
  return { ...rest, blurb: saved.blurb, ...(saved.shared === true ? { shared: true } : {}), ...(saved.private === true ? { private: true } : {}) } as P;
}

/** An editor's copy with the marks and description its pack has saved on this phone now (unchanged when it is not saved here). */
export function marksNow<P extends { id: string; blurb: string; shared?: boolean; private?: boolean }>(game: PackGameId, pack: P): P {
  const saved = ownPack(game, pack.id);
  return saved ? withMarksOf(pack, saved) : pack;
}

export type ShareStatus = 'off' | 'sending' | 'new' | 'unsent' | 'current' | 'changed';

/**
 * Where a saved pack stands with the library, from what this phone knows: `off` (it cannot be
 * shared), `sending` (on its way now), `new` (never marked for sharing: the first share asks
 * first), `unsent` (marked, by the wizard or an earlier share, but this phone has no record of the
 * library taking it: an automatic share failed, or it was shared before records were kept),
 * `current` (the version the library took) or `changed` (taken, then changed). A private pack is
 * `off`: it is never shared, by hand or otherwise, until the player switches Private off.
 * `last` is the record of what the library last took (`lastShared`).
 */
export function shareStatus(game: string, pack: AnyPack, last: SharedRecord | undefined, sending = false): ShareStatus {
  if (!canShare(game, pack) || pack.private === true) return 'off';
  if (sending) return 'sending';
  if (pack.shared !== true) return 'new';
  if (!last) return 'unsent';
  // A cover designed, changed or taken off since is a change too, once this phone's pictures are read.
  const cover = coverKey(coverOf(game, pack.id));
  if (thumbsRead() && cover !== (last.cover ?? '')) return 'changed';
  return last.print === packPrint(game as PackGameId, pack) ? 'current' : 'changed';
}

/** `shareStatus` of the pack as saved on this phone (`off` when it is not one of its own saved packs). */
export function shareStatusNow(game: PackGameId, id: string): ShareStatus {
  const saved = ownPack(game, id);
  return saved ? shareStatus(game, saved, lastShared(game, id), isSending(game, id)) : 'off';
}

/**
 * Shares the player's own saved pack by hand (`canShare`), as saved, with the description on
 * screen, and once the library takes it marks the saved pack shared with that description, changing
 * nothing else: a pack deleted meanwhile stays deleted.
 */
export async function shareByHand(game: PackGameId, id: string, share: ShareValue, signal?: AbortSignal): Promise<Got<{ id: string }>> {
  const saved = ownPack(game, id);
  if (!saved || !canShare(game, saved)) return { ok: false, reason: 'missing' };
  return publishPack(game, saved, share, signal);
}

/**
 * Why the pack cannot go to the library as it is, in plain words, or null: the library's own
 * rules (libraryShape.ts, the ones the server stores by), a Big Board's empty tiles, and Snark Tank
 * finals an import would leave out.
 */
export function shareProblem(game: PackGameId, pack: AnyPack): string | null {
  if (!pack.name.trim()) return 'Give the pack a name first.';
  const gaps = game === 'quiz' ? emptyTiles(pack as Parameters<typeof emptyTiles>[0]).length : 0;
  if (gaps) return `Fill the ${gaps === 1 ? 'empty tile' : `${gaps} empty tiles`} first.`;
  const { items, extra } = packParts(game, pack);
  const unit = unitOf(game);
  // A two-list pack's main list carries it in the library (Bad Hand: prompts; Sketchy: words).
  const [main, ...rest] = listFields(game);
  const one = rest.length ? main.slice(0, -1) : unitOf(game, 1);
  if (!items.length || (game === 'quiz' && !itemCount(game, items))) return `Add at least one ${one} first.`;
  const lists = [items, ...rest.map((f) => (Array.isArray(extra[f]) ? (extra[f] as unknown[]) : []))];
  const big = game === 'quiz' ? -1 : lists.findIndex((l) => l.length > SHAPE.itemsMax);
  if (big >= 0) return `Too big for the Community library: ${SHAPE.itemsMax} ${rest.length ? listFields(game)[big] : unit} at most.`;
  if (Array.isArray(extra.finals) && extra.finals.length > SHAPE.snarkFinals) return `Too big for the Community library: ${SHAPE.snarkFinals} finals at most.`;
  const unusable = Array.isArray(extra.finals) ? finalsNote(readFinals(extra.finals).dropped) : '';
  if (unusable) return unusable;
  const kept = cleanExtra(game, extra, items);
  if (rest.some((f, i) => ((kept[f] as unknown[] | undefined)?.length ?? 0) !== lists[i + 1].length)) return `Some ${unit} are too long for the Community library.`;
  if ('problem' in cleanItems(game, items)) return `Some ${unit} are too long for the Community library.`;
  const sent = cleanPublish(game, items, extra);
  if ('problem' in sent) return game === 'snark' ? 'Some stock answers or finals cannot be used in the Community library.' : `Some ${unit} are repeated or cannot be used in the game.`;
  if (new TextEncoder().encode(JSON.stringify({ items, extra })).length > SHAPE.bytesMax) {
    return `Too big for the Community library: ${SHAPE.bytesMax / 1024} KB at most.`;
  }
  return null;
}

/**
 * Why `publishPack` never sends the pack, or null: the library would not take it whole, so it would
 * look shared with items missing. (A Big Board is never cut, and one with tiles still to fill is
 * shared by the wizard as it is.)
 */
const unsendable = (game: PackGameId, pack: AnyPack): string | null => (game === 'quiz' ? null : shareProblem(game, pack));

/** What a failed share by hand says: what is wrong with the saved pack when that is why, else `failureWords`. */
export function shareFailure(game: PackGameId, id: string, reason: Failure): string {
  const saved = reason === 'broken' ? ownPack(game, id) : undefined;
  return (saved && unsendable(game, saved)) || failureWords(reason, 'share');
}

// ---- Sharing what the wizard made

/**
 * Shares a new pack the wizard made (`made`), whole, with the description on the review screen,
 * when `sharesOnSave` says so; a pack added to (`made` false) is never sent from here: its editor's
 * "Share changes" sends it, with the whole pack on screen. Every run behind it went through a
 * magic-words pass (`share.byPass`), and the review's line was on screen (`share.shown`). Anything
 * made with the host's own key or an invite link, now or in an earlier run, keeps it unshared even
 * once the phone has a pass; a private pack is never sent. `pack` is the content the review saved:
 * what goes must still be that (`publishPack`'s print check). Call it after saving and don't wait
 * for it: it never throws; a failure only shows a small note (with what to fix, when that is why),
 * and the pack's editor then offers to share it. Only an upload that landed marks the pack shared
 * (`publishPack`). Taken by the library just as another tab made it private, the note says so.
 */
export async function shareWizardPack(game: PackGameId, pack: AnyPack, share: WizardShare, made = false): Promise<boolean> {
  // The marks as saved on this phone decide, never the copy handed in (it may be a stale one).
  const now = ownPack(game, pack.id) ?? pack;
  if (!made || share.private || !share.shown || now.private === true || !sharesOnSave(game, share.byPass)) return false;
  let r: Got<{ id: string }>;
  try {
    r = await publishPack(game, now, { ...share, print: packPrint(game, pack) });
  } catch {
    r = { ok: false, reason: 'server' };
  }
  // Stopped because the pack was made private: nothing failed. Taken before another tab made it
  // private (that tab could not stop this upload): the copy in Community stays, and the note says so.
  if (!r.ok && r.reason === 'madePrivate') libraryNote(`“${now.name}” is private now. ${STOPS_UPDATES}.`);
  else if (!r.ok && r.reason !== 'stopped') {
    const why = r.message ?? unsendable(game, ownPack(game, pack.id) ?? pack);
    libraryNote(why ? `${SHARE_FAILED}. ${why}` : SHARE_FAILED);
  }
  return r.ok;
}

/**
 * Writes a pack's Community marks once a wizard review has saved it, with the marks' own functions
 * and against what is stored at that moment (a save of the content never changes them: customStore.ts
 * `putAll`). Private switched on in the review makes it private, whatever else holds; otherwise a
 * run not through a pass takes the shared mark off for good. Nothing here marks a pack shared: only
 * an upload that landed does (`publishPack`), so a save that sent nothing (no line on screen, a
 * pass forgotten meanwhile) leaves a new pack unmarked. A pack added to through a pass keeps the
 * marks it has stored.
 */
export function markWizardSave(game: PackGameId, id: string, share: WizardShare): void {
  if (share.private) setPackPrivate(game, id, true);
  else if (!share.byPass) unsharePack(game, id);
}

// ---- Importing

type Key = (x: never) => string;
/** Games whose items must be new across packs, and how one is told apart, by list. */
const UNIQUE: Partial<Record<PackGameId, Record<string, Key>>> = {
  dial: { cards: spectrumKey }, gibberish: { cards: answerKey }, quick: { prompts: promptKey }, taboo: { cards: tabooKey },
  snark: { prompts: (q: string) => q.trim().toLowerCase() },
  brawl: { titles: titleKey }, hand: { prompts: handPromptKey, answers: handKey }, sketch: { words: sketchKey, ideas: sketchKey },
  rather: { prompts: ratherKey }, trivia: { questions: triviaKey }, likely: { prompts: likelyKey },
};

/** `pack` without the items a built-in pack already has (for games whose items are unique across packs). */
export function withoutBuiltins(game: PackGameId, pack: AnyPack): { pack: AnyPack; dropped: number } {
  const keys = UNIQUE[game];
  if (!keys) return { pack, dropped: 0 };
  const listOf = (p: AnyPack, f: string): unknown[] => (p as unknown as Record<string, unknown[]>)[f] ?? [];
  const next = { ...pack } as AnyPack & { safety?: Record<string, string> };
  let dropped = 0;
  for (const [field, k] of Object.entries(keys)) {
    const key = k as (x: unknown) => string;
    const taken = new Set(builtinPacks(game).flatMap((p) => listOf(p, field).map(key)));
    const items = listOf(pack, field);
    const kept = items.filter((x) => !taken.has(key(x)));
    (next as unknown as Record<string, unknown[]>)[field] = kept;
    dropped += items.length - kept.length;
  }
  // A Snark Tank stock answer goes with its prompt.
  if (next.safety) {
    const kept = listOf(next, 'prompts') as string[];
    const stock = Object.entries(next.safety).filter(([q]) => kept.includes(q));
    if (stock.length) next.safety = Object.fromEntries(stock);
    else delete next.safety;
  }
  return { pack: next, dropped };
}

type ReadLibrary = { pack: AnyPack; dropped: number; skipped: number; problems: string[] } | { error: string };

/** A library pack as an import keeps it: read like a pack file, then without what a built-in pack already has. */
function readLibraryPack(game: PackGameId, pack: LibraryFull): ReadLibrary {
  // The extras were rebuilt with the game's own fields only (cleanExtra): emoji, stock answers and finals, a second list.
  const file = { jerkBox: FORMAT, game, packs: [{ id: slugify(pack.name) || 'community-pack', name: pack.name, blurb: pack.blurb, ...pack.extra, [itemsField(game)]: pack.items }] };
  const read = readFile(JSON.stringify(file), game);
  if ('error' in read) return read;
  const { pack: tidied, dropped } = withoutBuiltins(game, read.packs[0]);
  if (!listFields(game).some((f) => ((tidied as unknown as Record<string, unknown[]>)[f] ?? []).length)) {
    return { error: dropped ? 'Everything in this pack is already in the built-in packs.' : 'This pack has nothing in it.' };
  }
  return { pack: tidied, dropped, skipped: read.skipped, problems: read.problems };
}

/** Everything in a pack: its items, its second list, a Snark Tank pack's stock answers and finals. */
function thingsIn(items: unknown, extra: unknown): number {
  const e = (extra && typeof extra === 'object' ? extra : {}) as Record<string, unknown>;
  const n = (x: unknown) => (Array.isArray(x) ? x.length : 0);
  return n(items) + n(e.answers) + n(e.ideas) + n(e.finals) + Object.keys((e.safety ?? {}) as object).length;
}

/** A fetched pack as importing it saves it, with how much of `raw` (as the server sent it) that leaves out. */
function asImported(game: PackGameId, pack: LibraryFull, raw: Record<string, unknown>): LibraryFull {
  const ready = readLibraryPack(game, pack);
  if ('error' in ready) return { ...pack, items: [], extra: {}, count: 0, ready };
  const { items, extra } = packParts(game, ready.pack);
  const leftOut = game === 'quiz' ? ready.skipped : Math.max(0, thingsIn(raw.items, raw.extra) - thingsIn(items, extra));
  return { ...pack, name: ready.pack.name, blurb: ready.pack.blurb, items, extra, count: itemCount(game, items, extra), ready, ...(leftOut ? { leftOut } : {}) };
}

/** The names a library pack would be saved under now (several for one split into parts, none for one that can't be imported). */
export function namesIfImported(game: PackGameId, pack: LibraryFull): string[] {
  const read = pack.ready ?? readLibraryPack(game, pack);
  return 'error' in read ? [] : savedNames(game, [read.pack]);
}

/** "Saves as “Movies (2)”." when the saved names are not just the pack's own, else ''. */
export function namesNote(name: string, names: readonly string[]): string {
  if (!names.length || (names.length === 1 && names[0] === name)) return '';
  const list = names.map((n) => `“${n}”`).join(', ');
  return names.length > 1 ? `Saves as ${names.length} packs: ${list}.` : `Saves as ${list}.`;
}

/**
 * Saves a library pack on this phone as the player's own: exactly what its preview showed (`ready`;
 * each item checked and tidied by its game's own rules, without what a built-in pack already has),
 * marked `fromLibrary`, so it is never shared again from this phone, and with its Community id.
 */
export function importLibraryPack(game: PackGameId, pack: LibraryFull): ImportResult {
  const read = pack.ready ?? readLibraryPack(game, pack);
  if ('error' in read) return read;
  const problems = read.dropped ? [...read.problems, `${read.dropped} already in the built-in packs left out.`] : read.problems;
  const saved = savePacks(game, [{ ...read.pack, ...(pack.cover ? { cover: pack.cover } : {}), fromLibrary: true, communityId: pack.id }]);
  if (!saved.length) return { error: NO_ROOM };
  return { saved, skipped: read.skipped, problems };
}

/** The Community packs this phone has: an own pack was imported from it, or shared as it. */
export const ownedIds = (game: PackGameId): Set<string> =>
  new Set(ownPacks(game).flatMap((p) => [p.communityId, lastShared(game, p.id)?.communityId].filter((id) => id !== undefined)));

/** What a failed library call means, in plain words; `doing` says what the player was doing. */
export function failureWords(reason: Failure, doing: 'star' | 'share' = 'star'): string {
  if (reason === 'offline') return "Couldn't reach the Community library. Check the internet and try again.";
  if (reason === 'missing') return doing === 'share' ? 'This pack is no longer on this phone.' : 'That pack is no longer in the library.';
  if (reason === 'pass') return `Fizzwick's pass ran out. Say the magic words again to ${doing} packs.`;
  // A share is refused with 429 only at the daily caps (one pass's, or everyone's together).
  if (reason === 'limited') return doing === 'share' ? "That's all the sharing the library takes for today. Try again tomorrow." : 'The library is busy. Try again later.';
  if (reason === 'big') return `This pack is too big for the Community library: ${SHAPE.bytesMax / 1024} KB at most.`;
  if (reason === 'broken' && doing === 'share') return "The Community library couldn't take this pack as it is.";
  if (reason === 'private') return 'This pack is private: it is not shared to Community.';
  if (reason === 'unseen') return 'Nothing was shared: check the line above, then try again.';
  if (reason === 'changed') return 'This pack changed somewhere else. Look again, then share.';
  if (reason === 'stopped') return 'Sharing stopped. It may already be in Community.';
  if (reason === 'madePrivate') return `${STOPS_UPDATES}.`;
  return 'The Community library is having trouble. Try again in a little while.';
}
