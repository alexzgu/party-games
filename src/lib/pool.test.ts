import { describe, expect, it } from 'vitest';
import { eachLimited } from './pool';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('eachLimited', () => {
  it('never runs more than the limit at once and covers every item', async () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    const pending = new Map<number, ReturnType<typeof deferred>>();
    let inFlight = 0;
    let peak = 0;
    const seen: number[] = [];
    const done = eachLimited(items, 6, async (i) => {
      seen.push(i);
      inFlight++;
      peak = Math.max(peak, inFlight);
      const d = deferred();
      pending.set(i, d);
      await d.promise;
      inFlight--;
    });
    while (seen.length < items.length || pending.size) {
      await tick();
      expect(inFlight).toBeLessThanOrEqual(6);
      const first = pending.keys().next();
      if (first.done) continue;
      pending.get(first.value)!.resolve();
      pending.delete(first.value);
    }
    await done;
    expect(peak).toBe(6);
    expect(seen.sort((a, b) => a - b)).toEqual(items);
  });

  it('stops starting new items after the first rejection and rejects with it', async () => {
    const started: number[] = [];
    const boom = new Error('boom');
    const result = eachLimited([0, 1, 2, 3, 4, 5, 6, 7], 2, async (i) => {
      started.push(i);
      await tick();
      if (i === 1) throw boom;
    });
    await expect(result).rejects.toBe(boom);
    await tick();
    await tick();
    // Items 0 and 1 started together; after 1 fails at most the one already-free slot moved on.
    expect(started.length).toBeLessThanOrEqual(3);
    expect(started).not.toContain(7);
  });

  it('resolves immediately for an empty list without calling fn', async () => {
    let calls = 0;
    await eachLimited([], 6, async () => { calls++; });
    expect(calls).toBe(0);
  });

  it('works with a limit larger than the list', async () => {
    const seen: string[] = [];
    await eachLimited(['a', 'b'], 10, async (x) => { seen.push(x); });
    expect(seen).toEqual(['a', 'b']);
  });
});
