/// <reference lib="webworker" />
import { cacheNames, clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, createHandlerBoundToURL, getCacheKeyForURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { eachLimited } from './lib/pool';
import { withRefreshDeadline } from './lib/refreshDeadline';
import { RETAINED_PREFIX, orphanKeys, retainedNewestFirst, retainedToDelete } from './lib/swRetain';

declare const self: ServiceWorkerGlobalScope;

// Vite also adds the web manifest without a digest. The glob already includes it.
const manifest = self.__WB_MANIFEST.filter((entry) => typeof entry !== 'string').filter((entry) => entry.integrity);
void self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(manifest);

const assetsBase = () => new URL('assets/', self.registration.scope).href;

// A page still running the previous release may lazy-load a hashed chunk this release dropped.
// Before Workbox removes those stale entries on activate, copy them to a retained cache (its name
// must not contain "-precache-", or cleanupOutdatedCaches would delete it).
async function retainOrphans(): Promise<void> {
  const precache = await caches.open(cacheNames.precache);
  const cached = (await precache.keys()).map((request) => request.url);
  const expected = new Set<string>();
  for (const entry of manifest as (string | { url: string })[]) {
    const key = getCacheKeyForURL(typeof entry === 'string' ? entry : entry.url);
    if (key) expected.add(key);
  }
  const orphans = orphanKeys(cached, expected, assetsBase());
  if (!orphans.length) return;
  const retained = await caches.open(`${RETAINED_PREFIX}${Date.now()}`);
  await Promise.all(orphans.map(async (url) => {
    const response = await precache.match(url);
    if (response) await retained.put(url, response);
  }));
}
// Copying old chunks is best effort: it must never fail the install.
self.addEventListener('install', (event) => event.waitUntil(retainOrphans().catch(() => {})));

async function pruneRetained(): Promise<void> {
  const doomed = retainedToDelete(await caches.keys(), Date.now());
  await Promise.all(doomed.map((name) => caches.delete(name)));
}
self.addEventListener('activate', (event) => event.waitUntil(pruneRetained().catch(() => {})));

// Registered after precacheAndRoute, so this only sees asset requests the current release
// does not precache.
registerRoute(
  ({ request, url }) => request.method === 'GET' && url.origin === self.location.origin && url.href.startsWith(assetsBase()),
  async ({ request }) => {
    for (const name of retainedNewestFirst(await caches.keys())) {
      const hit = await (await caches.open(name)).match(request, { ignoreSearch: true });
      if (hit) return hit;
    }
    return fetch(request);
  },
);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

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
