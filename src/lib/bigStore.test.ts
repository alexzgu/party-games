import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBigStore, type BigBackend } from './bigStore';

const key = 'brawl:art';
const rawKey = 'hr:' + key;
const revKey = rawKey + ':rev';
const art = { drawing: [1, 2, 3] };

function memoryBackend() {
  const data = new Map<string, string>();
  const backend = {
    get: vi.fn(async (key: string) => data.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => { data.set(key, value); }),
    delete: vi.fn(async (key: string) => { data.delete(key); }),
    keys: async () => [...data.keys()],
  } satisfies BigBackend;
  return { data, backend, store: createBigStore(backend) };
}

beforeEach(() => {
  const storage = Object.create(null) as Record<string, string>;
  Object.defineProperties(storage, {
    getItem: { value: (key: string) => storage[key] ?? null },
    setItem: { value: (key: string, value: string) => { storage[key] = value; }, writable: true },
    removeItem: { value: (key: string) => { delete storage[key]; } },
  });
  vi.stubGlobal('localStorage', storage);
});
afterEach(() => vi.unstubAllGlobals());

describe('bigStore', () => {
  it('migrates legacy JSON once and reads it back from the backend', async () => {
    const { data, backend, store } = memoryBackend();
    localStorage.setItem(rawKey, JSON.stringify(art));
    expect(await store.get(key)).toEqual(art);
    expect(JSON.parse(data.get(key)!)).toEqual({ __bigStore: 1, seq: 0, data: art });
    expect(localStorage.getItem(rawKey)).toBeNull();
    expect(await store.get(key)).toEqual(art);
    expect(backend.put).toHaveBeenCalledTimes(1);
  });

  it('keeps the local copy when migration fails and retries next time', async () => {
    const { data, backend, store } = memoryBackend();
    localStorage.setItem(rawKey, JSON.stringify(art));
    backend.put.mockRejectedValueOnce(new Error('full'));
    expect(await store.get(key)).toEqual(art);
    expect(localStorage.getItem(rawKey)).toBe(JSON.stringify(art));
    expect(data.has(key)).toBe(false);
    expect(await store.get(key)).toEqual(art);
    expect(localStorage.getItem(rawKey)).toBeNull();
  });

  it('uses localStorage when no backend is present', async () => {
    const store = createBigStore(null);
    expect(await store.set(key, art)).toBe(true);
    expect(JSON.parse(localStorage.getItem(rawKey)!)).toEqual(art);
    expect(JSON.parse(localStorage.getItem(revKey)!)).toEqual(expect.any(Number));
    expect(await store.get(key)).toEqual(art);
    await store.remove(key);
    expect(localStorage.getItem(revKey)).toBeNull();
    expect(await store.get(key)).toBeNull();
  });

  it('falls back to localStorage when reading the backend fails', async () => {
    const { backend, store } = memoryBackend();
    backend.get.mockRejectedValueOnce(new Error('unavailable'));
    localStorage.setItem(rawKey, JSON.stringify(art));
    expect(await store.get(key)).toEqual(art);
    expect(localStorage.getItem(rawKey)).toBe(JSON.stringify(art));
    expect(backend.put).not.toHaveBeenCalled();
  });

  it('serializes overlapping sets and removes for the same key', async () => {
    const { data, backend, store } = memoryBackend();
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    backend.put.mockImplementationOnce(async (key, value) => {
      await blocked;
      data.set(key, value);
    });
    const first = store.set(key, 1);
    const removing = store.remove(key);
    const last = store.set(key, 2);
    // A different key is not held up while the first put is in flight.
    await store.set('sketch:drawings', art);
    expect(backend.put.mock.calls.map(([k, raw]) => [k, JSON.parse(raw)])).toEqual([
      [key, { __bigStore: 1, seq: expect.any(Number), data: 1 }],
      ['sketch:drawings', { __bigStore: 1, seq: expect.any(Number), data: art }],
    ]);
    expect(backend.delete).not.toHaveBeenCalled();
    release();
    expect(await Promise.all([first, removing, last])).toEqual([true, undefined, true]);
    expect(backend.delete.mock.invocationCallOrder[0]).toBeGreaterThan(backend.put.mock.invocationCallOrder[0]);
    expect(backend.delete.mock.invocationCallOrder[0]).toBeLessThan(backend.put.mock.invocationCallOrder[2]);
    expect(await store.get(key)).toBe(2);
  });

  it('deletes a stale backend value and reports whether the fallback write succeeded', async () => {
    const { data, backend, store } = memoryBackend();
    await store.set(key, 'old');
    backend.put.mockRejectedValueOnce(new Error('full'));
    expect(await store.set(key, art)).toBe(true);
    expect(data.has(key)).toBe(false);
    const fallback = localStorage.getItem(rawKey)!;
    expect(JSON.parse(fallback)).toEqual(art);
    backend.put.mockRejectedValueOnce(new Error('full'));
    localStorage.setItem = () => { throw new Error('full'); };
    expect(await store.set(key, 'lost')).toBe(false);
    expect(localStorage.getItem(rawKey)).toBe(fallback);
  });

  it('preserves the last backend drawing when neither store can save', async () => {
    const { backend, store } = memoryBackend();
    expect(await store.set(key, art)).toBe(true);
    backend.put.mockRejectedValueOnce(new Error('full'));
    localStorage.setItem = () => { throw new Error('full'); };

    expect(await store.set(key, 'lost')).toBe(false);
    expect(backend.delete).not.toHaveBeenCalled();
    expect(await store.get(key)).toEqual(art);
  });

  it('reads the newer fallback even if deleting the stale backend drawing fails', async () => {
    const { data, backend, store } = memoryBackend();
    expect(await store.set(key, 'old')).toBe(true);
    const old = data.get(key);
    backend.put.mockRejectedValueOnce(new Error('full'));
    backend.delete.mockRejectedValueOnce(new Error('blocked'));

    expect(await store.set(key, art)).toBe(true);
    expect(data.get(key)).toBe(old);
    backend.put.mockRejectedValueOnce(new Error('still full'));
    const reopened = createBigStore(backend);
    expect(await reopened.get(key)).toEqual(art);
    expect(data.get(key)).toBe(old);

    expect(await reopened.set(key, 'recovered')).toBe(true);
    expect(localStorage.getItem(rawKey)).toBeNull();
    expect(localStorage.getItem(revKey)).toBeNull();
    expect(await reopened.get(key)).toBe('recovered');
  });

  it('clears only matching keys in both stores, including in-flight writes', async () => {
    const { data, backend, store } = memoryBackend();
    await store.set('sketch:drawings', art);
    localStorage.setItem('hr:brawl:host', '{}');
    localStorage.setItem('hr:sketch:host', '{}');
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    backend.put.mockImplementationOnce(async (key, value) => {
      await blocked;
      data.set(key, value);
    });
    const before = store.set(key, art);
    const clearing = store.clearPrefix('brawl:');
    expect(localStorage.getItem('hr:brawl:host')).toBeNull();
    localStorage.setItem('hr:brawl:host', '{"fresh":true}');
    const after = store.set('brawl:new', art);
    release();
    await Promise.all([before, clearing, after]);
    expect([...data.keys()]).toEqual(['sketch:drawings', 'brawl:new']);
    expect(localStorage.getItem('hr:brawl:host')).toBe('{"fresh":true}');
    expect(localStorage.getItem('hr:sketch:host')).toBe('{}');
  });
});
