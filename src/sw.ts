/// <reference lib="webworker" />
import { cacheNames, clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, getCacheKeyForURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { eachLimited } from './lib/pool';
import { withRefreshDeadline } from './lib/refreshDeadline';
import { KEPT, RETAINED_PREFIX, orphanKeys, retainedNewestFirst, retainedToDelete } from './lib/swRetain';

declare const self: ServiceWorkerGlobalScope;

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
  let timestamp = Date.now();
  while (names.includes(RETAINED_PREFIX + timestamp)) timestamp++;
  const name = RETAINED_PREFIX + timestamp;
  const retained = await caches.open(name);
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
  const kept = await caches.open(KEPT);
  await kept.put(keptList(), new Response(JSON.stringify(cached.filter((url) => url.startsWith(assetsBase())))));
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

async function pruneRetained(): Promise<void> {
  const names = await caches.keys();
  for (const name of await pendingCopies(names)) await (await caches.open(name)).delete(pendingKey());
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

// Registered after precacheAndRoute, so this only sees asset requests the current release
// does not precache.
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin && url.href.startsWith(assetsBase()),
  async ({ request }) => {
    for (const name of retainedNewestFirst(await caches.keys())) {
      const hit = await caches.match(request, { cacheName: name, ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
    }
    return fetch(request);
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

self.addEventListener('message', (event) => {
  if (event.data !== 'refresh-app-cache' || !event.ports[0]) return;
  const port = event.ports[0];
  event.waitUntil(refreshCache()
    .then(() => port.postMessage(true), () => port.postMessage(false))
    .finally(() => port.close()));
});
