// A small cache of public library reads (anonymous lists, catalogs) inside this Worker isolate.
// On a `*.workers.dev` address Cloudflare's edge cache (`caches.default`) does nothing, so without
// this every read would reach the Library object; on a custom domain it also saves the edge
// lookup for hot keys. Each isolate has its own copy: a write clears this isolate's at once, and
// other isolates' copies expire within `TTL_MS`.

/** How long an entry is served. */
export const TTL_MS = 30_000;
/** Entries kept at most; the least recently used goes first. */
export const MAX_ENTRIES = 256;
/** Body bytes kept at most (UTF-16 length × 2, an upper bound on the memory a string takes). */
export const MAX_BYTES = 4 * 1024 * 1024;

interface Entry { body: string; expires: number; bytes: number }

// A Map keeps insertion order: the first key is the least recently used.
const entries = new Map<string, Entry>();
let bytes = 0;
let gen = 0;

/** Capture before starting an asynchronous cache fill. */
export function readGen(): number {
  return gen;
}

function drop(key: string): void {
  const e = entries.get(key);
  if (!e) return;
  entries.delete(key);
  bytes -= e.bytes;
}

/** The body kept for `key` when it has not expired at `now`; a hit becomes the most recently used. */
export function readCached(key: string, now: number): string | undefined {
  const e = entries.get(key);
  if (!e) return undefined;
  if (e.expires <= now) {
    drop(key);
    return undefined;
  }
  entries.delete(key);
  entries.set(key, e);
  return e.body;
}

/** Keeps `body` for `key` until `now + TTL_MS`, dropping the least recently used to stay in bounds. A body over `MAX_BYTES` is not kept. */
export function keepCached(key: string, body: string, now: number, expectedGen?: number): void {
  if (expectedGen !== undefined && expectedGen !== gen) return;
  drop(key);
  const size = body.length * 2;
  if (size > MAX_BYTES) return;
  while (entries.size && (entries.size >= MAX_ENTRIES || bytes + size > MAX_BYTES)) drop(entries.keys().next().value as string);
  entries.set(key, { body, expires: now + TTL_MS, bytes: size });
  bytes += size;
}

/** Forgets everything (after a write, so this isolate never serves what it just changed). */
export function clearCached(): void {
  gen++;
  entries.clear();
  bytes = 0;
}

/** Entries and bytes held, for tests. */
export const cacheSize = (): { entries: number; bytes: number } => ({ entries: entries.size, bytes });
