import { afterEach, describe, expect, it, vi } from 'vitest';

const sw = vi.hoisted(() => ({ needReload: () => {} }));
vi.mock('virtual:pwa-register', () => ({ registerSW: (o: { onNeedReload: () => void }) => { sw.needReload = o.onNeedReload; } }));
const route = vi.hoisted(() => ({ path: '/games' }));
vi.mock('./router.svelte', () => ({ route }));

describe('updates', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('switch in on the main menu and the Games page only', async () => {
    const { onMenu } = await import('./update');
    expect(onMenu('/')).toBe(true);
    expect(onMenu('/games')).toBe(true);
    expect(onMenu('/forehead')).toBe(false);
  });
  it('wait while something holds them and switch in once it lets go', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    vi.stubGlobal('addEventListener', () => {});
    const { holdUpdates, startUpdates } = await import('./update');
    startUpdates();
    const release = holdUpdates();
    sw.needReload();
    expect(reload).not.toHaveBeenCalled();
    release();
    release(); // a second release changes nothing
    expect(reload).toHaveBeenCalledTimes(1);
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
