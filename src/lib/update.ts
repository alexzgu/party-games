// New versions (e.g. a pack pushed mid-party) download in the background and switch in
// only on the main menu or the Games page, where phones sit between games, so an update never
// reloads the page in the middle of a game. Something on those pages holding unsaved work (the
// Games page's category editor) holds an update back while it is open (`holdUpdates`).
import { registerSW } from 'virtual:pwa-register';
import { withRefreshDeadline } from './refreshDeadline';
import { onRouteChange, route } from './router.svelte';

const CHECK_EVERY_MS = 60_000;
const CHUNK_RELOAD_KEY = 'hr:chunkReloadAt';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;
const CHUNK_ERR_RE = /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module/i;
let pending = false;
/** How many open things hold an update back. */
let holds = 0;

/** True when `err` looks like a stale lazy-chunk import after a background deploy replaced hashed files. */
export function isChunkError(err: unknown): boolean {
  const msg = typeof err === 'string' ? err : (err as { message?: unknown })?.message;
  return typeof msg === 'string' && CHUNK_ERR_RE.test(msg);
}

/** Reloads once (with a short session cooldown so an offline failure can never loop). */
export function reloadForChunk(): boolean {
  const now = Date.now();
  try {
    const last = Number(globalThis.sessionStorage?.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (Number.isFinite(last) && now - last < CHUNK_RELOAD_COOLDOWN_MS) return false;
    globalThis.sessionStorage?.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch { /* private mode or unavailable sessionStorage */ }
  location.reload();
  return true;
}

/** The main menu or the Games page. */
export function onMenu(path: string): boolean {
  return path === '/' || path === '' || path === '/games';
}

function reloadIfIdle(): void {
  if (!pending || holds || !onMenu(route.path)) return;
  pending = false;
  location.reload();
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
    if (route.path === '/settings') location.reload();
    else reloadIfIdle();
  }).finally(() => {
    if (manualRefresh === attempt) manualRefresh = undefined;
  });
  return manualRefresh = attempt;
}

export function startUpdates(): void {
  registerSW({
    immediate: true,
    onNeedReload() {
      pending = true;
      reloadIfIdle();
    },
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, CHECK_EVERY_MS);
    },
  });
  onRouteChange(reloadIfIdle);
  addEventListener('vite:preloadError', (e) => {
    if (navigator.onLine && reloadForChunk()) (e as Event).preventDefault?.();
  });
}
