// Pure helpers for the service worker keeping old hashed chunks across an update, so a page still
// running the previous release can lazy-load the chunks it expects after a deploy.

export const RETAINED_PREFIX = 'partybox-retained-';
const RETAINED_RE = /^partybox-retained-(\d+)$/;
/** The page of the version the player is staying on, until they update (sw.ts, update.ts). */
export const KEPT = 'partybox-kept';
/** On-demand runtime cache for lazy game, pack, and guide chunks (sw.ts). */
export const RUNTIME_CACHE = 'partybox-runtime';
/** Built manifest listing all on-demand chunks for "Download all for offline" (vite.config.ts, sw.ts). */
export const OFFLINE_MANIFEST = 'offline-manifest.json';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Cached URLs under `assetsBase` that the new release no longer expects. */
export function orphanKeys(cached: readonly string[], expected: ReadonlySet<string>, assetsBase: string): string[] {
  return cached.filter((url) => url.startsWith(assetsBase) && !expected.has(url));
}

function parseRetained(names: readonly string[]): { name: string; ts: number }[] {
  return names
    .map((name) => ({ name, ts: Number(RETAINED_RE.exec(name)?.[1]) }))
    .filter((r) => Number.isFinite(r.ts))
    .sort((a, b) => b.ts - a.ts);
}

/** Retained cache names, newest first (other names are dropped). */
export function retainedNewestFirst(names: readonly string[]): string[] {
  return parseRetained(names).map((r) => r.name);
}

/**
 * Retained cache names to delete: everything but the newest `keep` generations that are at most
 * `maxAgeMs` old. Names that are not retained caches are never returned.
 */
export function retainedToDelete(names: readonly string[], now: number, keep = 3, maxAgeMs = 14 * DAY_MS): string[] {
  return parseRetained(names).filter((r, i) => i >= keep || now - r.ts > maxAgeMs).map((r) => r.name);
}
