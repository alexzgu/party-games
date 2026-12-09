// Local-only host photo albums for Picture Reveal, stored in their own IndexedDB database.
// STRICT PRIVACY INVARIANT: never integrates with library.ts, packfile.ts, or WebRTC.
// PictureItem objects returned by `toItems()` carry only `{ kind: 'photo', albumId, itemId }`
// references — never raw `data:` bytes.
import type { PictureItem } from './types';

/** Maximum length of a stored photo data URL (~165 KB decoded), matching cardPics.svelte.ts. */
export const PHOTO_MAX_CHARS = 220_000;
const DATA_URL_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;

const DB_NAME = 'partybox-picture-albums';
const DB_VERSION = 1;
const ALBUMS_STORE = 'albums';
const PHOTOS_STORE = 'photos';

export const ALBUM_NAME_MAX = 40;
export const ANSWER_MAX = 60;
export const HINT_MAX = 40;

export interface AlbumItem {
  id: string;
  answer: string;
  also?: string[];
  hint?: string;
}

export interface PhotoAlbum {
  id: string;
  name: string;
  updated: number;
  items: AlbumItem[];
}

export interface AddAlbumItemInput {
  answer: string;
  also?: string[];
  hint?: string;
  dataUrl: string;
}

/** True when `value` is a safe, bounded raster image data URL (WebP, JPEG, or PNG). */
export function isPhotoDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= PHOTO_MAX_CHARS && DATA_URL_RE.test(value);
}

/** Storage key for one photo blob inside the photos store. */
export const photoKey = (albumId: string, itemId: string): string => `${albumId}:${itemId}`;

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanText(raw: string, max: number): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, max);
}

function cleanAlso(also?: readonly string[]): string[] | undefined {
  if (!also?.length) return undefined;
  const out = [...new Set(also.map((a) => cleanText(a, ANSWER_MAX)).filter(Boolean))];
  return out.length ? out : undefined;
}

function validItem(x: unknown): AlbumItem | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const r = x as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || typeof r.answer !== 'string' || !r.answer.trim()) return null;
  const also = Array.isArray(r.also)
    ? cleanAlso(r.also.filter((v): v is string => typeof v === 'string'))
    : undefined;
  const hint = typeof r.hint === 'string' && r.hint.trim() ? cleanText(r.hint, HINT_MAX) : undefined;
  return {
    id: r.id,
    answer: cleanText(r.answer, ANSWER_MAX),
    ...(also ? { also } : {}),
    ...(hint ? { hint } : {}),
  };
}

function validAlbum(x: unknown): PhotoAlbum | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const r = x as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id || typeof r.name !== 'string' || !r.name.trim()) return null;
  const updated = typeof r.updated === 'number' && Number.isFinite(r.updated) ? r.updated : 0;
  const items = Array.isArray(r.items) ? r.items.map(validItem).filter((i): i is AlbumItem => i !== null) : [];
  return { id: r.id, name: cleanText(r.name, ALBUM_NAME_MAX), updated, items };
}

// ---------------------------------------------------------------------------------------------
// Storage backend: IndexedDB when available, memory fallback otherwise (and in tests).

export interface AlbumBackend {
  getAllAlbums(): Promise<unknown[]>;
  putAlbum(album: PhotoAlbum): Promise<boolean>;
  getPhoto(key: string): Promise<unknown>;
  /** Reads latest album, renames it, and commits in one readwrite transaction. */
  renameAlbum(id: string, name: string, updated: number): Promise<PhotoAlbum | null>;
  /** Reads latest album, writes photo + updated album in one readwrite transaction. */
  addItem(albumId: string, item: AlbumItem, dataUrl: string, updated: number): Promise<PhotoAlbum | null>;
  /** Reads latest album, deletes photo + writes updated album in one readwrite transaction. */
  removeItem(albumId: string, itemId: string, updated: number): Promise<PhotoAlbum | null>;
  /** Deletes album and all photo keys matching `${id}:` in one readwrite transaction. */
  removeAlbum(id: string): Promise<boolean>;
}

export function memoryAlbumBackend(): AlbumBackend & {
  albums: Map<string, PhotoAlbum>;
  photos: Map<string, string>;
} {
  const albums = new Map<string, PhotoAlbum>();
  const photos = new Map<string, string>();
  let chain: Promise<unknown> = Promise.resolve();
  const tx = <T>(fn: () => T | Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => {});
    return next;
  };
  return {
    albums,
    photos,
    getAllAlbums: async () => [...albums.values()].map((a) => structuredClone(a)),
    putAlbum: (album) =>
      tx(() => {
        albums.set(album.id, structuredClone(album));
        return true;
      }),
    getPhoto: async (key) => photos.get(key),
    renameAlbum: (id, name, updated) =>
      tx(() => {
        const cur = albums.get(id);
        if (!cur) return null;
        const next: PhotoAlbum = { ...structuredClone(cur), name, updated };
        albums.set(id, next);
        return structuredClone(next);
      }),
    addItem: (albumId, item, dataUrl, updated) =>
      tx(() => {
        const cur = albums.get(albumId);
        if (!cur) return null;
        const copy = structuredClone(cur);
        const next: PhotoAlbum = { ...copy, updated, items: [...copy.items, structuredClone(item)] };
        photos.set(photoKey(albumId, item.id), dataUrl);
        albums.set(albumId, next);
        return structuredClone(next);
      }),
    removeItem: (albumId, itemId, updated) =>
      tx(() => {
        const cur = albums.get(albumId);
        if (!cur) return null;
        const copy = structuredClone(cur);
        const items = copy.items.filter((i) => i.id !== itemId);
        if (items.length === copy.items.length) return null;
        const next: PhotoAlbum = { ...copy, updated, items };
        photos.delete(photoKey(albumId, itemId));
        albums.set(albumId, next);
        return structuredClone(next);
      }),
    removeAlbum: (id) =>
      tx(() => {
        albums.delete(id);
        const prefix = `${id}:`;
        for (const k of [...photos.keys()]) {
          if (k.startsWith(prefix)) photos.delete(k);
        }
        return true;
      }),
  };
}

function idbBackend(idb: IDBFactory): AlbumBackend {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const open = (): Promise<IDBDatabase | null> =>
    (dbPromise ??= new Promise((resolve) => {
      try {
        const req = idb.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(ALBUMS_STORE)) db.createObjectStore(ALBUMS_STORE, { keyPath: 'id' });
          if (!db.objectStoreNames.contains(PHOTOS_STORE)) db.createObjectStore(PHOTOS_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));

  async function read<T>(
    storeName: string,
    fallback: T,
    make: (s: IDBObjectStore) => IDBRequest,
    pick: (r: unknown) => T,
  ): Promise<T> {
    const db = await open();
    if (!db) return fallback;
    return new Promise<T>((resolve) => {
      try {
        const tx = db.transaction(storeName, 'readonly');
        const req = make(tx.objectStore(storeName));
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

  async function txWrite<T>(
    fallback: T,
    fn: (
      albumsStore: IDBObjectStore,
      photosStore: IDBObjectStore,
      tx: IDBTransaction,
      setResult: (v: T) => void,
    ) => void,
  ): Promise<T> {
    const db = await open();
    if (!db) return fallback;
    return new Promise<T>((resolve) => {
      let result = fallback;
      try {
        const tx = db.transaction([ALBUMS_STORE, PHOTOS_STORE], 'readwrite');
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => resolve(fallback);
        tx.onabort = () => resolve(fallback);
        try {
          fn(tx.objectStore(ALBUMS_STORE), tx.objectStore(PHOTOS_STORE), tx, (v) => { result = v; });
        } catch {
          try { tx.abort(); } catch { /* Already aborting. */ }
          resolve(fallback);
        }
      } catch {
        resolve(fallback);
      }
    });
  }

  return {
    getAllAlbums: () => read<unknown[]>(ALBUMS_STORE, [], (s) => s.getAll(), (r) => (Array.isArray(r) ? r : [])),
    putAlbum: (album) =>
      txWrite<boolean>(false, (albumsStore, _photosStore, _tx, setResult) => {
        albumsStore.put(album);
        setResult(true);
      }),
    getPhoto: (key) => read<unknown>(PHOTOS_STORE, undefined, (s) => s.get(key), (r) => r),
    renameAlbum: (id, name, updated) =>
      txWrite<PhotoAlbum | null>(null, (albumsStore, _photosStore, tx, setResult) => {
        const req = albumsStore.get(id);
        req.onsuccess = () => {
          const cur = validAlbum(req.result);
          if (!cur) { tx.abort(); return; }
          const next: PhotoAlbum = { ...cur, name, updated };
          albumsStore.put(next);
          setResult(next);
        };
      }),
    addItem: (albumId, item, dataUrl, updated) =>
      txWrite<PhotoAlbum | null>(null, (albumsStore, photosStore, tx, setResult) => {
        const req = albumsStore.get(albumId);
        req.onsuccess = () => {
          const cur = validAlbum(req.result);
          if (!cur) { tx.abort(); return; }
          const next: PhotoAlbum = { ...cur, updated, items: [...cur.items, item] };
          photosStore.put(dataUrl, photoKey(albumId, item.id));
          albumsStore.put(next);
          setResult(next);
        };
      }),
    removeItem: (albumId, itemId, updated) =>
      txWrite<PhotoAlbum | null>(null, (albumsStore, photosStore, tx, setResult) => {
        const req = albumsStore.get(albumId);
        req.onsuccess = () => {
          const cur = validAlbum(req.result);
          if (!cur) { tx.abort(); return; }
          const items = cur.items.filter((i) => i.id !== itemId);
          if (items.length === cur.items.length) { tx.abort(); return; }
          const next: PhotoAlbum = { ...cur, updated, items };
          photosStore.delete(photoKey(albumId, itemId));
          albumsStore.put(next);
          setResult(next);
        };
      }),
    removeAlbum: (id) =>
      txWrite<boolean>(false, (albumsStore, photosStore, _tx, setResult) => {
        albumsStore.delete(id);
        if (typeof IDBKeyRange !== 'undefined' && typeof IDBKeyRange.bound === 'function') {
          photosStore.delete(IDBKeyRange.bound(`${id}:`, `${id}:\uffff`));
        } else {
          const prefix = `${id}:`;
          const curReq = photosStore.openCursor();
          curReq.onsuccess = () => {
            const cursor = curReq.result;
            if (!cursor) return;
            if (typeof cursor.key === 'string' && cursor.key.startsWith(prefix)) cursor.delete();
            cursor.continue();
          };
        }
        setResult(true);
      }),
  };
}

let backend: AlbumBackend | null = null;
const store = (): AlbumBackend => {
  if (backend) return backend;
  const idb = globalThis.indexedDB;
  return (backend = idb ? idbBackend(idb) : memoryAlbumBackend());
};

let persisted = false;
function askPersist(): void {
  if (persisted) return;
  persisted = true;
  try {
    void globalThis.navigator?.storage?.persist?.()?.catch?.(() => {});
  } catch {
    // Best-effort only.
  }
}

const sortAlbums = (items: readonly PhotoAlbum[]): PhotoAlbum[] =>
  [...items].sort((a, b) => b.updated - a.updated || a.name.localeCompare(b.name));

class AlbumStore {
  private _list = $state.raw<PhotoAlbum[]>([]);
  private _loaded = false;
  private loadPromise: Promise<PhotoAlbum[]> | null = null;

  get list(): readonly PhotoAlbum[] {
    return this._list;
  }

  get loaded(): boolean {
    return this._loaded;
  }

  /** Test hook: resets in-memory cache and swaps backend. */
  _reset(nextBackend: AlbumBackend | null): void {
    backend = nextBackend;
    this._list = [];
    this._loaded = false;
    this.loadPromise = null;
    persisted = false;
  }

  async load(): Promise<PhotoAlbum[]> {
    if (this._loaded) return this._list;
    if (this.loadPromise) return this.loadPromise;
    this.loadPromise = (async () => {
      try {
        const raw = await store().getAllAlbums();
        const parsed = raw.map(validAlbum).filter((a): a is PhotoAlbum => a !== null);
        this._list = sortAlbums(parsed);
      } catch {
        this._list = [];
      } finally {
        this._loaded = true;
        this.loadPromise = null;
      }
      return this._list;
    })();
    return this.loadPromise;
  }

  private replace(album: PhotoAlbum): void {
    const rest = this._list.filter((a) => a.id !== album.id);
    this._list = sortAlbums([...rest, album]);
  }

  async create(name: string): Promise<PhotoAlbum | null> {
    const clean = cleanText(name, ALBUM_NAME_MAX);
    if (!clean) return null;
    await this.load();
    const album: PhotoAlbum = { id: makeId('alb'), name: clean, updated: Date.now(), items: [] };
    let ok = false;
    try {
      ok = await store().putAlbum(album);
    } catch {
      ok = false;
    }
    if (!ok) return null;
    askPersist();
    this.replace(album);
    return album;
  }

  async rename(id: string, name: string): Promise<boolean> {
    const clean = cleanText(name, ALBUM_NAME_MAX);
    if (!id || !clean) return false;
    await this.load();
    let next: PhotoAlbum | null = null;
    try {
      next = await store().renameAlbum(id, clean, Date.now());
    } catch {
      next = null;
    }
    if (!next) return false;
    askPersist();
    this.replace(next);
    return true;
  }

  async remove(id: string): Promise<boolean> {
    if (!id) return false;
    await this.load();
    let ok = false;
    try {
      ok = await store().removeAlbum(id);
    } catch {
      ok = false;
    }
    if (!ok) return false;
    this._list = this._list.filter((a) => a.id !== id);
    return true;
  }

  async addItem(albumId: string, input: AddAlbumItemInput): Promise<AlbumItem | null> {
    if (!albumId || !isPhotoDataUrl(input.dataUrl)) return null;
    const answer = cleanText(input.answer, ANSWER_MAX);
    if (!answer) return null;
    await this.load();
    const also = cleanAlso(input.also);
    const hint = input.hint ? cleanText(input.hint, HINT_MAX) : '';
    const item: AlbumItem = {
      id: makeId('pic'),
      answer,
      ...(also ? { also } : {}),
      ...(hint ? { hint } : {}),
    };
    let next: PhotoAlbum | null = null;
    try {
      next = await store().addItem(albumId, item, input.dataUrl, Date.now());
    } catch {
      next = null;
    }
    if (!next) return null;
    askPersist();
    this.replace(next);
    return item;
  }

  async removeItem(albumId: string, itemId: string): Promise<boolean> {
    if (!albumId || !itemId) return false;
    await this.load();
    let next: PhotoAlbum | null = null;
    try {
      next = await store().removeItem(albumId, itemId, Date.now());
    } catch {
      next = null;
    }
    if (!next) return false;
    askPersist();
    this.replace(next);
    return true;
  }

  /** Reads and validates a stored photo data URL; returns null if missing or invalid. */
  async getPhoto(albumId: string, itemId: string): Promise<string | null> {
    if (!albumId || !itemId) return null;
    try {
      const raw = await store().getPhoto(photoKey(albumId, itemId));
      return isPhotoDataUrl(raw) ? raw : null;
    } catch {
      return null;
    }
  }

  /**
   * Projects an album into PictureItem[] using only `{ kind: 'photo', albumId, itemId }` refs.
   * Zero raw image bytes are ever placed in the returned objects.
   */
  toItems(albumId: string): PictureItem[] {
    const album = this._list.find((a) => a.id === albumId);
    if (!album) return [];
    return album.items.map((item) => ({
      id: `${album.id}:${item.id}`,
      answer: item.answer,
      ...(item.also?.length ? { also: [...item.also] } : {}),
      ...(item.hint ? { hint: item.hint } : {}),
      ref: { kind: 'photo' as const, albumId: album.id, itemId: item.id },
    }));
  }
}

export const albums = new AlbumStore();
export const _setAlbumBackend = (b: AlbumBackend | null): void => albums._reset(b);
