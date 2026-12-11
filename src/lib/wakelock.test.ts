import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = () => void;

/** A page with a Screen Wake Lock whose next requests can be made to fail. */
function fakePage() {
  const listeners = new Map<string, Set<Listener>>();
  const locks: FakeLock[] = [];
  const page = {
    failNext: 0,
    requests: 0,
    locks,
    document: {
      visibilityState: 'visible' as 'visible' | 'hidden',
      addEventListener: (e: string, f: Listener) => {
        if (!listeners.has(e)) listeners.set(e, new Set());
        listeners.get(e)!.add(f);
      },
      removeEventListener: (e: string, f: Listener) => { listeners.get(e)?.delete(f); },
    },
    navigator: {
      wakeLock: {
        request: async () => {
          page.requests++;
          if (page.failNext > 0) { page.failNext--; throw new Error('NotAllowedError'); }
          const lock = new FakeLock();
          locks.push(lock);
          return lock;
        },
      },
    },
    count: (e: string) => listeners.get(e)?.size ?? 0,
    fire: (e: string) => { for (const f of [...(listeners.get(e) ?? [])]) f(); },
    held: () => locks.filter((l) => !l.released).length,
  };
  return page;
}

class FakeLock {
  released = false;
  private onRelease: Listener[] = [];
  addEventListener(_e: 'release', f: Listener) { this.onRelease.push(f); }
  async release() {
    if (this.released) return;
    this.released = true;
    for (const f of this.onRelease) f();
  }
}

let page: ReturnType<typeof fakePage>;
let wl: typeof import('./wakelock');

const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(async () => {
  page = fakePage();
  vi.stubGlobal('document', page.document);
  vi.stubGlobal('navigator', page.navigator);
  vi.resetModules();
  wl = await import('./wakelock');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('keepAwake (the shared switch)', () => {
  it('takes the lock when switched on and gives it back when switched off', async () => {
    wl.keepAwake(true);
    await settle();
    expect(page.held()).toBe(1);
    wl.keepAwake(true); // again: still one lock, no second request
    await settle();
    expect(page.requests).toBe(1);
    wl.keepAwake(false);
    await settle();
    expect(page.held()).toBe(0);
  });

  it('is not counted: two ons and one off leave it off', async () => {
    wl.keepAwake(true);
    wl.keepAwake(true);
    wl.keepAwake(false);
    await settle();
    expect(page.held()).toBe(0);
  });

  it('releases a lock that arrives after the game already switched it off', async () => {
    wl.keepAwake(true);
    wl.keepAwake(false);
    await settle();
    expect(page.requests).toBe(1);
    expect(page.held()).toBe(0);
  });

  it('asks again when the page is shown after being hidden', async () => {
    wl.keepAwake(true);
    await settle();
    page.document.visibilityState = 'hidden';
    await page.locks[0].release(); // the browser drops it with the tab hidden
    page.fire('visibilitychange');
    await settle();
    expect(page.held()).toBe(0);
    page.document.visibilityState = 'visible';
    page.fire('visibilitychange');
    await settle();
    expect(page.held()).toBe(1);
  });
});

describe('pending wake lock requests', () => {
  it('discards a lock that arrives while the page is hidden', async () => {
    wl.holdAwake();
    page.document.visibilityState = 'hidden';
    page.fire('visibilitychange');
    await settle();
    expect(page.held()).toBe(0);

    page.document.visibilityState = 'visible';
    page.fire('visibilitychange');
    await settle();
    expect(page.held()).toBe(1);
  });

  it('retries after a visibility return while a released lock is still pending', async () => {
    wl.holdAwake();
    page.document.visibilityState = 'hidden';
    page.fire('visibilitychange');
    void page.locks[0].release();
    page.document.visibilityState = 'visible';
    page.fire('visibilitychange');
    expect(page.requests).toBe(1);

    await settle();
    await settle();
    expect(page.requests).toBe(2);
    expect(page.held()).toBe(1);
  });
});

describe('holdAwake (counted holds)', () => {
  it('a screen mounting before the old one unmounts keeps the lock', async () => {
    const oldScreen = wl.holdAwake();
    await settle();
    const newScreen = wl.holdAwake(); // the next route mounts first...
    oldScreen(); // ...then the old one's cleanup runs
    await settle();
    expect(page.held()).toBe(1);
    newScreen();
    await settle();
    expect(page.held()).toBe(0);
  });

  it('releasing twice is harmless and does not take another hold with it', async () => {
    const a = wl.holdAwake();
    const b = wl.holdAwake();
    a();
    a();
    await settle();
    expect(page.held()).toBe(1);
    b();
    await settle();
    expect(page.held()).toBe(0);
  });

  it('the switch turning off does not drop the lock while a hold is held', async () => {
    const hold = wl.holdAwake();
    wl.keepAwake(true);
    wl.keepAwake(false);
    await settle();
    expect(page.held()).toBe(1);
    hold();
    await settle();
    expect(page.held()).toBe(0);
  });
});

describe('retry after a failed request', () => {
  it('tries again on the next tap or key press, then stops listening', async () => {
    page.failNext = 1;
    wl.keepAwake(true);
    await settle();
    expect(page.held()).toBe(0);
    expect(page.count('pointerdown')).toBe(1);
    expect(page.count('keydown')).toBe(1);
    page.fire('pointerdown');
    await settle();
    expect(page.held()).toBe(1);
    expect(page.count('pointerdown')).toBe(0);
    expect(page.count('keydown')).toBe(0);
  });

  it('keeps listening while requests keep failing', async () => {
    page.failNext = 2;
    wl.keepAwake(true);
    await settle();
    page.fire('keydown');
    await settle();
    expect(page.held()).toBe(0);
    expect(page.count('keydown')).toBe(1);
    page.fire('keydown');
    await settle();
    expect(page.held()).toBe(1);
    expect(page.count('keydown')).toBe(0);
  });

  it('stops listening once the lock is no longer wanted', async () => {
    page.failNext = 1;
    const hold = wl.holdAwake();
    await settle();
    expect(page.count('pointerdown')).toBe(1);
    hold();
    expect(page.count('pointerdown')).toBe(0);
    expect(page.count('keydown')).toBe(0);
    expect(page.requests).toBe(1);
  });

  it('a lock the system takes back while the page is on screen is asked for again on the next tap', async () => {
    wl.keepAwake(true);
    await settle();
    await page.locks[0].release(); // e.g. battery saver, page still visible
    expect(page.count('pointerdown')).toBe(1);
    page.fire('pointerdown');
    await settle();
    expect(page.held()).toBe(1);
    expect(page.count('pointerdown')).toBe(0);
  });

  it('without the Wake Lock API, nothing is asked for and nothing listens', async () => {
    vi.stubGlobal('navigator', {});
    wl.keepAwake(true);
    const release = wl.holdAwake();
    await settle();
    expect(page.requests).toBe(0);
    expect(page.count('pointerdown')).toBe(0);
    release();
    wl.keepAwake(false);
  });
});
