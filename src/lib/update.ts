// New versions (e.g. a pack pushed mid-party) download in the background; the player decides when to
// switch. Once one is ready the app asks, only on the main menu or the Games page, where phones sit
// between games, never over another popup or while something there holds unsaved work (`holdUpdates`),
// and once per version. "Not now", or the asking turned off in Settings, stays on this version, also
// after the app is closed: the service worker keeps its page (sw.ts, KEPT) until `updateNow` drops it.
import { registerSW } from 'virtual:pwa-register';
import { withRefreshDeadline } from './refreshDeadline';
import { onRouteChange, route } from './router.svelte';
import { settings } from './settings.svelte';
import { load, save } from './storage';
import { KEPT } from './swRetain';
import { updates } from './updates.svelte';
import { readVersion, thisVersion, versionId } from './version';

const CHECK_EVERY_MS = 60_000;
const CHUNK_RELOAD_KEY = 'hr:chunkReloadAt';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_ERR_RE = /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module/i;
const SKIPPED = 'update:skipped';
/** "Refresh app" is done and the page still has to reload. */
let pending = false;
/** How many open things hold an update back. */
let holds = 0;

/** True when `err` looks like a stale lazy-chunk import after a background deploy replaced hashed files. */
export function isChunkError(err: unknown): boolean {
  const msg = typeof err === 'string' ? err : (err as { message?: unknown })?.message;
  return typeof msg === 'string' && CHUNK_ERR_RE.test(msg);
}

/** Reloads into the newest version downloaded. */
function reloadNewest(): Promise<void> | void {
  if (!globalThis.caches) { location.reload(); return; }
  return caches.delete(KEPT).then(() => {}, () => {}).then(() => location.reload());
}

/** Switches to the new version now. */
export const updateNow = (): void => void reloadNewest();

/** "Not now": no more asking until there is another version. */
export function skipUpdate(): void {
  if (updates.next) save(SKIPPED, versionId(updates.next));
  updates.asking = false;
}

/** Asks about the new version if this is a good moment. */
function offer(): void {
  if (!updates.next || holds || !onMenu(route.path) || !settings.updatePrompt || load<string>(SKIPPED, '') === versionId(updates.next)) { updates.asking = false; return; }
  if (updates.asking) return;
  const at = document.activeElement;
  if (document.querySelector('[role="dialog"]') || (at instanceof HTMLElement && at.matches('input, textarea'))) return;
  updates.asking = true;
}

/** Compares this page with the newest version downloaded. */
async function look(): Promise<void> {
  const mine = thisVersion();
  if (!mine || !navigator.serviceWorker?.controller) return;
  try {
    const next = readVersion(await (await fetch('version.json')).json());
    if (!next || versionId(next) === versionId(mine)) return;
    updates.next = next;
    offer();
  } catch { /* the next look */ }
}

/** Reloads once (with a short session cooldown so an offline failure can never loop). */
export function reloadForChunk(): boolean {
  const now = Date.now();
  try {
    const last = Number(globalThis.sessionStorage?.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (Number.isFinite(last) && now - last < CHUNK_RELOAD_COOLDOWN_MS) return false;
    globalThis.sessionStorage?.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch { /* private mode or unavailable sessionStorage */ }
  void reloadNewest();
  return true;
}

/** The main menu or the Games page. */
export function onMenu(path: string): boolean {
  return path === '/' || path === '' || path === '/games';
}

function reloadIfIdle(): void {
  if (!pending || holds || !onMenu(route.path)) return;
  pending = false;
  void reloadNewest();
}

/** Holds a waiting update back until the returned release is called (later calls do nothing). */
export function holdUpdates(): () => void {
  holds++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    holds--;
    reloadIfIdle();
    offer();
  };
}

function waitForActivation(worker: ServiceWorker, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    function finish(ok: boolean) {
      signal.removeEventListener('abort', cancel);
      worker.removeEventListener('statechange', check);
      if (ok) resolve();
      else reject(new Error('The app update did not finish'));
    }
    function check() {
      if (worker.state === 'activated') finish(true);
      if (worker.state === 'redundant') finish(false);
    }
    function cancel() { finish(false); }
    signal.addEventListener('abort', cancel);
    worker.addEventListener('statechange', check);
    check();
  });
}

function refreshFrom(worker: ServiceWorker, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    function finish(ok: boolean) {
      signal.removeEventListener('abort', cancel);
      port1.onmessage = null;
      port1.onmessageerror = null;
      port1.close();
      port2.close();
      if (ok) resolve();
      else reject(new Error('The app cache could not be refreshed'));
    }
    function cancel() { finish(false); }
    signal.addEventListener('abort', cancel);
    port1.onmessage = (event) => finish(event.data === true);
    port1.onmessageerror = cancel;
    try {
      worker.postMessage('refresh-app-cache', [port2]);
    } catch {
      finish(false);
    }
  });
}

export const canRefreshApp = import.meta.env.PROD && 'serviceWorker' in navigator;

let manualRefresh: Promise<void> | undefined;

export function refreshApp(): Promise<void> {
  if (manualRefresh) return manualRefresh;
  const attempt = withRefreshDeadline(95_000, async (signal, check) => {
    const reg = await navigator.serviceWorker.getRegistration();
    check();
    if (!reg) throw new Error('The app cache is still getting ready');
    await reg.update();
    check();
    const worker = reg.installing ?? reg.waiting ?? reg.active;
    if (!worker) throw new Error('The app cache is still getting ready');
    await waitForActivation(worker, signal);
    check();
    await refreshFrom(worker, signal);
    check();
    pending = true;
    if (route.path === '/settings') await reloadNewest();
    else reloadIfIdle();
  }).finally(() => {
    if (manualRefresh === attempt) manualRefresh = undefined;
  });
  return manualRefresh = attempt;
}

export function startUpdates(): void {
  registerSW({
    immediate: true,
    // Keeps the plugin from reloading the page by itself.
    onNeedReload() { void look(); },
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, CHECK_EVERY_MS);
    },
  });
  navigator.serviceWorker?.addEventListener('controllerchange', () => void look());
  void look();
  onRouteChange(() => { reloadIfIdle(); offer(); });
  // It was a bad moment (a popup open, someone typing): try again a little later.
  setInterval(offer, 5_000);
  addEventListener('vite:preloadError', (e) => {
    if (navigator.onLine && reloadForChunk()) (e as Event).preventDefault?.();
  });
}
