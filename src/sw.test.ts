import { afterEach, expect, it, vi } from 'vitest';

vi.mock('workbox-core', () => ({ cacheNames: { precache: 'test' }, clientsClaim: vi.fn() }));
vi.mock('workbox-precaching', () => ({
  cleanupOutdatedCaches: vi.fn(),
  createHandlerBoundToURL: vi.fn(),
  getCacheKeyForURL: (url: string) => url,
  precacheAndRoute: vi.fn(),
}));
vi.mock('workbox-routing', () => ({ NavigationRoute: class {}, registerRoute: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each(['open', 'put'] as const)('bounds a hanging cache %s and isolates a retry', async (stage) => {
  vi.resetModules();
  vi.useFakeTimers();
  type Message = {
    data: string;
    ports: { postMessage: (ok: boolean) => void; close: () => void }[];
    waitUntil: (done: Promise<void>) => void;
  };
  let onMessage!: (event: Message) => void;
  vi.stubGlobal('self', {
    __WB_MANIFEST: Array.from({ length: 8 }, (_, i) => ({ url: `asset-${i}`, integrity: 'sha256-digest' })),
    skipWaiting: vi.fn(),
    registration: { scope: 'https://example.test/' },
    addEventListener: (name: string, fn: typeof onMessage) => {
      if (name === 'message') onMessage = fn;
    },
  });
  const latePut = deferred<void>();
  const lateFetch = deferred<Response>();
  const firstCache = { put: vi.fn(() => latePut.promise) };
  const retryCache = { put: vi.fn(async () => {}) };
  const firstOpen = deferred<typeof firstCache>();
  const retryOpen = deferred<typeof retryCache>();
  const open = vi.fn()
    .mockReturnValueOnce(stage === 'open' ? firstOpen.promise : Promise.resolve(firstCache))
    .mockReturnValueOnce(retryOpen.promise);
  const response = new Response();
  const fetchAsset = vi.fn(async (_url: URL, _init: RequestInit) => response);
  if (stage === 'put') {
    fetchAsset.mockResolvedValueOnce(response).mockResolvedValueOnce(response)
      .mockResolvedValueOnce(response).mockResolvedValueOnce(response)
      .mockResolvedValueOnce(response).mockReturnValueOnce(lateFetch.promise);
  }
  vi.stubGlobal('fetch', fetchAsset);
  vi.stubGlobal('caches', { open });
  await import('./sw');

  function request() {
    const port = { postMessage: vi.fn(), close: vi.fn() };
    let done!: Promise<void>;
    onMessage({ data: 'refresh-app-cache', ports: [port], waitUntil: (p) => { done = p; } });
    return { port, done };
  }

  const first = request();
  const shared = request();
  await vi.advanceTimersByTimeAsync(89_999);
  expect(open).toHaveBeenCalledTimes(1);
  const started = stage === 'put' ? 6 : 0;
  expect(fetchAsset).toHaveBeenCalledTimes(started);
  expect(firstCache.put).toHaveBeenCalledTimes(stage === 'put' ? 5 : 0);
  expect(first.port.postMessage).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  await Promise.all([first.done, shared.done]);
  for (const { port } of [first, shared]) {
    expect(port.postMessage).toHaveBeenCalledExactlyOnceWith(false);
    expect(port.close).toHaveBeenCalledTimes(1);
  }
  for (const [, init] of fetchAsset.mock.calls) expect(init.signal?.aborted).toBe(true);

  const retry = request();
  firstOpen.resolve(firstCache);
  latePut.resolve();
  lateFetch.resolve(response);
  await vi.advanceTimersByTimeAsync(0);
  expect(fetchAsset).toHaveBeenCalledTimes(started);
  expect(firstCache.put).toHaveBeenCalledTimes(stage === 'put' ? 5 : 0);
  const sharedRetry = request();
  expect(open).toHaveBeenCalledTimes(2);
  retryOpen.resolve(retryCache);
  await Promise.all([retry.done, sharedRetry.done]);
  expect(retry.port.postMessage).toHaveBeenCalledExactlyOnceWith(true);
  expect(sharedRetry.port.postMessage).toHaveBeenCalledExactlyOnceWith(true);
  expect(retryCache.put).toHaveBeenCalledTimes(8);
  expect(fetchAsset).toHaveBeenLastCalledWith(new URL('https://example.test/asset-7'), {
    cache: 'reload', integrity: 'sha256-digest', signal: expect.any(AbortSignal),
  });
  expect(vi.getTimerCount()).toBe(0);
});

it('replaces interrupted copies on retry and prunes completed generations only on activation', async () => {
  vi.resetModules();
  vi.useFakeTimers();
  const day = 86_400_000;
  const now = 100 * day;
  const scope = 'https://example.test/party/';
  const old = scope + 'assets/old.js';
  const current = scope + 'assets/current.js';
  const prefix = 'partybox-retained-';
  const previous = [1, 2, 3, 15].map(d => prefix + (now - d * day));
  const store = new Map<string, Set<string>>([
    ['test', new Set([old, current])], ['unrelated', new Set()],
    ...previous.map((name): [string, Set<string>] => [name, new Set([scope + 'assets/earlier.js'])]),
  ]);
  // An interrupted activation may leave its marker after the precache was pruned.
  store.get(previous[0])!.add(scope + '.retention-pending');
  let interrupt = true;
  vi.stubGlobal('caches', {
    keys: async () => [...store.keys()],
    delete: async (name: string) => store.delete(name),
    match: async (url: string, { cacheName }: { cacheName: string }) => store.get(cacheName)?.has(url),
    open: async (name: string) => {
      const urls = store.get(name) ?? new Set<string>();
      store.set(name, urls);
      return {
        keys: async () => [...urls].map(url => ({ url })),
        match: async (url: string) => urls.has(url) && new Response('asset'),
        delete: async (url: string) => urls.delete(url),
        put: async (url: string) => {
          if (url === old && interrupt) throw Error('Interrupted write');
          urls.add(url);
        },
      };
    },
  });
  type Listener = (event: { waitUntil: (work: Promise<void>) => void }) => void;
  const handlers: Record<string, Listener> = {};
  vi.stubGlobal('self', {
    __WB_MANIFEST: [{ url: current, integrity: 'sha256-digest' }],
    skipWaiting: vi.fn(),
    registration: { scope },
    addEventListener: (name: string, listener: Listener) => { handlers[name] = listener; },
  });
  await import('./sw');
  async function run(name: string) {
    let done!: Promise<void>;
    handlers[name]({ waitUntil: work => { done = work; } });
    await done;
  }

  // First a partial copy, then full copies whose installs never reached activation.
  for (let attempt = 0; attempt < 5; attempt++) {
    vi.setSystemTime(now + attempt);
    await run('install');
    expect([...store.keys()]).toEqual(['test', 'unrelated', ...previous, prefix + (now + attempt)]);
    expect(store.get(prefix + (now + attempt))?.has(old)).toBe(!interrupt);
    interrupt = false;
  }
  await run('activate');
  expect([...store.keys()]).toEqual(['test', 'unrelated', ...previous.slice(0, 2), prefix + (now + 4)]);
  expect(store.get(prefix + (now + 4))).toEqual(new Set([old]));
  vi.setSystemTime(now + 5);
  await run('install');
  expect(store.get(prefix + (now + 4))).toEqual(new Set([old]));
});
