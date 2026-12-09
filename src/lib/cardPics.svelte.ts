// Local per-card pictures for Heads Down. words, stored in their own IndexedDB database and never
// uploaded to Community. Keyed by `forehead:<deckId>:<word, trimmed and lowercased>`.
//
// Lazy by design: on start only the *keys* are read (`getAllKeys`), so `hasCardPic` and
// `deckHasPics` answer at once without loading image bytes. The pictures themselves load per deck
// (`loadDeckPics`) or per card (`getCardPic`, or `cardPicFor` on first read) into a bounded
// in-memory map that holds only the few decks in use.
import { fetchImageBlob, THUMB_MAX_INPUT_BYTES } from './thumbResize';

/** Stored card picture size: 4:3 landscape, like the phone held sideways. */
export const CARD_PIC_W = 640;
export const CARD_PIC_H = 480;
/** Maximum length of a stored card picture data URL (~165 KB decoded). */
export const CARD_PIC_MAX_CHARS = 220_000;
/** How many decks keep their pictures in memory at once (the oldest is dropped first). */
export const CARD_PIC_MAX_DECKS = 4;
/** How many single cards loaded outside a whole deck stay in memory at once. */
export const CARD_PIC_MAX_LOOSE = 24;

const DATA_URL_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;
const DB_NAME = 'partybox-card-pics';
const STORE = 'pics';
const DB_VERSION = 1;
const PREFIX = 'forehead:';

const normWord = (word: string): string => word.trim().toLowerCase();

/** The storage key of one card's picture. */
export const cardPicKey = (deckId: string, word: string): string => `${PREFIX}${deckId}:${normWord(word)}`;

/** True when `value` is a safe, bounded raster image data URL suitable for a card picture. */
export function isCardPicDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= CARD_PIC_MAX_CHARS && DATA_URL_RE.test(value);
}

/** Splits a key back into deck id and word key; deck ids are slugs and never hold a colon. */
function splitKey(key: unknown): { deckId: string; word: string } | null {
  if (typeof key !== 'string' || !key.startsWith(PREFIX)) return null;
  const rest = key.slice(PREFIX.length);
  const at = rest.indexOf(':');
  if (at <= 0 || at === rest.length - 1) return null;
  return { deckId: rest.slice(0, at), word: rest.slice(at + 1) };
}

// ---------------------------------------------------------------------------------------------
// Storage backend: IndexedDB when the browser has it, otherwise memory (lost on reload).

export interface CardPicBackend {
  keys(): Promise<string[]>;
  /** Every [key, value] whose key starts with `prefix`. */
  range(prefix: string): Promise<[string, unknown][]>;
  get(key: string): Promise<unknown>;
  put(key: string, value: string): Promise<boolean>;
  del(keys: readonly string[]): Promise<void>;
}

/** A backend in memory; used without IndexedDB and in tests. `reads` counts value reads. */
export function memoryCardPicBackend(): CardPicBackend & { data: Map<string, string>; reads: number } {
  const data = new Map<string, string>();
  const b = {
    data,
    reads: 0,
    keys: async () => [...data.keys()],
    range: async (prefix: string) => {
      const out = [...data.entries()].filter(([k]) => k.startsWith(prefix));
      b.reads += out.length;
      return out as [string, unknown][];
    },
    get: async (key: string) => {
      b.reads++;
      return data.get(key);
    },
    put: async (key: string, value: string) => (data.set(key, value), true),
    del: async (keys: readonly string[]) => { for (const k of keys) data.delete(k); },
  };
  return b;
}

function idbBackend(idb: IDBFactory): CardPicBackend {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const open = (): Promise<IDBDatabase | null> =>
    (dbPromise ??= new Promise((resolve) => {
      try {
        const req = idb.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));

  /** Reads one request's result in a readonly transaction; `fallback` on any failure. */
  async function read<T>(fallback: T, make: (s: IDBObjectStore) => IDBRequest, pick: (r: unknown) => T): Promise<T> {
    const db = await open();
    if (!db) return fallback;
    return new Promise<T>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const req = make(tx.objectStore(STORE));
        let value = fallback;
        req.onsuccess = () => { value = pick(req.result); };
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => resolve(fallback);
        tx.onabort = () => resolve(fallback);
      } catch {
        resolve(fallback);
      }
    });
  }

  /** Runs writes in one transaction; true once it committed. */
  async function write(fn: (s: IDBObjectStore) => void): Promise<boolean> {
    const db = await open();
    if (!db) return false;
    return new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }

  return {
    keys: () => read<string[]>([], (s) => s.getAllKeys(), (r) => (r as IDBValidKey[]).filter((k): k is string => typeof k === 'string')),
    range: async (prefix) => {
      const db = await open();
      if (!db) return [];
      return new Promise((resolve) => {
        const out: [string, unknown][] = [];
        try {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
          req.onsuccess = () => {
            const cur = req.result;
            if (!cur) return;
            if (typeof cur.key === 'string') out.push([cur.key, cur.value]);
            cur.continue();
          };
          tx.oncomplete = () => resolve(out);
          tx.onerror = () => resolve(out);
          tx.onabort = () => resolve(out);
        } catch {
          resolve(out);
        }
      });
    },
    get: (key) => read<unknown>(undefined, (s) => s.get(key), (r) => r),
    put: (key, value) => write((s) => { s.put(value, key); }),
    del: async (keys) => {
      if (keys.length) await write((s) => { for (const k of keys) s.delete(k); });
    },
  };
}

let backend: CardPicBackend | null = null;
const store = (): CardPicBackend => {
  if (backend) return backend;
  const idb = globalThis.indexedDB;
  return (backend = idb ? idbBackend(idb) : memoryCardPicBackend());
};

// ---------------------------------------------------------------------------------------------
// Reactive state: the key index (cheap, all decks) and the picture cache (bounded).

/** Word keys with a picture, per deck id. Replaced, never mutated, so reads stay reactive. */
let deckKeys = $state<Record<string, ReadonlySet<string>>>({});
/** Loaded picture data URLs by full key: only decks in `loadedDecks` and the latest loose cards. */
let pics = $state<Record<string, string>>({});
let indexPromise: Promise<void> | null = null;
/** Decks whose pictures are all in `pics`, the most recently used last. */
const loadedDecks: string[] = [];
const deckLoads = new Map<string, Promise<void>>();
/** Single cards loaded outside a whole deck, the most recent last. */
const loose: string[] = [];
const cardLoads = new Map<string, Promise<string | undefined>>();
/** Bumped when memory is reset, so a load that started earlier cannot fill the fresh cache. */
let generation = 0;

/** Test hook: swaps the storage backend and forgets everything held in memory. */
export function _setCardPicBackend(b: CardPicBackend | null): void {
  backend = b;
  _forgetCardPicMemory();
  deckKeys = {};
  indexPromise = null;
}

/** Test hook: drops loaded pictures (as a reload would) but keeps the key index. */
export function _forgetCardPicMemory(): void {
  pics = {};
  loadedDecks.length = 0;
  loose.length = 0;
  deckLoads.clear();
  cardLoads.clear();
  generation++;
}

/** Test hook: how many pictures are held in memory right now. */
export const _cardPicsInMemory = (): number => Object.keys(pics).length;

function setIndex(deckId: string, word: string, has: boolean): void {
  const w = normWord(word);
  const now = deckKeys[deckId];
  if (has === !!now?.has(w)) return;
  const next = new Set(now ?? []);
  if (has) next.add(w);
  else next.delete(w);
  const copy = { ...deckKeys };
  if (next.size) copy[deckId] = next;
  else delete copy[deckId];
  deckKeys = copy;
}

const deckOfKey = (key: string): string => splitKey(key)?.deckId ?? '';
const isLoaded = (deckId: string): boolean => loadedDecks.includes(deckId);
const indexed = (key: string): boolean => {
  const p = splitKey(key);
  return !!p && !!deckKeys[p.deckId]?.has(p.word);
};

/** Keeps only pictures of the most recently used decks and loose cards, within the bounds. */
function trim(): void {
  if (loadedDecks.length > CARD_PIC_MAX_DECKS) loadedDecks.splice(0, loadedDecks.length - CARD_PIC_MAX_DECKS);
  if (loose.length > CARD_PIC_MAX_LOOSE) loose.splice(0, loose.length - CARD_PIC_MAX_LOOSE);
  const keep = Object.entries(pics).filter(([k]) => isLoaded(deckOfKey(k)) || loose.includes(k));
  if (keep.length !== Object.keys(pics).length) pics = Object.fromEntries(keep);
}

/** Puts one card's picture in memory, counted as a loose card unless its whole deck is loaded. */
function remember(key: string, url: string): void {
  if (pics[key] !== url) pics = { ...pics, [key]: url };
  if (isLoaded(deckOfKey(key)) || loose.includes(key)) return;
  loose.push(key);
  trim();
}

function forget(keys: readonly string[]): void {
  for (let i = loose.length - 1; i >= 0; i--) if (keys.includes(loose[i])) loose.splice(i, 1);
  if (!keys.some((k) => k in pics)) return;
  const next = { ...pics };
  for (const k of keys) delete next[k];
  pics = next;
}

/** Reads every picture key once (no image bytes) so `hasCardPic`/`deckHasPics` answer at once. */
export function ensureCardPicIndex(): Promise<void> {
  return (indexPromise ??= (async () => {
    let keys: string[] = [];
    try {
      keys = await store().keys();
    } catch {
      return;
    }
    const next: Record<string, Set<string>> = {};
    for (const k of keys) {
      const p = splitKey(k);
      if (p) (next[p.deckId] ??= new Set()).add(p.word);
    }
    deckKeys = next;
  })());
}

/** True when any card of this deck has a picture saved on this device (reactive, no bytes loaded). */
export function deckHasPics(deckId: string): boolean {
  void ensureCardPicIndex();
  return (deckKeys[deckId]?.size ?? 0) > 0;
}

/** True when this card has a picture saved on this device (reactive, no bytes loaded). */
export function hasCardPic(deckId: string, word: string): boolean {
  void ensureCardPicIndex();
  return !!deckId && !!deckKeys[deckId]?.has(normWord(word));
}

/**
 * Reactive lookup of a card's picture. Answers from memory only; a card that has a picture not
 * loaded yet starts loading it, and the lookup updates when it arrives.
 */
export function cardPicFor(deckId: string, word: string): string | undefined {
  if (!deckId || !word.trim()) return undefined;
  const key = cardPicKey(deckId, word);
  const url = pics[key];
  if (url !== undefined) return url;
  if (hasCardPic(deckId, word) && !cardLoads.has(key) && !deckLoads.has(deckId)) void getCardPic(deckId, word);
  return undefined;
}

/** Loads one card's picture (from memory when there), keeping it in the bounded cache. */
export function getCardPic(deckId: string, word: string): Promise<string | undefined> {
  if (!deckId || !word.trim()) return Promise.resolve(undefined);
  const key = cardPicKey(deckId, word);
  if (pics[key] !== undefined) return Promise.resolve(pics[key]);
  const running = cardLoads.get(key);
  if (running) return running;
  const gen = generation;
  let p: Promise<string | undefined> | undefined;
  p = (async () => {
    let value: unknown;
    try {
      await ensureCardPicIndex();
      if (!indexed(key)) return undefined;
      value = await store().get(key);
    } catch {
      return undefined;
    } finally {
      if (cardLoads.get(key) === p) cardLoads.delete(key);
    }
    if (gen !== generation) return undefined;
    // Saved or removed while this was loading: memory and the index already say what is current.
    if (pics[key] !== undefined) return pics[key];
    if (!indexed(key) || !isCardPicDataUrl(value)) return undefined;
    remember(key, value);
    return value;
  })();
  cardLoads.set(key, p);
  return p;
}

/** Loads all of one deck's pictures into memory (the play screen calls this for its decks). */
export function loadDeckPics(deckId: string): Promise<void> {
  if (!deckId) return Promise.resolve();
  if (isLoaded(deckId)) {
    loadedDecks.splice(loadedDecks.indexOf(deckId), 1);
    loadedDecks.push(deckId);
    return Promise.resolve();
  }
  const running = deckLoads.get(deckId);
  if (running) return running;
  const gen = generation;
  let p: Promise<void> | undefined;
  p = (async () => {
    let entries: [string, unknown][] = [];
    try {
      await ensureCardPicIndex();
      // Nothing indexed for this deck: no need to read storage at all.
      if (deckKeys[deckId]?.size) entries = await store().range(`${PREFIX}${deckId}:`);
    } catch {
      entries = [];
    } finally {
      if (deckLoads.get(deckId) === p) deckLoads.delete(deckId);
    }
    if (gen !== generation) return;
    // Only what is still indexed, and never over a picture saved while this was loading.
    const add = entries.filter((e): e is [string, string] => deckOfKey(e[0]) === deckId && !(e[0] in pics) && indexed(e[0]) && isCardPicDataUrl(e[1]));
    if (add.length) pics = { ...pics, ...Object.fromEntries(add) };
    for (let i = loose.length - 1; i >= 0; i--) if (deckOfKey(loose[i]) === deckId) loose.splice(i, 1);
    if (!isLoaded(deckId)) loadedDecks.push(deckId);
    trim();
  })();
  deckLoads.set(deckId, p);
  return p;
}

/** Saves a validated card picture on this device; false on invalid input or a storage error. */
export async function setCardPic(deckId: string, word: string, dataUrl: string): Promise<boolean> {
  if (!deckId || !word.trim() || !isCardPicDataUrl(dataUrl)) return false;
  const key = cardPicKey(deckId, word);
  await ensureCardPicIndex();
  let ok = false;
  try {
    ok = await store().put(key, dataUrl);
  } catch {
    ok = false;
  }
  if (!ok) return false;
  setIndex(deckId, word, true);
  remember(key, dataUrl);
  // Best effort: ask the browser not to evict this site's storage (iOS clears it otherwise).
  try {
    void globalThis.navigator?.storage?.persist?.()?.catch?.(() => {});
  } catch {
    // Not supported: nothing to do.
  }
  return true;
}

/** Removes one card's picture from this device. */
export async function clearCardPic(deckId: string, word: string): Promise<void> {
  if (!deckId || !word.trim()) return;
  const key = cardPicKey(deckId, word);
  await ensureCardPicIndex();
  setIndex(deckId, word, false);
  forget([key]);
  try {
    await store().del([key]);
  } catch {
    // Already gone, or storage is unavailable.
  }
}

/** Removes every card picture of a deck (deleted deck, or a built-in restored to its original). */
export async function clearDeckPics(deckId: string): Promise<void> {
  if (!deckId) return;
  await ensureCardPicIndex();
  let keys = [...(deckKeys[deckId] ?? [])].map((w) => cardPicKey(deckId, w));
  if (deckId in deckKeys) {
    const copy = { ...deckKeys };
    delete copy[deckId];
    deckKeys = copy;
  }
  forget(Object.keys(pics).filter((k) => deckOfKey(k) === deckId));
  const at = loadedDecks.indexOf(deckId);
  if (at >= 0) loadedDecks.splice(at, 1);
  try {
    // Also any key the index missed (saved in another tab).
    const stored = (await store().keys()).filter((k) => deckOfKey(k) === deckId);
    keys = [...new Set([...keys, ...stored])];
    await store().del(keys);
  } catch {
    // Storage is unavailable.
  }
}

/** Removes the pictures of words no longer in the deck (after a bulk change such as Fix or a reload). */
export async function pruneCardPics(deckId: string, words: readonly string[]): Promise<void> {
  if (!deckId) return;
  await ensureCardPicIndex();
  const keep = new Set(words.map(normWord));
  for (const w of [...(deckKeys[deckId] ?? [])]) if (!keep.has(w)) await clearCardPic(deckId, w);
}

/**
 * Moves a card's picture to its new word after a rename. When the new word already has a
 * picture of its own, that one is kept and the old one is dropped. True when a picture moved.
 */
export async function renameCardPic(deckId: string, from: string, to: string): Promise<boolean> {
  if (!deckId || !from.trim() || !to.trim()) return false;
  if (cardPicKey(deckId, from) === cardPicKey(deckId, to)) return false;
  await ensureCardPicIndex();
  if (!hasCardPic(deckId, from)) return false;
  const url = await getCardPic(deckId, from);
  const moved = !!url && !hasCardPic(deckId, to) && (await setCardPic(deckId, to, url));
  if (moved || !url || hasCardPic(deckId, to)) await clearCardPic(deckId, from);
  return moved;
}

// ---------------------------------------------------------------------------------------------
// Framing: the 4:3 crop the cropper draws.

/**
 * The source box of a 4:3 crop of a `w`×`h` picture at `zoom` (1 = the largest 4:3 box that
 * fits, 3 = a third of it), centred as near `cx`,`cy` (source px) as the picture allows, and the
 * output size (at most CARD_PIC_W×CARD_PIC_H, never upscaled). Null for a picture with no size.
 */
export function cardPicCrop(w: number, h: number, zoom = 1, cx = w / 2, cy = h / 2) {
  if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) return null;
  const z = Math.min(3, Math.max(1, Number.isFinite(zoom) ? zoom : 1));
  const baseW = Math.min(w, (h * 4) / 3);
  const sw = baseW / z;
  const sh = (sw * 3) / 4;
  const ccx = Math.min(w - sw / 2, Math.max(sw / 2, Number.isFinite(cx) ? cx : w / 2));
  const ccy = Math.min(h - sh / 2, Math.max(sh / 2, Number.isFinite(cy) ? cy : h / 2));
  const outW = Math.max(1, Math.min(CARD_PIC_W, Math.round(sw)));
  const outH = Math.max(1, Math.min(CARD_PIC_H, Math.round((outW * 3) / 4)));
  return { sx: ccx - sw / 2, sy: ccy - sh / 2, sw, sh, cx: ccx, cy: ccy, outW, outH };
}

// ---------------------------------------------------------------------------------------------
// Fetching a picture from a link (best effort; the bytes are framed and stored, never the link).

const LINK_BLOCKED = 'That site does not let other apps load its pictures. Copy the picture instead, then tap Paste (or save it and tap Choose file).';

/**
 * Downloads a picture from an `https://` link, for framing. Only the picture's bytes are ever
 * kept; the link itself is never stored. Throws a friendly message when it cannot be loaded.
 */
export async function loadImageBlobFromUrl(rawUrl: string): Promise<Blob> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('That is not a link. Paste a picture link starting with https://');
  }
  return fetchImageBlob(url, {
    blocked: LINK_BLOCKED,
    http: (status) => `That link did not load (error ${status}).`,
    notImage: 'That link is not a picture. Open the picture itself and copy its link.',
    empty: 'That picture is empty.',
  });
}
