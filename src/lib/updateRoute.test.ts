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
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  vi.stubGlobal('scrollTo', vi.fn());
  const router = await import('./router.svelte');
  const updates = await import('./update');
  updates.startUpdates();
  sw.needReload();
  expect(location.reload).not.toHaveBeenCalled();
  return { location, events, router, updates };
}

it('applies a pending update on Back to Games from a direct launch without hashchange', async () => {
  const { router, location } = await directLaunch();
  router.back('/games');
  expect(location.hash).toBe('#/games');
  expect(location.reload).toHaveBeenCalledTimes(1);
});

it('respects nested holds across replacements and ordinary navigation', async () => {
  const { router, updates, location, events } = await directLaunch();
  const release = updates.holdUpdates();
  const last = updates.holdUpdates();
  router.backHome();
  expect(location.reload).not.toHaveBeenCalled();
  release();
  release();
  expect(location.reload).not.toHaveBeenCalled();
  router.swap('/dial');
  last();
  expect(location.reload).not.toHaveBeenCalled();
  location.hash = '#/games';
  events.dispatchEvent(new Event('hashchange'));
  expect(location.reload).toHaveBeenCalledTimes(1);
});
