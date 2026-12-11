import { vi } from 'vitest';

type Request = { result?: unknown; error?: unknown; onsuccess?: () => void };

/** Small event-driven IDB fake for the storage wrappers, with atomic writes and injectable failures. */
export function fakeIdb() {
  const stores = new Map<string, Map<string, unknown>>();
  function data(name: string) {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name)!;
  }
  const fault = {
    open: undefined as 'onerror' | 'onblocked' | 'throw' | undefined,
    read: false,
    write: undefined as { source: 'request' | 'transaction' | 'throw'; error: object; store?: string } | undefined,
  };
  const connections: { onclose?: () => void; close: () => void }[] = [];
  const open = vi.fn(() => {
    const problem = fault.open;
    fault.open = undefined;
    if (problem === 'throw') throw new Error('Open failed');
    const db = {
      onclose: undefined as (() => void) | undefined,
      close: vi.fn(),
      transaction: (_names: unknown, mode: IDBTransactionMode) => {
        let pending = 0;
        let aborted = false;
        const writes: (() => void)[] = [];
        const complete = () => queueMicrotask(() => {
          if (aborted || pending) return;
          for (const write of writes.splice(0)) write();
          tx.oncomplete?.();
        });
        const tx = {
          error: undefined as unknown,
          onerror: undefined as ((event: { target: Request }) => void) | undefined,
          onabort: undefined as (() => void) | undefined,
          oncomplete: undefined as (() => void) | undefined,
          abort: () => {
            aborted = true;
            queueMicrotask(() => tx.onabort?.());
          },
          objectStore: (name: string) => {
            const table = data(name);
            const request = (result: () => unknown, put = false): Request => {
              const failure = put && (!fault.write?.store || fault.write.store === name) ? fault.write : undefined;
              if (failure) fault.write = undefined;
              if (failure?.source === 'throw') throw failure.error;
              const failRead = mode === 'readonly' && fault.read;
              if (failRead) fault.read = false;
              const req: Request = {};
              pending++;
              queueMicrotask(() => {
                pending--;
                if (aborted) return;
                if (failure || failRead) {
                  if (failure?.source === 'transaction') tx.error = failure.error;
                  else {
                    req.error = failure?.error ?? { name: 'UnknownError' };
                    tx.onerror?.({ target: req });
                  }
                  tx.abort();
                  return;
                }
                req.result = result();
                req.onsuccess?.();
                if (!pending) complete();
              });
              return req;
            };
            return {
              get: (key: string) => request(() => table.get(key)),
              getAllKeys: () => request(() => [...table.keys()]),
              getAll: () => request(() => [...table.values()]),
              put: (value: { id?: string }, key = value.id!) => request(() => { writes.push(() => table.set(key, value)); }, true),
              delete: (key: string) => request(() => { writes.push(() => table.delete(key)); }),
              openCursor: (range?: { lower: string; upper: string }) => {
                const rows = [...table].filter(([key]) => !range || (key >= range.lower && key <= range.upper));
                const next = () => {
                  const row = rows.shift();
                  return row ? {
                    key: row[0], value: row[1],
                    continue: () => {
                      pending++;
                      queueMicrotask(() => {
                        pending--;
                        if (aborted) return;
                        req.result = next();
                        req.onsuccess?.();
                        if (!pending) complete();
                      });
                    },
                  } : null;
                };
                const req = request(next);
                return req;
              },
            };
          },
        };
        complete();
        return tx;
      },
    };
    const req = { result: db } as { result: typeof db } & Partial<Record<'onsuccess' | 'onerror' | 'onblocked', () => void>>;
    queueMicrotask(() => {
      if (problem) req[problem]?.();
      // A blocked request may still succeed after the caller has given up on it.
      if (problem === 'onerror') return;
      connections.push(db);
      req.onsuccess?.();
    });
    return req;
  });
  vi.stubGlobal('indexedDB', { open });
  vi.stubGlobal('IDBKeyRange', { bound: (lower: string, upper: string) => ({ lower, upper }) });
  return { open, fault, data, connections };
}
