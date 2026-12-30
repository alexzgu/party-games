import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostLink } from '../../lib/room/host-link.svelte';
import { newKey, proofOf } from '../../lib/room/seats';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { keepGame } from '../../lib/room/saved';
import { view, type View } from './view';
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
  return { got, key: held, view: () => got.filter((m) => m.t === 'view').at(-1)?.v as View | undefined, conn: near, say: (m: object) => near.send(m) };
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

describe('Most Likely To host local seat', () => {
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
    host.voteLocal('p2');
    expect(host.game!.round!.votes[host.localPid!]).toBeUndefined();
    host.pause();

    // Local vote is recorded and reflected in localView.
    host.voteLocal('p2');
    await flushMicrotasks();
    expect(host.game!.round!.votes[host.localPid!]).toBe('p2');
    expect(host.localView?.mine).toBe('p2');
    expect(host.localView?.voted).toContain(host.localPid);

    // Remaining players vote -> round reveals automatically and local host scores +1.
    const { at, round } = host.game!;
    p2.say({ t: 'vote', at, n: round!.n, to: 'p2' });
    p3.say({ t: 'vote', at, n: round!.n, to: 'p3' });
    expect(host.game!.phase).toBe('reveal');
    expect(host.game!.round!.tally!.top).toEqual(['p2']);
    expect(host.game!.scores[host.localPid!]).toBe(1);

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

describe('Most Likely To remote roles', () => {
  it('sends watchers only the public view and ignores their votes and commands', async () => {
    const host = await freshHost();
    await host.open();
    const creator = host.localPid!;
    const watcher = connectPhone(host.link, 'watch', SPECTATOR_JOIN_NAME);
    const second = connectPhone(host.link, 'watch2', SPECTATOR_JOIN_NAME);
    const sam = connectPhone(host.link, 'sam', 'Sam');
    connectPhone(host.link, 'dan', 'Dan');
    expect(host.game!.players.map((p) => p.pid)).toEqual([creator, 'sam', 'dan']);
    watcher.say({ t: 'host', cmd: 'start' });
    sam.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('lobby');
    host.start();
    const { at, round } = host.game!;
    const tap = { t: 'vote', at, n: round!.n, to: 'sam' };
    watcher.say(tap);
    sam.say({ ...tap, to: 'watch' });
    expect(sam.got.at(-1)).toMatchObject({ t: 'refused' });
    expect(host.game!.round!.votes).toEqual({});
    host.voteLocal('sam');
    const publicView = () => ({ ...view(host.game!, Date.now()), spectator: true, hostPid: creator, canStart: false });
    expect(watcher.view()).toEqual(publicView());
    host.voteLocal('dan');
    expect(watcher.view()).toEqual(second.view());
    expect(watcher.view()).toEqual(publicView());
    watcher.say({ t: 'host', cmd: 'skip' });
    expect(host.game!.phase).toBe('vote');
    host.skip();
    expect(watcher.view()?.tally?.top).toEqual(['dan']);
    second.say({ t: 'leave' });
    expect(host.game!.players).toHaveLength(3);
    host.close();
  });

  it('hands commands to the oldest online human and restores them after seat proof', async () => {
    const host = await freshHost();
    await host.open();
    host.leaveLocal();
    expect(host.addBot()).toBeNull();
    const first = connectPhone(host.link, 'sam', 'Sam');
    const next = connectPhone(host.link, 'dan', 'Dan');
    const watcher = connectPhone(host.link, 'watch', SPECTATOR_JOIN_NAME);
    expect(next.view()?.hostPid).toBe('sam');
    host.settings({ ...host.game!.settings, packs: [] });
    expect(first.view()?.canStart).toBe(false);
    first.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('lobby');
    host.settings({ ...host.game!.settings, count: 1, packs: ['after-dark'] });
    expect(first.view()?.canStart).toBe(true);
    first.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('vote');
    const { chosenPacks } = await import('./host.svelte');
    expect(chosenPacks(['after-dark'])[0].prompts).toContain(host.game!.round!.prompt);

    first.conn.close();
    next.say({ t: 'host', cmd: 'pause' });
    expect(host.game!.paused).not.toBeNull();
    vi.advanceTimersByTime(250);
    expect(watcher.view()?.hostPid).toBe('dan');
    const restored = connectPhone(host.link, 'sam', 'Sam', first.key);
    await vi.waitFor(() => expect(restored.view()?.hostPid).toBe('sam'));
    expect(next.view()?.hostPid).toBe('sam');
    next.say({ t: 'host', cmd: 'pause' });
    expect(host.game!.paused).not.toBeNull();
    restored.say({ t: 'host', cmd: 'pause' });
    expect(host.game!.paused).toBeNull();
    restored.say({ t: 'host', cmd: 'skip' });
    expect(host.game!.phase).toBe('reveal');
    vi.advanceTimersByTime(800);
    restored.say({ t: 'host', cmd: 'skip' });
    expect(host.game!.phase).toBe('over');
    next.say({ t: 'host', cmd: 'rematch' });
    watcher.say({ t: 'host', cmd: 'rematch' });
    expect(host.game!.phase).toBe('over');
    restored.say({ t: 'host', cmd: 'rematch' });
    expect(host.game!.phase).toBe('lobby');
    expect(watcher.view()).toMatchObject({ phase: 'lobby', spectator: true, hostPid: 'sam' });
    host.close();
  });

  it('opens a legacy room without adopting any existing player seat', async () => {
    const before = await freshHost();
    await before.open();
    keepGame('likely:host', before.game, before.link.room);
    const after = await freshHost();
    await after.open();
    expect(after.localPid).toBeNull();
    expect(after.game!.players).toEqual(before.game!.players);
    expect(after.game!.code).toBe(before.game!.code);
    after.close();
    before.close();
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
      host.voteLocal('p2');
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
    expect(history()[0]).toMatchObject({ game: 'likely', finished: false });
  });
});
