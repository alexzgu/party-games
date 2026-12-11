import { isQuotaError } from './quota';

/** Share a pending open or a live connection, but never a failed attempt. */
export function databaseOpener(
  getFactory: () => IDBFactory | undefined,
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void,
): () => Promise<IDBDatabase | null> {
  let pending: Promise<IDBDatabase | null> | null = null;
  return () => {
    if (pending) return pending;
    const idb = getFactory();
    if (!idb) return Promise.resolve(null);
    const attempt = Promise.resolve().then(() => new Promise<IDBDatabase | null>((resolve) => {
      const req = idb.open(name, version);
      let failed = false;
      const clear = () => { if (pending === attempt) pending = null; };
      const fail = () => {
        failed = true;
        clear();
        resolve(null);
      };
      req.onupgradeneeded = () => upgrade(req.result);
      req.onerror = fail;
      req.onblocked = fail;
      req.onsuccess = () => {
        const db = req.result;
        if (failed) { db.close(); return; }
        db.onclose = clear;
        db.onversionchange = () => { clear(); db.close(); };
        resolve(db);
      };
    })).catch(() => {
      if (pending === attempt) pending = null;
      return null;
    });
    return (pending = attempt);
  };
}

/** Resolve only on commit. Request errors bubble before tx.error is necessarily populated. */
export function idbTransaction<T>(
  db: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction, result: (value: T) => void, abort: (error: unknown) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let value: T;
    let requestError: unknown;
    const abort = (error: unknown) => {
      reject(error);
      try { tx.abort(); } catch { /* Already finished. */ }
    };
    tx.oncomplete = () => resolve(value);
    tx.onerror = (event) => {
      const error = (event.target as IDBRequest | null)?.error;
      if (requestError === undefined || isQuotaError(error)) requestError = error;
    };
    tx.onabort = () => reject(isQuotaError(requestError) ? requestError : tx.error ?? requestError);
    try {
      run(tx, (next) => { value = next; }, abort);
    } catch (error) {
      abort(error);
    }
  });
}

export async function idbRead<T>(
  open: () => Promise<IDBDatabase | null>,
  store: string,
  request: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  if (!db) throw new Error('IndexedDB is unavailable.');
  return idbTransaction<T>(db, store, 'readonly', (tx, result) => {
    const req = request(tx.objectStore(store));
    req.onsuccess = () => result(req.result);
  });
}
