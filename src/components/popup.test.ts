// Unit tests for UI/input primitive helpers: Popup CloseWatcher, Tooltip hold opt-out, and Button tapGuard scoping.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IN_PLACE_GUARD_MS, resolveGuardMs } from './Button.svelte';
import { watchClose, type CloseWatcherLike } from './Popup.svelte';
import { isHoldBlocked } from './Tooltip.svelte';
import { TAP_GUARD_MS } from '../lib/tapGuard';

class FakeCloseWatcher implements CloseWatcherLike {
  static instances: FakeCloseWatcher[] = [];
  listeners: (() => void)[] = [];
  destroyed = false;
  constructor() {
    FakeCloseWatcher.instances.push(this);
  }
  addEventListener(_type: 'close', listener: () => void) {
    this.listeners.push(listener);
  }
  destroy() {
    this.destroyed = true;
  }
  fireClose() {
    for (const l of [...this.listeners]) l();
  }
}

afterEach(() => {
  FakeCloseWatcher.instances = [];
  vi.unstubAllGlobals();
});

describe('Popup CloseWatcher integration (watchClose)', () => {
  it('invokes onclose once when CloseWatcher fires close (Android Back)', () => {
    const onclose = vi.fn();
    const stop = watchClose(onclose, FakeCloseWatcher);
    expect(FakeCloseWatcher.instances).toHaveLength(1);

    FakeCloseWatcher.instances[0].fireClose();
    FakeCloseWatcher.instances[0].fireClose(); // duplicate close event ignored
    expect(onclose).toHaveBeenCalledTimes(1);

    // Teardown after close is a safe no-op.
    stop();
    expect(FakeCloseWatcher.instances[0].destroyed).toBe(false);
  });

  it('destroys the watcher on teardown without calling onclose', () => {
    const onclose = vi.fn();
    const stop = watchClose(onclose, FakeCloseWatcher);
    const w = FakeCloseWatcher.instances[0];

    stop();
    expect(w.destroyed).toBe(true);
    w.fireClose();
    expect(onclose).not.toHaveBeenCalled();
  });

  it('supports nested popups independently with LIFO close order', () => {
    const order: string[] = [];
    const stopOuter = watchClose(() => order.push('outer'), FakeCloseWatcher);
    const stopInner = watchClose(() => order.push('inner'), FakeCloseWatcher);
    expect(FakeCloseWatcher.instances).toHaveLength(2);

    FakeCloseWatcher.instances[1].fireClose();
    stopInner();
    expect(order).toEqual(['inner']);
    expect(FakeCloseWatcher.instances[0].destroyed).toBe(false);

    FakeCloseWatcher.instances[0].fireClose();
    stopOuter();
    expect(order).toEqual(['inner', 'outer']);
  });

  it('falls back safely when CloseWatcher is missing or throws', () => {
    const onclose = vi.fn();
    const stopMissing = watchClose(onclose, null);
    expect(() => stopMissing()).not.toThrow();

    class BrokenWatcher implements CloseWatcherLike {
      constructor() {
        throw new Error('blocked');
      }
      addEventListener() {}
      destroy() {}
    }
    const stopBroken = watchClose(onclose, BrokenWatcher);
    expect(() => stopBroken()).not.toThrow();

    class ThrowDestroyWatcher extends FakeCloseWatcher {
      override destroy() {
        throw new Error('already gone');
      }
    }
    const stopThrow = watchClose(onclose, ThrowDestroyWatcher);
    expect(() => stopThrow()).not.toThrow();
    expect(onclose).not.toHaveBeenCalled();
  });
});

describe('Tooltip touch-hold opt-out (isHoldBlocked)', () => {
  const fakeEl = (matched: string | null) =>
    ({ closest: (sel: string) => (matched && sel.includes(matched) ? ({} as Element) : null) }) as unknown as Element;

  it('blocks touch-hold when element or ancestor matches data-no-hold or data-live', () => {
    expect(isHoldBlocked(fakeEl('data-no-hold'))).toBe(true);
    expect(isHoldBlocked(fakeEl('data-live'))).toBe(true);
  });

  it('allows normal touch-hold on regular buttons and null targets', () => {
    expect(isHoldBlocked(fakeEl(null))).toBe(false);
    expect(isHoldBlocked(null)).toBe(false);
    expect(isHoldBlocked(undefined)).toBe(false);
  });
});

describe('Button route-aware tap guard (resolveGuardMs)', () => {
  it('honors explicit guardMs, guards route transitions, and uses lean in-place guard', () => {
    // Explicit prop always wins.
    expect(resolveGuardMs(0, 0)).toBe(0);
    expect(resolveGuardMs(700, 10_000)).toBe(700);
    expect(resolveGuardMs(500, 10)).toBe(500);

    // Immediately after a route transition: full TAP_GUARD_MS remaining.
    expect(resolveGuardMs(undefined, 0)).toBe(TAP_GUARD_MS);
    expect(resolveGuardMs(undefined, 100)).toBe(TAP_GUARD_MS - 100);

    // Same screen (no recent route transition): lean in-place guard.
    expect(resolveGuardMs(undefined, TAP_GUARD_MS)).toBe(IN_PLACE_GUARD_MS);
    expect(resolveGuardMs(undefined, Infinity)).toBe(IN_PLACE_GUARD_MS);
    expect(IN_PLACE_GUARD_MS).toBeLessThan(TAP_GUARD_MS);
  });

  it('tracks replaceState route transitions (go/back) in router.lastRouteAt() while ignoring query-only swaps', async () => {
    vi.resetModules();
    const loc = { hash: '#/forehead' };
    const events = new EventTarget();
    vi.stubGlobal('location', loc);
    vi.stubGlobal('history', {
      state: null,
      replaceState(_s: unknown, _t: string, url: string) { loc.hash = url; },
      go() {},
    });
    vi.stubGlobal('addEventListener', events.addEventListener.bind(events));
    vi.stubGlobal('scrollTo', vi.fn());

    const router = await import('../lib/router.svelte');
    const seen: string[] = [];
    const off = router.onRouteChange((p) => seen.push(p));
    expect(router.lastRouteAt()).toBe(-Infinity);

    // Direct replaceState navigation via back(fallback) updates lastRouteAt() even without hashchange.
    router.back('/games');
    const afterBack = router.lastRouteAt();
    expect(afterBack).toBeGreaterThanOrEqual(0);
    expect(seen).toEqual(['/games']);

    // Query-only swap on the same path does not bump lastRouteAt().
    router.swap('/games?sort=az');
    expect(router.lastRouteAt()).toBe(afterBack);

    // Path-changing replaceState via go(path, true) updates lastRouteAt().
    vi.spyOn(performance, 'now').mockReturnValue(afterBack + 500);
    router.go('/settings', true);
    expect(router.lastRouteAt()).toBe(afterBack + 500);
    expect(seen.at(-1)).toBe('/settings');
    off();
  });
});
