import { afterEach, expect, it, vi } from 'vitest';

const sw = vi.hoisted(() => ({ needReload: () => {} }));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (options: { onNeedReload: () => void }) => { sw.needReload = options.onNeedReload; },
}));

afterEach(() => vi.unstubAllGlobals());

async function directLaunch() {
  vi.resetModules();
  const location = { hash: '#/forehead', reload: vi.fn() };
  const events = new EventTarget();
  vi.stubGlobal('location', location);
  vi.stubGlobal('history', {
    state: null,
    replaceState(_state: unknown, _title: string, hash: string) { location.hash = hash; },
  });
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
  vi.stubGlobal('HTMLElement', class {});
  const version = (n: number) => ({ n, at: '2026-12-25T20:00:00.000Z', news: 'x', teaser: 'New' });
  vi.stubGlobal('document', { activeElement: null, querySelectorAll: () => [], querySelector: (q: string) => (q.startsWith('meta') ? { getAttribute: () => JSON.stringify(version(1)) } : null) });
  vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {}, addEventListener: () => {} } });
  vi.stubGlobal('fetch', async () => ({ json: async () => version(2) }));
  vi.stubGlobal('scrollTo', vi.fn());
  const router = await import('./router.svelte');
  const updates = await import('./update');
  const { updates: state } = await import('./updates.svelte');
  updates.startUpdates();
  sw.needReload();
  await vi.waitFor(() => expect(state.next).toMatchObject({ n: 2 }));
  expect(state.asking).toBe(false);
  return { location, events, router, updates, state };
}

it('asks about a pending update on Back to Games from a direct launch without hashchange', async () => {
  const { router, location, state } = await directLaunch();
  router.back('/games');
  expect(location.hash).toBe('#/games');
  expect(state.asking).toBe(true);
  expect(location.reload).not.toHaveBeenCalled();
  router.swap('/dial');
  expect(state.asking).toBe(false); // gone again once a game is open
});

it('respects nested holds across replacements and ordinary navigation', async () => {
  const { router, updates, location, events, state } = await directLaunch();
  const release = updates.holdUpdates();
  const last = updates.holdUpdates();
  router.backHome();
  expect(state.asking).toBe(false);
  release();
  release();
  expect(state.asking).toBe(false);
  router.swap('/dial');
  last();
  expect(state.asking).toBe(false);
  location.hash = '#/games';
  events.dispatchEvent(new Event('hashchange'));
  expect(state.asking).toBe(true);
  expect(location.reload).not.toHaveBeenCalled();
});
