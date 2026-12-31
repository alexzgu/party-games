import { afterEach, describe, expect, it, vi } from 'vitest';

class FakeChannel {
  static last: FakeChannel[] = [];
  port1 = {
    onmessage: null as ((event: { data: unknown }) => void) | null,
    onmessageerror: null as (() => void) | null,
    close: vi.fn(),
  };
  port2 = { close: vi.fn() };
  constructor() { FakeChannel.last.push(this); }
}

function setupWorker(active: { postMessage: ReturnType<typeof vi.fn> } | null = { postMessage: vi.fn() }) {
  FakeChannel.last = [];
  const swTarget = new EventTarget();
  const sw = Object.assign(swTarget, {
    controller: active,
    getRegistration: vi.fn(async () => (active ? { active } : undefined)),
  });
  vi.stubGlobal('navigator', { serviceWorker: sw });
  vi.stubGlobal('MessageChannel', FakeChannel);
  return { sw, active };
}

describe('offline helpers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('degrades gracefully when serviceWorker is unsupported or absent', async () => {
    vi.stubGlobal('navigator', {});
    const { offlineStatus, downloadAllOffline } = await import('./offline');
    expect(await offlineStatus()).toBeNull();
    await expect(downloadAllOffline()).rejects.toThrow('not ready');
  });

  it('returns cached/total counts from offlineStatus and null on error', async () => {
    const { active } = setupWorker();
    const { offlineStatus } = await import('./offline');

    const pending = offlineStatus();
    await vi.waitFor(() => expect(active!.postMessage).toHaveBeenCalledTimes(1));
    expect(active!.postMessage).toHaveBeenCalledWith({ type: 'OFFLINE_STATUS' }, [FakeChannel.last[0].port2]);
    FakeChannel.last[0].port1.onmessage?.({ data: { ok: true, cached: 12, total: 280 } });
    expect(await pending).toEqual({ cached: 12, total: 280 });

    const failing = offlineStatus();
    await vi.waitFor(() => expect(active!.postMessage).toHaveBeenCalledTimes(2));
    FakeChannel.last[1].port1.onmessage?.({ data: { ok: false, error: 'offline' } });
    expect(await failing).toBeNull();
  });

  it('downloads all offline assets with live progress and deduplicates concurrent callers', async () => {
    const { sw, active } = setupWorker();
    const removeSpy = vi.spyOn(sw, 'removeEventListener');
    const { downloadAllOffline } = await import('./offline');

    const p1: { done: number; total: number }[] = [];
    const p2: { done: number; total: number }[] = [];
    const first = downloadAllOffline((p) => p1.push(p));
    const second = downloadAllOffline((p) => p2.push(p));

    await vi.waitFor(() => expect(active!.postMessage).toHaveBeenCalledTimes(1));
    expect(active!.postMessage).toHaveBeenCalledWith({ type: 'CACHE_ALL_OFFLINE' }, [FakeChannel.last[0].port2]);

    sw.dispatchEvent(Object.assign(new Event('message'), { data: { type: 'OFFLINE_PROGRESS', done: 50, total: 200 } }));
    sw.dispatchEvent(Object.assign(new Event('message'), { data: { type: 'OTHER', done: 99, total: 200 } }));
    expect(p1).toEqual([{ done: 50, total: 200 }]);
    expect(p2).toEqual([{ done: 50, total: 200 }]);

    FakeChannel.last[0].port1.onmessage?.({ data: { ok: true, cached: 200, total: 200 } });
    expect(await first).toEqual({ cached: 200, total: 200 });
    expect(await second).toEqual({ cached: 200, total: 200 });
    expect(removeSpy).toHaveBeenCalledWith('message', expect.any(Function));
    expect(FakeChannel.last[0].port1.close).toHaveBeenCalledTimes(1);
    expect(FakeChannel.last[0].port2.close).toHaveBeenCalledTimes(1);
  });

  it('surfaces worker failure messages and bounds downloads to the 95s deadline', async () => {
    vi.useFakeTimers();
    const { active } = setupWorker();
    const { downloadAllOffline } = await import('./offline');

    const failed = downloadAllOffline();
    await vi.advanceTimersByTimeAsync(0);
    FakeChannel.last[0].port1.onmessage?.({ data: { ok: false, error: 'Network error' } });
    await expect(failed).rejects.toThrow('Network error');

    const timedOut = downloadAllOffline();
    const rejection = expect(timedOut).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(95_000);
    await rejection;
    expect(FakeChannel.last[1].port1.close).toHaveBeenCalledTimes(1);
    expect(FakeChannel.last[1].port2.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
