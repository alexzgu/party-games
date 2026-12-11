// Local pack thumbnail pictures stored in IndexedDB (outside localStorage pack JSON and never
// uploaded to Community). Keyed by `<game>:<packId>`.
import { databaseOpener, idbTransaction } from './idb';
import { reportPictureQuota } from './quota';
import { isThumbDataUrl } from './thumbResize';

const DB_NAME = 'partybox-thumbs';
const STORE = 'thumbs';
const DB_VERSION = 1;

export const thumbKey = (game: string, id: string): string => `${game}:${id}`;

let cache = $state<Record<string, string>>({});
let loadPromise: Promise<void> | null = null;
const openDb = databaseOpener(() => globalThis.indexedDB, DB_NAME, DB_VERSION, (db) => {
  if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
});

/** Loads all saved thumbnails into the reactive in-memory map once, retrying failed reads. */
export function ensureThumbs(): Promise<void> {
  if (loadPromise) return loadPromise;
  const attempt = (async () => {
    const db = await openDb();
    if (!db) throw new Error('IndexedDB is unavailable.');
    const next: Record<string, string> = {};
    await idbTransaction<void>(db, STORE, 'readonly', (tx) => {
      const req = tx.objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        if (typeof cur.key === 'string' && isThumbDataUrl(cur.value)) next[cur.key] = cur.value;
        cur.continue();
      };
    });
    cache = { ...next, ...cache };
  })().catch(() => { loadPromise = null; });
  return (loadPromise = attempt);
}

/** Reactive lookup of a pack's thumbnail data URL (triggers lazy load on first read). */
export function thumbFor(game: string, id: string): string | undefined {
  if (!id) return undefined;
  void ensureThumbs();
  return cache[thumbKey(game, id)];
}

/** Saves a validated thumbnail data URL for a pack on this device; false on invalid input or storage error. */
export async function setThumb(game: string, id: string, dataUrl: string, report?: (message: string) => void): Promise<boolean> {
  if (!id || !isThumbDataUrl(dataUrl)) return false;
  const key = thumbKey(game, id);
  if (globalThis.indexedDB) {
    const db = await openDb();
    if (!db) return false;
    try {
      await idbTransaction<void>(db, STORE, 'readwrite', (tx) => {
        tx.objectStore(STORE).put(dataUrl, key);
      });
    } catch (error) {
      reportPictureQuota(error, report);
      return false;
    }
  }
  cache = { ...cache, [key]: dataUrl };
  return true;
}

/** Removes a pack's saved thumbnail from this device. */
export async function clearThumb(game: string, id: string): Promise<void> {
  if (!id) return;
  const key = thumbKey(game, id);
  if (globalThis.indexedDB) {
    await ensureThumbs();
    const db = await openDb();
    if (!db) return;
    try {
      await idbTransaction<void>(db, STORE, 'readwrite', (tx) => {
        tx.objectStore(STORE).delete(key);
      });
    } catch {
      return;
    }
  }
  if (key in cache) {
    const next = { ...cache };
    delete next[key];
    cache = next;
  }
}
