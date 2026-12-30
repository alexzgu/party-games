import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostLink } from '../../lib/room/host-link.svelte';
import { newKey, proofOf } from '../../lib/room/seats';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { save } from '../../lib/storage';
import type { View } from './view';
import afterDark from '../../content/rather/after-dark.json';
import { loadRoom } from './store';

type Handlers = Record<string, (x?: unknown) => void>;
vi.mock('../../lib/room/net', async (original) => ({
  ...(await original<typeof import('../../lib/room/net')>()),
  makePeer: () => {
    const on: Handlers = {};
    const peer = {
      on_: on, open: true, destroyed: false, disconnected: false,
      destroy: () => { peer.destroyed = true; },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => { on[e] = f; },
      connect: () => { throw new Error('unused'); },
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

interface End {
  open: boolean;
  on_: Handlers;
  other?: End;
  on(e: string, f: Handlers[string]): void;
  send(m: unknown): void;
  close(): void;
}
function pair(): [End, End] {
  const mk = (): End => {
    const me: End = {
      open: true, on_: {},
      on: (e, f) => { me.on_[e] = f; },
      send: (m) => { if (me.other?.open) me.other.on_.data?.(JSON.parse(JSON.stringify(m))); },
      close: () => {
        if (!me.open) return;
        me.open = false;
        me.on_.close?.();
        me.other?.close();
      },
    };
    return me;
  };
  const [a, b] = [mk(), mk()];
  a.other = b;
  b.other = a;
  return [a, b];
}

function connectPhone(link: HostLink, pid: string, name: string, key?: string) {
  const [near, far] = pair();
  const got: { t: string; [k: string]: unknown }[] = [];
  let held = key;
  near.on('data', (raw) => {
    const m = raw as { t: string; [k: string]: unknown };
    if (m.t === 'ping') return near.send({ t: 'pong' });
    got.push(m);
    if (m.t === 'enrol') { held = newKey(); near.send({ t: 'key', key: held }); }
    if (m.t === 'prove') {
      void proofOf(held, { room: m.room as string, nonce: m.nonce as string, host: '', phone: '' })
        .then((mac) => near.send({ t: 'proof', macs: mac ? [mac] : [] }));
    }
  });
  (link as unknown as { accept(c: unknown): void }).accept(far);
  near.send({ t: 'hello', pid, name, keys: 1, tickets: 1 });
  return { got, conn: near, get key() { return held; },
    view: () => got.filter((m) => m.t === 'view').at(-1)?.v as View | undefined, say: (m: object) => near.send(m) };
}

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

async function freshHost() {
  locks.held.clear();
  vi.resetModules();
  const { host } = await import('./host.svelte');
  return host;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => mem.set(k, v),
    removeItem: (k: string) => mem.delete(k),
  });
  vi.stubGlobal('navigator', { locks: fakeLocks });
  locks.held.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Would You Rather host local seat', () => {
  it('auto-seats the host on open, records voteLocal, and keeps localView updated', async () => {
    const host = await freshHost();
    await host.open();
    await flushMicrotasks();

    expect(host.localPid).toBeTruthy();
    expect(host.game!.players.some((p) => p.pid === host.localPid)).toBe(true);
    expect(host.localView?.phase).toBe('lobby');

    const p2 = connectPhone(host.link, 'p2', 'Sam');
    const p3 = connectPhone(host.link, 'p3', 'Dan');
    host.start();
    await flushMicrotasks();

    expect(host.game!.phase).toBe('vote');
    expect(host.localView?.phase).toBe('vote');
    expect(host.localView?.mine).toBeUndefined();

    // Paused ignores voteLocal.
    host.pause();
    host.voteLocal(0);
    expect(host.game!.round!.votes[host.localPid!]).toBeUndefined();
    host.pause();

    // Local vote is recorded and reflected in localView.
    host.voteLocal(1);
    await flushMicrotasks();
    expect(host.game!.round!.votes[host.localPid!]).toBe(1);
    expect(host.localView?.mine).toBe(1);
    expect(host.localView?.voted).toContain(host.localPid);

    // Remaining players vote -> round reveals automatically.
    const { at, round } = host.game!;
    p2.say({ t: 'vote', at, n: round!.n, side: 1 });
    p3.say({ t: 'vote', at, n: round!.n, side: 0 });
    expect(host.game!.phase).toBe('reveal');
    expect(host.game!.round!.tally!.winner).toBe(1);
    expect(host.game!.players.find((p) => p.pid === host.localPid)!.score).toBe(1);

    host.close();
  });

  it('supports leaveLocal in lobby and mid-game, plus retaking the same seat mid-game', async () => {
    const host = await freshHost();
    await host.open();
    const initialPid = host.localPid!;
    expect(initialPid).toBeTruthy();

    // Leave in lobby removes seat; rejoining creates a fresh local seat.
    host.leaveLocal();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.players).toHaveLength(0);

    expect(host.joinLocal('HostPlayer')).toBeNull();
    const midPid = host.localPid!;
    expect(midPid).toBeTruthy();
    expect(midPid).not.toBe(initialPid);

    connectPhone(host.link, 'p2', 'Sam');
    connectPhone(host.link, 'p3', 'Dan');
    host.start();
    expect(host.game!.phase).toBe('vote');

    // Leave mid-game -> enters left + kicked.
    host.leaveLocal();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.left).toContain(midPid);
    expect(host.game!.kicked).toContain(midPid);

    // Retake seat mid-game -> reuses lastLocalPid and restores seat.
    expect(host.joinLocal('HostPlayer')).toBeNull();
    expect(host.localPid).toBe(midPid);
    expect(host.game!.left).not.toContain(midPid);
    expect(host.game!.kicked).not.toContain(midPid);
    expect(host.game!.players.filter((p) => p.name === 'HostPlayer')).toHaveLength(1);

    host.close();
  });

  it('persists localPid across reloads via store.loadRoom and clears it on leaveLocal', async () => {
    const host1 = await freshHost();
    await host1.open();
    await flushMicrotasks();
    const savedPid = host1.localPid!;

    expect(loadRoom().localPid).toBe(savedPid);
    expect(host1.game).not.toHaveProperty('localPid');
    expect(host1.game).not.toHaveProperty('room');

    // Simulate page reload.
    const host2 = await freshHost();
    await host2.open();
    await flushMicrotasks();
    expect(host2.localPid).toBe(savedPid);
    expect(host2.localView?.phase).toBe('lobby');
    expect(host2.link.pids()).toContain(savedPid);

    // Leave seat and reload -> stays unseated.
    host2.leaveLocal();
    expect(loadRoom().localPid).toBeNull();

    const host3 = await freshHost();
    await host3.open();
    expect(host3.localPid).toBeNull();
    expect(host3.joinLocal('BackAgain')).toBeNull();
    expect(host3.localPid).toBeTruthy();

    host1.close();
    host2.close();
    host3.close();
  });

  it('clears localPid and localView on self-kick and allows room code move while only host is in lobby', async () => {
    const host = await freshHost();
    await host.open();
    await flushMicrotasks();
    const pid = host.localPid!;
    const oldCode = host.game!.code;

    // Lobby with only local host is still vacant for code collision moves.
    (host.link as unknown as { peer: { on_: Handlers } }).peer.on_.error({ type: 'unavailable-id' });
    expect(host.game!.code).not.toBe(oldCode);

    // Self-kick clears localPid, localView, and persisted localPid.
    host.kick(pid);
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(host.game!.kicked).toContain(pid);
    expect(loadRoom().localPid).toBeNull();

    host.close();
  });

  it('aborts open() cleanly when close() runs while link.own() is pending', async () => {
    const host = await freshHost();
    let resolveOwn!: (ok: boolean) => void;
    vi.spyOn(host.link, 'own').mockImplementation(() => new Promise<boolean>((r) => { resolveOwn = r; }));
    const openLinkSpy = vi.spyOn(host.link, 'open');

    const opening = host.open();
    host.close();
    resolveOwn(true);
    await opening;

    expect(openLinkSpy).not.toHaveBeenCalled();
    expect(host.game).toBeNull();
    expect(host.localPid).toBeNull();
    expect(loadRoom().game).toBeNull();
  });
});

describe('Would You Rather room roles', () => {
  it('sends watchers public views and accepts only leader commands through rematch', async () => {
    const host = await freshHost();
    await host.open();
    const watchers = ['w1', 'w2'].map((pid) => connectPhone(host.link, pid, SPECTATOR_JOIN_NAME));
    const sam = connectPhone(host.link, 'sam', 'Sam');
    const dan = connectPhone(host.link, 'dan', 'Dan');
    expect(host.game!.players).toHaveLength(3);
    expect(sam.view()?.hostPid).toBe(host.localPid);
    host.settings({ ...host.game!.settings, packs: ['after-dark'] });
    for (const phone of [sam, ...watchers]) phone.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('lobby');

    host.leaveLocal();
    connectPhone(host.link, 'lee', 'Lee');
    host.settings({ ...host.game!.settings, packs: [] });
    expect(sam.view()?.canStart).toBe(false);
    sam.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('lobby');
    host.settings({ ...host.game!.settings, packs: ['after-dark'] });
    expect(sam.view()?.canStart).toBe(true);
    sam.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('vote');
    expect(host.game!.questions.every((q) => afterDark.prompts.includes(q))).toBe(true);
    const vote = { t: 'vote', at: host.game!.at, n: 1, side: 1 };
    dan.say(vote);
    expect(dan.view()?.mine).toBe(1);
    for (const watcher of watchers) {
      watcher.say(vote);
      watcher.say({ t: 'host', cmd: 'pause' });
      watcher.say({ t: 'host', cmd: 'skip' });
      expect(watcher.view()).toMatchObject({ spectator: true, phase: 'vote', voted: ['dan'], paused: false });
      for (const field of ['mine', 'votes', 'round', 'tally', 'results']) expect(watcher.view()).not.toHaveProperty(field);
    }
    expect(host.game!.round!.votes).toEqual({ dan: 1 });
    sam.say({ t: 'host', cmd: 'skip' });
    expect(watchers[0].view()?.tally?.voters).toEqual([[], ['dan']]);
    for (let step = 1; step < 2 * host.game!.questions.length; step++) {
      vi.advanceTimersByTime(801);
      sam.say({ t: 'host', cmd: 'skip' });
    }
    for (const phone of [dan, ...watchers]) phone.say({ t: 'host', cmd: 'rematch' });
    expect(host.game!.phase).toBe('over');
    sam.say({ t: 'host', cmd: 'rematch' });
    expect(watchers[1].view()).toMatchObject({ phase: 'lobby', spectator: true, hostPid: 'sam' });
    expect(host.game!.players).toHaveLength(3);
    host.close();
  });

  it('transfers control on disconnect and returns it after authenticated seat recovery', async () => {
    const host = await freshHost();
    await host.open();
    host.leaveLocal();
    host.addBot();
    const sam = connectPhone(host.link, 'sam', 'Sam');
    const dan = connectPhone(host.link, 'dan', 'Dan');
    sam.say({ t: 'host', cmd: 'start' });
    expect(dan.view()?.hostPid).toBe('sam');
    sam.conn.close();
    vi.advanceTimersByTime(250);
    expect(dan.view()?.hostPid).toBe('dan');
    dan.say({ t: 'host', cmd: 'pause' });
    expect(dan.view()?.paused).toBe(true);
    const back = connectPhone(host.link, 'sam', 'Sam', sam.key);
    await vi.waitFor(() => expect(back.view()?.hostPid).toBe('sam'));
    expect(dan.view()?.hostPid).toBe('sam');
    dan.say({ t: 'host', cmd: 'pause' });
    expect(back.view()?.paused).toBe(true);
    back.say({ t: 'host', cmd: 'pause' });
    expect(dan.view()?.paused).toBe(false);
    host.close();
  });

  it('opens a legacy save without local-seat metadata and preserves its seats', async () => {
    const host = await freshHost();
    await host.open();
    const legacy = host.game!;
    host.close();
    save('rather:host', legacy);
    const restored = await freshHost();
    await restored.open();
    expect(restored.game!.code).toBe(legacy.code);
    expect(restored.game!.players).toEqual(legacy.players);
    expect(restored.localPid).toBeNull();
    restored.close();
  });

  it('caps spectators at 16 and frees slots when a spectator disconnects', async () => {
    const host = await freshHost();
    await host.open();
    const watchers = Array.from({ length: 16 }, (_, i) => connectPhone(host.link, `w${i}`, SPECTATOR_JOIN_NAME));
    for (const w of watchers) expect(w.got.some((m) => m.t === 'welcome')).toBe(true);

    const overflow = connectPhone(host.link, 'w16', SPECTATOR_JOIN_NAME);
    expect(overflow.got).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'reject', why: 'Too many spectators.' }),
    ]));

    watchers[0].conn.close();
    const replacement = connectPhone(host.link, 'w17', SPECTATOR_JOIN_NAME);
    expect(replacement.got.some((m) => m.t === 'welcome')).toBe(true);
    host.close();
  });

  it('suppresses early-end History when the room was passed on, and logs normally otherwise', async () => {
    const { history } = await import('../../lib/history');
    const playOneRound = async (passed: boolean) => {
      const host = await freshHost();
      await host.open();
      connectPhone(host.link, 'p2', 'Sam');
      connectPhone(host.link, 'p3', 'Dan');
      host.start();
      host.voteLocal(0);
      vi.advanceTimersByTime(801);
      host.skip();
      expect(host.game!.results).toHaveLength(1);
      expect(host.game!.phase).not.toBe('over');
      host.link.passed = passed;
      host.close();
    };

    await playOneRound(true);
    expect(history()).toHaveLength(0);

    await playOneRound(false);
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ game: 'rather', finished: false });
  });
});
