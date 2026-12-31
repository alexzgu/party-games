import { describe, expect, it } from 'vitest';
import { KEPT, OFFLINE_MANIFEST, RETAINED_PREFIX, RUNTIME_CACHE, orphanKeys, retainedNewestFirst, retainedToDelete } from './swRetain';

const BASE = 'https://x.test/party-games/assets/';
const DAY = 24 * 60 * 60 * 1000;

describe('orphanKeys', () => {
  it('returns cached assets the new release does not expect', () => {
    const cached = [`${BASE}a-1.js`, `${BASE}b-1.js`, `${BASE}c-2.css`];
    expect(orphanKeys(cached, new Set([`${BASE}b-1.js`]), BASE)).toEqual([`${BASE}a-1.js`, `${BASE}c-2.css`]);
  });
  it('ignores anything outside the assets folder', () => {
    const cached = ['https://x.test/party-games/index.html', 'https://x.test/party-games/icon.png?__WB_REVISION__=1', `${BASE}old.js`];
    expect(orphanKeys(cached, new Set(), BASE)).toEqual([`${BASE}old.js`]);
  });
  it('is empty when nothing is cached or everything is expected', () => {
    expect(orphanKeys([], new Set(), BASE)).toEqual([]);
    expect(orphanKeys([`${BASE}a.js`], new Set([`${BASE}a.js`]), BASE)).toEqual([]);
  });
});

describe('retainedToDelete', () => {
  const now = 100 * DAY;
  const name = (ts: number) => `partybox-retained-${ts}`;
  it('keeps the newest three recent generations', () => {
    const names = [1, 2, 3, 4, 5].map((d) => name(now - d * DAY));
    expect(retainedToDelete(names, now)).toEqual([name(now - 4 * DAY), name(now - 5 * DAY)]);
  });
  it('deletes generations older than the max age even when under the count', () => {
    const names = [name(now - DAY), name(now - 15 * DAY)];
    expect(retainedToDelete(names, now)).toEqual([name(now - 15 * DAY)]);
  });
  it('keeps a generation exactly at the max age', () => {
    expect(retainedToDelete([name(now - 14 * DAY)], now)).toEqual([]);
  });
  it('never touches other caches or malformed names', () => {
    const names = ['workbox-precache-v2-https://x.test/', 'partybox-retained-', 'partybox-retained-abc', 'partybox-retained-12x', name(now)];
    expect(retainedToDelete(names, now)).toEqual([]);
  });
  it('honours custom keep and max age, and handles an empty list', () => {
    const names = [name(now), name(now - 10), name(now - 20)];
    expect(retainedToDelete(names, now, 1)).toEqual([name(now - 10), name(now - 20)]);
    expect(retainedToDelete(names, now, 3, 15)).toEqual([name(now - 20)]);
    expect(retainedToDelete([], now)).toEqual([]);
  });
});

describe('retainedNewestFirst', () => {
  it('orders retained caches newest first and drops others', () => {
    expect(retainedNewestFirst(['partybox-retained-5', 'other', 'partybox-retained-9', 'partybox-retained-1']))
      .toEqual(['partybox-retained-9', 'partybox-retained-5', 'partybox-retained-1']);
  });
});

describe('cache names', () => {
  it('keep custom caches out of Workbox precache cleanup', () => {
    for (const name of [KEPT, RETAINED_PREFIX, RUNTIME_CACHE]) {
      expect(name).not.toContain('-precache-');
    }
    expect(OFFLINE_MANIFEST).toBe('offline-manifest.json');
  });
});
