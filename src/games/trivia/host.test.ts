import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as L from './logic';
import { view } from './view';

type Handlers = Record<string, (x?: unknown) => void>;

vi.mock('../../lib/room/net', async (original) => ({
  ...(await original<typeof import('../../lib/room/net')>()),
  makePeer: () => {
    const on: Handlers = {};
    const peer = {
      on_: on,
      open: true,
      destroyed: false,
      disconnected: false,
      destroy: () => { peer.destroyed = true; },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => {
        on[e] = f;
        if (e === 'open') queueMicrotask(() => f());
      },
    };
    return peer;
  },
}));

const locks = vi.hoisted(() => ({ held: new Set<string>() }));
const fakeLocks = {
  request: async (name: string, _opts: unknown, grant: (lock: object | null) => unknown) => {
    if (locks.held.has(name)) return grant(null);
    locks.held.add(name);
    await grant({ name });
    locks.held.delete(name);
  },
};

async function freshHost() {
  vi.resetModules();
  locks.held.clear();
  const [{ host }, store] = await Promise.all([import('./host.svelte'), import('./store')]);
  return { host, store };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
  });
  vi.stubGlobal('navigator', { locks: fakeLocks });
  locks.held.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Smarty Pants host local seat', () => {
  it('starts unseated, seats via joinLocal, and persists localPid in store.loadRoom()', async () => {
    const { host, store } = await freshHost();
    await host.open();

    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(store.loadRoom().localPid).toBeNull();

    expect(host.joinLocal('Alex')).toBeNull();
    const pid = host.localPid;
    expect(pid).toBeTruthy();
    expect(host.online.has(pid!)).toBe(true);
    expect(host.game!.players.find((p) => p.pid === pid)?.name).toBe('Alex');
    expect(host.localView?.phase).toBe('lobby');
    expect(store.loadRoom().localPid).toBe(pid);

    // Calling joinLocal while already seated is a no-op.
    expect(host.joinLocal('Other')).toBeNull();
    expect(host.localPid).toBe(pid);

    host.close();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(store.loadRoom()).toEqual({ game: null, room: '', localPid: null });
  });

  it('submits local answers through HostLink and scores points on reveal', async () => {
    const { host } = await freshHost();
    await host.open();

    expect(host.joinLocal('Alex')).toBeNull();
    expect(host.addBot()).toBeNull();
    const pid = host.localPid!;

    host.start();
    expect(host.game!.phase).toBe('category');
    expect(host.localView?.phase).toBe('category');

    // Advance into the answer phase (past skip debounce).
    vi.advanceTimersByTime(1000);
    host.skip();
    expect(host.game!.phase).toBe('answer');

    // While paused, answerLocal does nothing.
    host.pause();
    const right = host.game!.round!.q.right;
    host.answerLocal(right);
    expect(host.game!.round!.answers[pid]).toBeUndefined();

    // Resume and answer with the right choice.
    host.pause();
    host.answerLocal(right);
    expect(host.game!.round!.answers[pid]?.choice).toBe(right);
    expect(host.localView?.mine).toBe(right);
    // Shared host view never leaks which choice was picked before reveal.
    expect(view(host.game!, Date.now()).mine).toBeUndefined();

    // Advance to reveal and check local score gain.
    vi.advanceTimersByTime(1000);
    host.skip();
    expect(host.game!.phase).toBe('reveal');
    expect(host.localView?.phase).toBe('reveal');
    const gain = host.localView?.result?.gains.find((g) => g.pid === pid);
    expect(gain?.points).toBeGreaterThanOrEqual(L.RIGHT_POINTS);
    expect(host.game!.players.find((p) => p.pid === pid)?.score).toBe(gain!.points);

    host.close();
  });

  it('leaves local seat and reclaims the same seat (and score) on rejoin mid-game', async () => {
    const { host, store } = await freshHost();
    await host.open();

    // Lobby leave drops the seat cleanly.
    expect(host.joinLocal('Alex')).toBeNull();
    host.leaveLocal();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.players).toHaveLength(0);
    expect(store.loadRoom().localPid).toBeNull();

    // Re-join in lobby, add two bots so the game continues when host steps out mid-game.
    expect(host.joinLocal('Alex')).toBeNull();
    const pid = host.localPid!;
    expect(host.addBot()).toBeNull();
    expect(host.addBot()).toBeNull();
    host.start();
    vi.advanceTimersByTime(1000);
    host.skip(); // category -> answer
    const right = host.game!.round!.q.right;
    host.answerLocal(right);
    vi.advanceTimersByTime(1000);
    host.skip(); // answer -> reveal
    const earned = host.game!.players.find((p) => p.pid === pid)!.score;
    expect(earned).toBeGreaterThan(0);

    // Step out mid-game: seat enters `left`, localPid cleared.
    host.leaveLocal();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.left).toContain(pid);
    expect(store.loadRoom().localPid).toBeNull();

    // Rejoining reclaims the exact same pid and keeps earned score.
    expect(host.joinLocal('Alex')).toBeNull();
    expect(host.localPid).toBe(pid);
    expect(host.game!.left).not.toContain(pid);
    expect(host.game!.players.find((p) => p.pid === pid)?.score).toBe(earned);
    expect(host.localView?.players.some((p) => p.pid === pid)).toBe(true);

    host.close();
  });

  it('restores localPid and localView across a host page reload', async () => {
    const first = await freshHost();
    await first.host.open();
    expect(first.host.joinLocal('Alex')).toBeNull();
    expect(first.host.addBot()).toBeNull();
    const pid = first.host.localPid!;
    first.host.start();
    expect(first.store.loadRoom().localPid).toBe(pid);

    // Simulate page reload (without calling close(), just a fresh module instance).
    const reloaded = await freshHost();
    await reloaded.host.open();
    expect(reloaded.host.localPid).toBe(pid);
    expect(reloaded.host.online.has(pid)).toBe(true);
    expect(reloaded.host.localView?.phase).toBe('category');
    expect(reloaded.host.localView?.players.find((p) => p.pid === pid)?.name).toBe('Alex');

    reloaded.host.close();
  });

  it('clears localPid, localView, and lastLocalPid when the local seat is kicked', async () => {
    const { host, store } = await freshHost();
    await host.open();

    expect(host.joinLocal('Alex')).toBeNull();
    const pid = host.localPid!;
    expect(host.addBot()).toBeNull();
    expect(host.addBot()).toBeNull();
    host.start();

    host.kick(pid);
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.kicked).toContain(pid);
    expect(store.loadRoom().localPid).toBeNull();

    // Subsequent joinLocal gets a brand-new pid (cannot reclaim the kicked seat).
    expect(host.joinLocal('NewSeat')).toBeNull();
    expect(host.localPid).toBeTruthy();
    expect(host.localPid).not.toBe(pid);

    host.close();
  });

  it('does not wipe saved room when close() is called before open() completes', async () => {
    const first = await freshHost();
    await first.host.open();
    expect(first.host.joinLocal('Alex')).toBeNull();
    const savedBefore = localStorage.getItem('hr:trivia:host');
    expect(savedBefore).toBeTruthy();

    const second = await freshHost();
    // Call close() before open() has attached a game: saved storage stays untouched.
    second.host.close();
    expect(localStorage.getItem('hr:trivia:host')).toBe(savedBefore);

    first.host.close();
  });
});
