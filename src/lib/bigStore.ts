import { clearPrefix as clearLocalPrefix, load, remove as removeLocal, trySave } from './storage';

const MISSING = Symbol('missing local value');

type Stored = { __bigStore: 1; seq: number; data: unknown };

function isStored(value: unknown): value is Stored {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<Stored>;
  return record.__bigStore === 1 && Number.isSafeInteger(record.seq) && Object.hasOwn(record, 'data');
}

const revKey = (key: string) => key + ':rev';

function localRevision(key: string): number {
  const rev = load<unknown>(revKey(key), 0);
  return typeof rev === 'number' && Number.isSafeInteger(rev) && rev > 0 ? rev : 0;
}

function removeFallback(key: string) {
  removeLocal(key);
  removeLocal(revKey(key));
}

const revision = (value: unknown) => isStored(value) ? value.seq : 0;
const unwrap = <T>(value: unknown): T => (isStored(value) ? value.data : value) as T;

export type BigBackend = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  keys?(): Promise<string[]>;
  clearPrefix?(prefix: string): Promise<void>;
};

export function createBigStore(backend: BigBackend | null) {
  const pending = new Map<string, Promise<unknown>>();
  const clears = new Map<string, Promise<void>>();
  let seq = 0;

  function queue<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = [...clears].filter(([prefix]) => key.startsWith(prefix)).map(([, done]) => done);
    const next = Promise.allSettled([...previous, pending.get(key)]).then(work).finally(() => {
      if (pending.get(key) === next) pending.delete(key);
    });
    pending.set(key, next);
    return next;
  }

  async function deleteBig(key: string) {
    try {
      await backend?.delete(key);
      return true;
    } catch {
      return false;
    }
  }

  return {
    get<T>(key: string): Promise<T | null> {
      // Reads can migrate data, so they must also wait their turn.
      return queue(key, async () => {
        const local = load<unknown>(key, MISSING);
        const localRev = localRevision(key);
        const value = localRev ? local as T : unwrap<T>(local);
        if (!backend) return local === MISSING ? null : value;
        let big: unknown = MISSING;
        try {
          const raw = await backend.get(key);
          if (raw !== null) big = JSON.parse(raw);
        } catch {
          return local === MISSING ? null : value;
        }
        if (local === MISSING) return big === MISSING ? null : unwrap<T>(big);
        // Also accept fallback records written before revisions moved to a separate key.
        const seq = localRev || revision(local);
        if (big !== MISSING && revision(big) >= seq) return unwrap<T>(big);
        try {
          const record: Stored = { __bigStore: 1, seq, data: value };
          await backend.put(key, JSON.stringify(record));
          removeFallback(key);
        } catch { /* keep the freshest copy */ }
        return value;
      });
    },

    set(key: string, value: unknown): Promise<boolean> {
      // Snapshot at call time, before an earlier operation can delay this write.
      let raw: string | undefined;
      try { raw = JSON.stringify(value); } catch { /* not serializable */ }
      return queue(key, async () => {
        if (raw === undefined) return false;
        const local = load<unknown>(key, MISSING);
        let bigRevision = 0;
        if (backend) {
          try {
            const previous = await backend.get(key);
            if (previous !== null) bigRevision = revision(JSON.parse(previous));
          } catch { /* IndexedDB may be unavailable */ }
        }
        seq = Math.max(Date.now(), seq + 1, (localRevision(key) || revision(local)) + 1, bigRevision + 1);
        const record: Stored = { __bigStore: 1, seq, data: JSON.parse(raw) };
        if (backend) {
          try {
            await backend.put(key, JSON.stringify(record));
            removeFallback(key);
            return true;
          } catch { /* try localStorage before touching the previous copy */ }
        }
        if (!trySave(key, record.data)) return false;
        const savedRev = trySave(revKey(key), seq);
        const deleted = await deleteBig(key);
        // If neither operation worked, we cannot promise the fallback wins on reload.
        return savedRev || deleted;
      });
    },

    remove(key: string): Promise<void> {
      return queue(key, async () => {
        await deleteBig(key);
        removeFallback(key);
      });
    },

    clearPrefix(prefix: string): Promise<void> {
      // Drain earlier matching writes, and hold later ones until both copies are cleared.
      const matching = [...pending].filter(([key]) => key.startsWith(prefix));
      clearLocalPrefix(prefix);
      const next = Promise.allSettled([...clears.values(), ...matching.map(([, done]) => done)]).then(async () => {
        // Only these writes could have recreated a local copy while the reset was waiting.
        for (const [key] of matching) removeFallback(key);
        try {
          if (backend?.clearPrefix) await backend.clearPrefix(prefix);
          else if (backend?.keys) {
            const keys = await backend.keys();
            await Promise.all(keys.filter((key) => key.startsWith(prefix)).map(deleteBig));
          }
        } catch { /* best effort */ }
      }).finally(() => {
        if (clears.get(prefix) === next) clears.delete(prefix);
      });
      clears.set(prefix, next);
      return next;
    },
  };
}

function idbBackend(idb: IDBFactory | undefined): BigBackend | null {
  if (!idb) return null;
  const store = 'kv';
  let opening: Promise<IDBDatabase> | undefined;

  function open(): Promise<IDBDatabase> {
    if (opening) return opening;
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      const req = idb!.open('partybox-big', 1);
      let blocked = false;
      req.onblocked = () => {
        blocked = true;
        reject(new Error('IndexedDB open blocked'));
      };
      req.onerror = () => reject(req.error);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(store)) req.result.createObjectStore(store);
      };
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) {
          db.close();
          return;
        }
        db.onclose = forget;
        db.onversionchange = () => {
          forget();
          db.close();
        };
        resolve(db);
      };
    });
    function forget() {
      if (opening === attempt) opening = undefined;
    }
    opening = attempt;
    void attempt.catch(forget);
    return attempt;
  }

  async function run<T>(mode: IDBTransactionMode, request: (kv: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = request(tx.objectStore(store));
      // Request success is not enough: a write can still be rolled back.
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error ?? req.error);
    });
  }

  return {
    get: async (key) => (await run('readonly', (kv) => kv.get(key))) ?? null,
    put: async (key, value) => { await run('readwrite', (kv) => kv.put(value, key)); },
    delete: async (key) => { await run('readwrite', (kv) => kv.delete(key)); },
    keys: async () => (await run('readonly', (kv) => kv.getAllKeys())).filter((key): key is string => typeof key === 'string'),
  };
}

export const bigStore = createBigStore(idbBackend(globalThis.indexedDB));
