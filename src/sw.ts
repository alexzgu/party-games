/// <reference lib="webworker" />
import { cacheNames, clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, getCacheKeyForURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { eachLimited } from './lib/pool';
import { withRefreshDeadline } from './lib/refreshDeadline';
import { KEPT, OFFLINE_MANIFEST, RETAINED_PREFIX, RUNTIME_CACHE, orphanKeys, retainedNewestFirst, retainedToDelete } from './lib/swRetain';

declare const self: ServiceWorkerGlobalScope;

interface OfflineEntry {
  url: string;
  integrity: string;
  size?: number;
}

type OfflineReply =
  | { ok: true; cached: number; total: number }
  | { ok: false; error: string };

// Vite also adds the web manifest without a digest. The glob already includes it.
const manifest = self.__WB_MANIFEST.filter((entry) => typeof entry !== 'string').filter((entry) => entry.integrity);
void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
// Before the precache's own route, which would answer the page's address with the newest one.
registerRoute(new NavigationRoute(async (options) => (await keptPage()) ?? createHandlerBoundToURL('index.html')(options)));
precacheAndRoute(manifest);

const assetsBase = () => new URL('assets/', self.registration.scope).href;

// A failed install never activates. Mark its copy before writing any chunks, so the
// next attempt can discard just that partial generation. Scope the marker to this app.
const pendingKey = () => new URL('.retention-pending', self.registration.scope).href;

async function pendingCopies(names: string[]): Promise<string[]> {
  const pending: string[] = [];
  for (const cacheName of retainedNewestFirst(names)) {
    if (await caches.match(pendingKey(), { cacheName })) pending.push(cacheName);
  }
  return pending;
}

async function openFreshRetained(names: string[]): Promise<Cache> {
  let timestamp = Date.now();
  while (names.includes(RETAINED_PREFIX + timestamp)) timestamp++;
  const name = RETAINED_PREFIX + timestamp;
  names.push(name);
  return caches.open(name);
}

// A page still running the previous release may lazy-load a hashed chunk this release dropped.
// Before Workbox removes those stale entries on activate, copy them to a retained cache (its name
// must not contain "-precache-", or cleanupOutdatedCaches would delete it).
async function retainOrphans(): Promise<void> {
  const names = await caches.keys();
  const precache = await caches.open(cacheNames.precache);
  const cached = (await precache.keys()).map((request) => request.url);
  // If activation itself was interrupted after Workbox cleanup, a marked copy
  // may be the only place left to load a chunk. Only remove redundant copies.
  const available = new Set(cached);
  for (const name of await pendingCopies(names)) {
    const entries = await (await caches.open(name)).keys();
    if (entries.every(({ url }) => url === pendingKey() || available.has(url))) await caches.delete(name);
  }
  const expected = new Set<string>();
  for (const entry of manifest as (string | { url: string })[]) {
    const key = getCacheKeyForURL(typeof entry === 'string' ? entry : entry.url);
    if (key) expected.add(key);
  }
  const orphans = orphanKeys(cached, expected, assetsBase());
  if (!orphans.length) return;
  const retained = await openFreshRetained(names);
  const name = names[names.length - 1];
  try {
    await retained.put(pendingKey(), new Response('pending'));
  } catch {
    await caches.delete(name);
    return;
  }
  await Promise.all(orphans.map(async (url) => {
    const response = await precache.match(url);
    if (response) await retained.put(url, response);
  }));
}
const indexUrl = () => new URL('index.html', self.registration.scope).href;
const keptList = () => new URL('.kept-assets', self.registration.scope).href;
const bare = (url: string) => url.split('?')[0];

// The player decides when to update, so the version they are on has to outlive its worker: its page is
// put aside here, with a list of its assets, and served until the app drops it (update.ts). One from
// before there was a version.json cannot ask, so it is not kept and updates by itself as it always did.
async function keepPage(): Promise<void> {
  if (await caches.has(KEPT)) return;
  const precache = await caches.open(cacheNames.precache);
  const cached = (await precache.keys()).map((request) => request.url);
  const now = new Set((manifest as { url: string }[]).map((entry) => getCacheKeyForURL(entry.url)));
  // The first is the one in use: an update that failed halfway may have left a later one behind it.
  const page = cached.find((url) => bare(url) === indexUrl() && !now.has(url));
  if (!page || !cached.some((url) => bare(url) === new URL('version.json', self.registration.scope).href)) return;
  const response = await precache.match(page);
  if (!response) return;
  // Also preserve runtime-cached on-demand assets (games/packs already opened on the kept version).
  const assetUrls = new Set(cached.filter((url) => url.startsWith(assetsBase())));
  if (await caches.has(RUNTIME_CACHE)) {
    const runtime = await caches.open(RUNTIME_CACHE);
    for (const req of await runtime.keys()) {
      if (req.url.startsWith(assetsBase())) assetUrls.add(req.url);
    }
  }
  const kept = await caches.open(KEPT);
  await kept.put(keptList(), new Response(JSON.stringify([...assetUrls])));
  await kept.put(indexUrl(), response);
}

/** The kept page, as long as what it starts with is still here; otherwise it is dropped for the newest. */
async function keptPage(): Promise<Response | undefined> {
  try {
    if (!(await caches.has(KEPT))) return;
    const page = await caches.match(indexUrl(), { cacheName: KEPT });
    if (page) {
      const files = [...(await page.clone().text()).matchAll(/(?:src|href)="(?:\.\/)?(assets\/[^"]+)"/g)].map((m) => new URL(m[1], self.registration.scope).href);
      const found = await Promise.all(files.map((url) => caches.match(url, { ignoreSearch: true, ignoreVary: true })));
      if (files.length && found.every(Boolean)) return page;
    }
    await caches.delete(KEPT);
  } catch { /* the newest page, then */ }
}

// Copying old chunks is best effort: it must never fail the install.
self.addEventListener('install', (event) => event.waitUntil(Promise.all([retainOrphans().catch(() => {}), keepPage().catch(() => {})])));

async function readOfflineManifest(signal?: AbortSignal): Promise<OfflineEntry[]> {
  const url = new URL(OFFLINE_MANIFEST, self.registration.scope);
  const key = getCacheKeyForURL(OFFLINE_MANIFEST);
  const precache = await caches.open(cacheNames.precache);
  const cached = (key ? await precache.match(key) : undefined) ?? (await precache.match(url, { ignoreSearch: true }));
  if (cached) return (await cached.json()) as OfflineEntry[];
  const res = await fetch(url, { cache: 'no-cache', signal });
  if (!res.ok) throw new Error('Could not read the offline manifest');
  return (await res.json()) as OfflineEntry[];
}

/**
 * Moves runtime-cached chunks that no longer belong to the active release into a retained cache
 * so open tabs and kept versions still find them while `RUNTIME_CACHE` stays bounded to this release.
 */
async function retainStaleRuntime(names: string[]): Promise<void> {
  if (!names.includes(RUNTIME_CACHE)) return;
  let entries: OfflineEntry[];
  try {
    const key = getCacheKeyForURL(OFFLINE_MANIFEST);
    const precache = await caches.open(cacheNames.precache);
    const hit = key ? await precache.match(key) : undefined;
    if (!hit) return;
    entries = (await hit.json()) as OfflineEntry[];
  } catch {
    return;
  }
  const expected = new Set<string>();
  for (const entry of manifest) expected.add(bare(new URL(entry.url, self.registration.scope).href));
  for (const entry of entries) expected.add(bare(new URL(entry.url, self.registration.scope).href));
  const runtime = await caches.open(RUNTIME_CACHE);
  const runtimeUrls = (await runtime.keys()).map((request) => request.url);
  const stale = orphanKeys(runtimeUrls, expected, assetsBase());
  if (!stale.length) return;
  const retained = await openFreshRetained(names);
  await Promise.all(stale.map(async (url) => {
    const res = await runtime.match(url);
    if (res) {
      await retained.put(url, res);
      await runtime.delete(url);
    }
  }));
}

async function pruneRetained(): Promise<void> {
  const names = await caches.keys();
  for (const name of await pendingCopies(names)) await (await caches.open(name)).delete(pendingKey());
  await retainStaleRuntime(names).catch(() => {});
  const doomed = retainedToDelete(names, Date.now());
  const list = names.includes(KEPT) ? await caches.match(keptList(), { cacheName: KEPT }) : undefined;
  const needed = new Set<string>(list ? await list.json() : []);
  await Promise.all(doomed.map(async (name) => {
    // What the kept version still needs stays, however old.
    const cache = await caches.open(name);
    const urls = (await cache.keys()).map((request) => request.url);
    if (!urls.some((url) => needed.has(url))) await caches.delete(name);
    else await Promise.all(urls.filter((url) => !needed.has(url)).map((url) => cache.delete(url)));
  }));
}
self.addEventListener('activate', (event) => event.waitUntil(pruneRetained().catch(() => {})));

// Registered after precacheAndRoute, so this handles on-demand game/pack chunks and
// retained chunks from previous releases: Runtime (CacheFirst) -> Retained -> Network (+ cache).
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin && url.href.startsWith(assetsBase()),
  async ({ request }) => {
    const runtime = await caches.open(RUNTIME_CACHE);
    const cached = await runtime.match(request, { ignoreSearch: true, ignoreVary: true });
    if (cached) return cached;
    for (const name of retainedNewestFirst(await caches.keys())) {
      const hit = await caches.match(request, { cacheName: name, ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
    }
    const response = await fetch(request);
    if (response.ok) {
      await runtime.put(request, response.clone()).catch(() => {});
    }
    return response;
  },
);

let refreshing: Promise<void> | undefined;
function refreshCache(): Promise<void> {
  if (refreshing) return refreshing;
  const attempt = withRefreshDeadline(90_000, async (signal, check) => {
    const cache = await caches.open(cacheNames.precache);
    check();
    // A few at a time rather than every file at once, so a slow phone connection is not flooded.
    await eachLimited(manifest, 6, async (entry) => {
      check();
      const key = getCacheKeyForURL(entry.url)!;
      // The digest prevents a deploy during refresh from mixing files from two releases.
      const response = await fetch(new URL(entry.url, self.registration.scope), {
        cache: 'reload',
        integrity: entry.integrity,
        signal,
      });
      check();
      if (!response.ok) throw new Error('Could not refresh the app cache');
      await cache.put(key, response);
      check();
    });
    check();
  }).finally(() => {
    if (refreshing === attempt) refreshing = undefined;
  });
  return refreshing = attempt;
}

async function postOfflineProgress(done: number, total: number): Promise<void> {
  const clients = await self.clients.matchAll({ type: 'window' });
  for (const client of clients) client.postMessage({ type: 'OFFLINE_PROGRESS', done, total });
}

async function getOfflineStatus(): Promise<{ cached: number; total: number }> {
  const entries = await readOfflineManifest();
  const precache = await caches.open(cacheNames.precache);
  const have = new Set<string>();
  for (const req of await precache.keys()) have.add(bare(req.url));
  if (await caches.has(RUNTIME_CACHE)) {
    const runtime = await caches.open(RUNTIME_CACHE);
    for (const req of await runtime.keys()) have.add(bare(req.url));
  }
  let cached = 0;
  for (const entry of entries) {
    if (have.has(bare(new URL(entry.url, self.registration.scope).href))) cached++;
  }
  return { cached, total: entries.length };
}

let cachingAll: Promise<OfflineReply> | undefined;
function cacheAllOffline(): Promise<OfflineReply> {
  if (cachingAll) return cachingAll;
  const attempt = withRefreshDeadline(90_000, async (signal, check): Promise<OfflineReply> => {
    const entries = await readOfflineManifest(signal);
    check();
    const precache = await caches.open(cacheNames.precache);
    const runtime = await caches.open(RUNTIME_CACHE);
    const have = new Set<string>();
    for (const req of await precache.keys()) have.add(bare(req.url));
    for (const req of await runtime.keys()) have.add(bare(req.url));
    const missing = entries.filter((entry) => !have.has(bare(new URL(entry.url, self.registration.scope).href)));
    const total = entries.length;
    let done = total - missing.length;
    await postOfflineProgress(done, total);
    if (missing.length) {
      await eachLimited(missing, 6, async (entry) => {
        check();
        const target = new URL(entry.url, self.registration.scope);
        const response = await fetch(target, { integrity: entry.integrity, signal });
        check();
        if (!response.ok) throw new Error(`Could not download ${entry.url}`);
        await runtime.put(target, response);
        check();
        done++;
        if (done === total || total <= 20 || done % 4 === 0) void postOfflineProgress(done, total);
      });
    }
    check();
    await postOfflineProgress(done, total);
    return { ok: true, cached: done, total };
  }).catch((err): OfflineReply => ({
    ok: false,
    error: err instanceof Error ? err.message : 'Could not download games for offline use',
  })).finally(() => {
    if (cachingAll === attempt) cachingAll = undefined;
  });
  return cachingAll = attempt;
}

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (!port) return;
  if (event.data === 'refresh-app-cache') {
    event.waitUntil(refreshCache()
      .then(() => port.postMessage(true), () => port.postMessage(false))
      .finally(() => port.close()));
    return;
  }
  const type = typeof event.data === 'object' && event.data !== null ? (event.data as { type?: unknown }).type : undefined;
  if (type === 'OFFLINE_STATUS') {
    event.waitUntil(getOfflineStatus()
      .then((res) => port.postMessage({ ok: true, ...res }), (err) => port.postMessage({ ok: false, error: err instanceof Error ? err.message : 'Status check failed' }))
      .finally(() => port.close()));
    return;
  }
  if (type === 'CACHE_ALL_OFFLINE') {
    event.waitUntil(cacheAllOffline()
      .then((res) => port.postMessage(res))
      .finally(() => port.close()));
  }
});
