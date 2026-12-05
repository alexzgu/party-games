// Local pack thumbnail pictures stored in IndexedDB (outside localStorage pack JSON and never
// uploaded to Community). Keyed by `<game>:<packId>`.
import { isThumbDataUrl } from './thumbResize';

const DB_NAME = 'partybox-thumbs';
const STORE = 'thumbs';
const DB_VERSION = 1;

export const thumbKey = (game: string, id: string): string => `${game}:${id}`;

let cache = $state<Record<string, string>>({});
let loadPromise: Promise<void> | null = null;
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  const idb = globalThis.indexedDB;
  if (!idb) return (dbPromise = Promise.resolve(null));
  dbPromise = new Promise((resolve) => {
    try {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/** Loads all saved thumbnails into the reactive in-memory map once. */
export function ensureThumbs(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const store = tx.objectStore(STORE);
        const next: Record<string, string> = {};
        const req = store.openCursor();
        req.onsuccess = () => {
          const cur = req.result;
          if (cur) {
            if (typeof cur.key === 'string' && isThumbDataUrl(cur.value)) next[cur.key] = cur.value;
            cur.continue();
          } else {
            cache = { ...next, ...cache };
            resolve();
          }
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  })();
  return loadPromise;
}

/** Reactive lookup of a pack's thumbnail data URL (triggers lazy load on first read). */
export function thumbFor(game: string, id: string): string | undefined {
  if (!id) return undefined;
  void ensureThumbs();
  return cache[thumbKey(game, id)];
}

/** Saves a validated thumbnail data URL for a pack on this device; false on invalid input or storage error. */
export async function setThumb(game: string, id: string, dataUrl: string): Promise<boolean> {
  if (!id || !isThumbDataUrl(dataUrl)) return false;
  const key = thumbKey(game, id);
  const db = await openDb();
  if (db) {
    const ok = await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(dataUrl, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
    if (!ok) return false;
  }
  cache = { ...cache, [key]: dataUrl };
  return true;
}

/** Removes a pack's saved thumbnail from this device. */
export async function clearThumb(game: string, id: string): Promise<void> {
  if (!id) return;
  const key = thumbKey(game, id);
  if (key in cache) {
    const next = { ...cache };
    delete next[key];
    cache = next;
  }
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
