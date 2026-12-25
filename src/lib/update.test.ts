import { afterEach, describe, expect, it, vi } from 'vitest';

const sw = vi.hoisted(() => ({ needReload: () => {} }));
vi.mock('virtual:pwa-register', () => ({ registerSW: (o: { onNeedReload: () => void }) => { sw.needReload = o.onNeedReload; } }));
const route = vi.hoisted(() => ({ path: '/games' }));
vi.mock('./router.svelte', () => ({ route, onRouteChange: vi.fn() }));

/** A page running version 1; `release(n)`: version n has just finished downloading. */
function page() {
  vi.resetModules();
  vi.useFakeTimers();
  const at = '2026-12-25T20:00:00.000Z';
  const v = (n: number) => ({ n, at, news: 'x', teaser: 'Something new' });
  const reload = vi.fn();
  const store = new Map<string, string>();
  const box = { delete: vi.fn(async () => true) };
  const doc = { dialog: null as unknown };
  let newest = 1;
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('caches', box);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, x: string) => void store.set(k, x) });
  vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {}, addEventListener: () => {} } });
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('document', { activeElement: null, querySelector: (q: string) => (q.startsWith('meta') ? { getAttribute: () => JSON.stringify(v(1)) } : doc.dialog) });
  vi.stubGlobal('fetch', async () => ({ json: async () => v(newest) }));
  return { reload, box, doc, release: async (n: number) => { newest = n; sw.needReload(); await vi.advanceTimersByTimeAsync(0); } };
}

describe('updates', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('switch in on the main menu and the Games page only', async () => {
    const { onMenu } = await import('./update');
    expect(onMenu('/')).toBe(true);
    expect(onMenu('/games')).toBe(true);
    expect(onMenu('/forehead')).toBe(false);
  });
  it('wait while something holds them, then ask, once per version, and never reload by themselves', async () => {
    const { reload, box, release: publish } = page();
    const { holdUpdates, skipUpdate, startUpdates, updateNow } = await import('./update');
    const { updates } = await import('./updates.svelte');
    startUpdates();
    const release = holdUpdates();
    await publish(2);
    expect(updates).toMatchObject({ next: { n: 2 }, asking: false });
    release();
    release(); // a second release changes nothing
    expect(updates.asking).toBe(true);
    skipUpdate();
    await publish(2);
    expect(updates.asking).toBe(false);
    await publish(3);
    expect(updates.asking).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    box.delete.mockClear();
    updateNow();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(box.delete).toHaveBeenCalledWith('partybox-kept'); // the kept version goes first
  });
  it('do not ask with the asking turned off, over another popup, or on the same version', async () => {
    const { release, doc } = page();
    const { startUpdates } = await import('./update');
    const { updates } = await import('./updates.svelte');
    const { settings } = await import('./settings.svelte');
    startUpdates();
    await release(1);
    expect(updates.next).toBeNull();
    settings.updatePrompt = false;
    await release(2);
    expect(updates).toMatchObject({ next: { n: 2 }, asking: false });
    settings.updatePrompt = true;
    doc.dialog = {};
    await release(3);
    expect(updates.asking).toBe(false);
    doc.dialog = null;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(updates.asking).toBe(true);
  });

  it('recognizes stale lazy-chunk errors and reloads at most once per cooldown', async () => {
    const reload = vi.fn();
    const listeners = new Map<string, (e: unknown) => void>();
    const sess = new Map<string, string>();
    vi.stubGlobal('location', { reload });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => sess.get(k) ?? null, setItem: (k: string, v: string) => void sess.set(k, v) });
    vi.stubGlobal('addEventListener', (t: string, fn: (e: unknown) => void) => void listeners.set(t, fn));
    vi.resetModules();
    const { isChunkError, startUpdates } = await import('./update');

    expect(isChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkError(new TypeError('Failed to fetch dynamically imported module: ./assets/sdk-abc.js'))).toBe(true);
    expect(isChunkError(new Error('Network timeout'))).toBe(false);

    startUpdates();
    const preventDefault = vi.fn();
    listeners.get('vite:preloadError')?.({ preventDefault });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    // Second error right away is cooled down so it never loops.
    listeners.get('vite:preloadError')?.({ preventDefault });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('manual refresh', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    route.path = '/games';
  });

  it.each(['lookup', 'update', 'activation', 'reply'] as const)(
    'shares the deadline during %s and allows a clean retry',
    async (stage) => {
      vi.resetModules();
      vi.useFakeTimers();
      route.path = '/settings';
      const reload = vi.fn();
      const worker = Object.assign(new EventTarget(), {
        state: stage === 'activation' ? 'activating' : 'activated',
        postMessage: vi.fn(),
      });
      const removeListener = vi.spyOn(worker, 'removeEventListener');
      const reg = { active: worker, update: vi.fn(async () => {}) };
      const lookup = vi.fn(async () => reg);
      const lateLookup = deferred<typeof reg>();
      const lateUpdate = deferred<void>();
      if (stage === 'lookup' || stage === 'reply') lookup.mockReturnValueOnce(lateLookup.promise);
      if (stage === 'update') reg.update.mockReturnValueOnce(lateUpdate.promise);
      const channels: Channel[] = [];
      class Channel {
        port1 = {
          onmessage: null as ((event: { data: boolean }) => void) | null,
          onmessageerror: null,
          close: vi.fn(),
        };
        port2 = { close: vi.fn() };
        constructor() { channels.push(this); }
      }
      vi.stubGlobal('navigator', { serviceWorker: { getRegistration: lookup } });
      vi.stubGlobal('location', { reload });
      vi.stubGlobal('MessageChannel', Channel);
      const { refreshApp } = await import('./update');

      const first = refreshApp();
      expect(refreshApp()).toBe(first);
      expect(lookup).toHaveBeenCalledTimes(1);
      const failure = expect(first).rejects.toThrow('timed out');
      if (stage === 'reply') {
        await vi.advanceTimersByTimeAsync(10_000);
        lateLookup.resolve(reg);
      }
      await vi.advanceTimersByTimeAsync(stage === 'reply' ? 84_999 : 94_999);
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await failure;
      expect(vi.getTimerCount()).toBe(0);
      if (stage === 'activation') expect(removeListener).toHaveBeenCalledWith('statechange', expect.any(Function));
      if (stage === 'reply') {
        expect(channels[0].port1.onmessage).toBeNull();
        expect(channels[0].port1.close).toHaveBeenCalledTimes(1);
        expect(channels[0].port2.close).toHaveBeenCalledTimes(1);
      }

      worker.state = 'activated';
      const retry = refreshApp();
      expect(retry).not.toBe(first);
      lateLookup.resolve(reg);
      lateUpdate.resolve();
      worker.dispatchEvent(new Event('statechange'));
      await vi.advanceTimersByTimeAsync(0);
      expect(refreshApp()).toBe(retry);
      expect(reload).not.toHaveBeenCalled();
      expect(worker.postMessage).toHaveBeenCalledTimes(stage === 'reply' ? 2 : 1);
      channels.at(-1)!.port1.onmessage?.({ data: true });
      await retry;
      expect(reload).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
});
