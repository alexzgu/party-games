// Re-reads a pack directly from live storage right before merging new items into it (e.g. from
// "🧙 Add more"), so concurrent edits in another tab are never overwritten and a pack deleted in
// another tab is never resurrected.
import { mergeOnTop } from './addMore';

export const PACK_DELETED =
  'This pack could not be found on this device, so nothing was added. It may have been deleted in another tab.';

export interface LivePackStore<P extends { id: string }> {
  saved(): P[];
  isBuiltin(id: string): boolean;
  original(id: string): P | undefined;
  put(item: P): boolean;
}

/**
 * Reads the latest version of `id` directly from `store` (localStorage for saved packs, or the
 * shipped built-in if `id` is an unedited built-in). Returns `null` when a custom pack was deleted
 * in another tab so callers never resurrect it.
 */
export function livePack<P extends { id: string }>(store: LivePackStore<P>, id: string): P | null {
  if (!id) return null;
  const saved = store.saved().find((p) => p.id === id);
  if (saved) return saved;
  return store.isBuiltin(id) ? (store.original(id) ?? null) : null;
}

export type LiveMergeResult<P> =
  | { ok: true; pack: P }
  | { ok: false; reason: 'deleted' | 'no-room' };

/**
 * Re-reads `id` from `store`, applies `merge` to the latest pack, and writes the result back via
 * `store.put`. Never resurrects a deleted pack and preserves concurrent writes from other tabs.
 */
export function mergeIntoLive<P extends { id: string; custom?: boolean }>(
  store: LivePackStore<P>,
  id: string,
  merge: (live: P) => P,
): LiveMergeResult<P> {
  const live = livePack(store, id);
  if (!live) return { ok: false, reason: 'deleted' };
  const merged = merge(live);
  const { custom: _, ...plain } = merged;
  if (!store.put(plain as P)) return { ok: false, reason: 'no-room' };
  return { ok: true, pack: livePack(store, id) ?? merged };
}

/**
 * Convenience for list-based packs: re-reads `id` from `store`, merges `kept` on top of the live
 * list using `keyOf` (deduplicating against items added in other tabs too), and persists it.
 */
export function mergeListIntoLive<
  P extends { id: string; custom?: boolean },
  K extends keyof P,
  T = P[K] extends readonly (infer U)[] ? U : never,
>(
  store: LivePackStore<P>,
  id: string,
  field: K,
  kept: readonly T[],
  keyOf: (item: T) => string,
): LiveMergeResult<P> {
  return mergeIntoLive(store, id, (live) => ({
    ...live,
    [field]: mergeOnTop(live[field] as readonly T[], kept, keyOf),
  }));
}
