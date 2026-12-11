/**
 * Runs `fn` over `items` with at most `limit` calls in flight at once. On the first rejection it
 * stops starting new items and rejects with that error (calls already running are left to finish).
 */
export function eachLimited<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  const width = Math.max(1, Math.floor(limit) || 1);
  let next = 0;
  let failed = false;
  async function worker(): Promise<void> {
    while (!failed && next < items.length) {
      const item = items[next++];
      try {
        await fn(item);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  }
  const workers = Array.from({ length: Math.min(width, items.length) }, worker);
  return Promise.all(workers).then(() => {});
}
