import { afterEach, describe, expect, it } from 'vitest';
import { cacheSize, clearCached, keepCached, MAX_BYTES, MAX_ENTRIES, readCached, readGen, TTL_MS } from './readCache';

afterEach(clearCached);

describe('isolate read cache', () => {
  it('serves a body until it expires, then forgets it', () => {
    keepCached('a', '{"x":1}', 1_000);
    expect(readCached('a', 1_000)).toBe('{"x":1}');
    expect(readCached('a', 1_000 + TTL_MS - 1)).toBe('{"x":1}');
    expect(readCached('a', 1_000 + TTL_MS)).toBeUndefined();
    expect(cacheSize()).toEqual({ entries: 0, bytes: 0 });
    expect(readCached('missing', 0)).toBeUndefined();
  });

  it('replaces a key, keeping the byte count right', () => {
    keepCached('a', 'xx', 0);
    keepCached('a', 'yyyy', 0);
    expect(readCached('a', 0)).toBe('yyyy');
    expect(cacheSize()).toEqual({ entries: 1, bytes: 8 });
  });

  it(`keeps at most ${MAX_ENTRIES} entries, dropping the least recently used`, () => {
    for (let i = 0; i < MAX_ENTRIES; i++) keepCached(`k${i}`, 'v', 0);
    expect(readCached('k0', 0)).toBe('v'); // k0 is now the most recently used
    keepCached('new', 'v', 0);
    expect(cacheSize().entries).toBe(MAX_ENTRIES);
    expect(readCached('k1', 0)).toBeUndefined();
    expect(readCached('k0', 0)).toBe('v');
    expect(readCached('new', 0)).toBe('v');
  });

  it(`keeps at most ${MAX_BYTES} bytes, and never a body larger than that`, () => {
    const half = 'x'.repeat(MAX_BYTES / 4); // MAX_BYTES / 2 bytes
    keepCached('a', half, 0);
    keepCached('b', half, 0);
    expect(cacheSize().bytes).toBe(MAX_BYTES);
    keepCached('c', 'y', 0);
    expect(readCached('a', 0)).toBeUndefined();
    expect(readCached('b', 0)).toBe(half);
    expect(cacheSize().bytes).toBeLessThanOrEqual(MAX_BYTES);
    keepCached('huge', 'z'.repeat(MAX_BYTES / 2 + 1), 0);
    expect(readCached('huge', 0)).toBeUndefined();
    expect(readCached('b', 0)).toBe(half);
  });

  it('ignores an old fill after a clear, even when the same key is filled again', () => {
    const oldGen = readGen();
    clearCached();
    keepCached('a', 'stale', 0, oldGen);
    expect(readCached('a', 0)).toBeUndefined();

    keepCached('a', 'fresh', 0, readGen());
    keepCached('a', 'stale', 0, oldGen);
    expect(readCached('a', 0)).toBe('fresh');
  });

  it('clears everything', () => {
    keepCached('a', 'v', 0);
    clearCached();
    expect(readCached('a', 0)).toBeUndefined();
    expect(cacheSize()).toEqual({ entries: 0, bytes: 0 });
  });
});
