// Hash routing: works from any host or subpath (GitHub Pages, a laptop, a file) with no server rules.
import { tick } from 'svelte';
import { cleanKept, readKept, restoreKept } from './keepScroll';

export type Route = { path: string; params: URLSearchParams };

function parse(): Route {
  const hash = (typeof location === 'undefined' ? '' : location.hash.replace(/^#/, '')) || '/';
  const [path, query = ''] = hash.split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

export const route = $state<Route>(parse());

/**
 * Each history entry carries its own state: `depth`, the in-app steps behind it, so it stays
 * right after the browser's or Android's back gesture and after a reload, and Back never leaves
 * the app when a page was opened directly; `y`, how far the page was scrolled when it was left,
 * and `parts`, how far each part scrolling on its own was (keepScroll.ts).
 */
type EntryState = { depth?: unknown; y?: unknown; parts?: unknown };
const entry = (): EntryState => (typeof history === 'undefined' ? {} : ((history.state as EntryState | null) ?? {}));
const stepsHere = (): number => {
  const d = entry().depth;
  return typeof d === 'number' && d >= 0 ? d : 0;
};
let depth = stepsHere();

// The app places the page itself: a new screen starts at the top, a return restores its scroll.
if (typeof history !== 'undefined' && 'scrollRestoration' in history) history.scrollRestoration = 'manual';

export function blurActiveInput(): void {
  if (typeof document === 'undefined') return;
  const active = document.activeElement;
  if (typeof HTMLElement !== 'undefined' && active instanceof HTMLElement && active !== document.body) active.blur();
  try {
    globalThis.getSelection?.()?.removeAllRanges?.();
  } catch {
    // Selection can be unavailable when the page is losing focus.
  }
}

// replaceState never fires hashchange. Track path transitions and notify after both kinds of navigation.
const listeners = new Set<(path: string) => void>();
let routeChangedAt = -Infinity;

/** Timestamp (`performance.now()`) of the last path change across hashchange, `go`, `back`, `backHome`, and `swap`. */
export function lastRouteAt(): number {
  return routeChangedAt;
}

export function onRouteChange(listener: (path: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function syncRoute(): void {
  const next = parse();
  if (next.path !== route.path) {
    routeChangedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    blurActiveInput();
  }
  route.path = next.path;
  route.params = next.params;
  for (const listener of listeners) listener(route.path);
}

function sync(): void {
  syncRoute();
  const y = entry().y;
  const to = typeof y === 'number' ? y : 0;
  const kept = cleanKept(entry().parts);
  const place = () => {
    if (typeof scrollTo === 'function') scrollTo(0, to);
    if (typeof document !== 'undefined') restoreKept(kept);
  };
  void tick().then(() => {
    place();
    if ((to > 0 || Object.keys(kept).length) && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(place); // a game page may render a moment later
    }
  });
}

if (typeof addEventListener === 'function') {
  addEventListener('hashchange', () => {
    depth = stepsHere();
    sync();
  });
}

/** Where `backHome` is walking to, settled when the walk lands. */
let homing = false;
if (typeof addEventListener === 'function') {
  addEventListener('popstate', () => {
    if (!homing) return;
    homing = false;
    depth = stepsHere();
    if (parse().path !== '/') go('/', true); // the app was opened on a game's own address
  });
}

export function go(path: string, replace = false): void {
  const url = '#' + path;
  if (replace) {
    history.replaceState({ depth }, '', url);
    sync();
  } else if (location.hash !== url) {
    history.replaceState({ ...entry(), depth, y: scrollY, parts: typeof document !== 'undefined' ? readKept() : {} }, ''); // remembered for Back
    location.hash = path; // a new entry; hashchange updates the route
    history.replaceState({ depth: ++depth }, '', url);
  }
}

/**
 * Changes the address of this history entry in place, keeping its state, without moving the page:
 * a search or a tab on screen that Back and a reload should find, but that is no step of its own.
 */
export function swap(path: string): void {
  history.replaceState(entry(), '', '#' + path);
  syncRoute();
}

/**
 * Returns to the page before this one, the way it was reached: a screen left with `go` instead
 * would sit on top of the one it came from, and Back there would return to it in a loop.
 * `steps`: how many entries to leave at once (a layer with its own steps closing whole); with
 * fewer steps behind, `fallback` replaces this entry.
 */
export function back(fallback = '/', steps = 1): void {
  if (depth >= steps) {
    depth -= steps;
    history.go(-steps);
  } else go(fallback, true);
}

/**
 * Leaves for the main menu by walking back through every in-app step, so the menu never sits on
 * top of a game (where Back would return into it) and Back from the menu leaves the app.
 */
export function backHome(): void {
  if (depth === 0) {
    go('/', true);
    return;
  }
  homing = true;
  const steps = depth;
  depth = 0;
  history.go(-steps);
}
