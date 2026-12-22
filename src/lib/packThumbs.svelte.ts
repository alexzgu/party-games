// Local pack thumbnail pictures stored in IndexedDB (outside localStorage pack JSON and never
// uploaded to Community). Keyed by `<game>:<packId>`.
import { databaseOpener, idbTransaction } from './idb';
import { reportPictureQuota } from './quota';
import { isThumbDataUrl } from './thumbResize';
import { readCover, type CoverSpec } from './coverArt';

/** Photos and older flattened covers stay intact. New covers keep their original emoji. */
export type PackThumb = string | CoverSpec;
const readThumb = (value: unknown): PackThumb | undefined => isThumbDataUrl(value) ? value : readCover(value);

const DB_NAME = 'partybox-thumbs';
const STORE = 'thumbs';
const DB_VERSION = 1;

export const thumbKey = (game: string, id: string): string => `${game}:${id}`;

let cache = $state<Record<string, PackThumb>>({});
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
    const next: Record<string, PackThumb> = {};
    await idbTransaction<void>(db, STORE, 'readonly', (tx) => {
      const req = tx.objectStore(STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) return;
        const picture = readThumb(cur.value);
        if (typeof cur.key === 'string' && picture) next[cur.key] = picture;
        cur.continue();
      };
    });
    cache = { ...next, ...cache };
  })().catch(() => { loadPromise = null; });
  return (loadPromise = attempt);
}

/** Reactive lookup of a pack's thumbnail (triggers lazy load on first read). */
export function thumbFor(game: string, id: string): PackThumb | undefined {
  if (!id) return undefined;
  void ensureThumbs();
  return cache[thumbKey(game, id)];
}

/** Saves a validated thumbnail for a pack on this device; false on invalid input or storage error. */
export async function setThumb(game: string, id: string, value: PackThumb, report?: (message: string) => void): Promise<boolean> {
  const picture = readThumb(value);
  if (!id || !picture) return false;
  const key = thumbKey(game, id);
  if (globalThis.indexedDB) {
    const db = await openDb();
    if (!db) return false;
    try {
      await idbTransaction<void>(db, STORE, 'readwrite', (tx) => {
        tx.objectStore(STORE).put(picture, key);
      });
    } catch (error) {
      reportPictureQuota(error, report);
      return false;
    }
  }
  cache = { ...cache, [key]: picture };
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
