import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotView, Brain } from './bots';
import type { HostLink } from './host-link.svelte';
import { LatestMove } from './latest';
import { clearRoomTokens, saveSwitchCode } from './directory';
import { SPECTATOR_JOIN_NAME } from './roles';
import { keepGameLocal, loadSavedLocal } from './saved';
import * as S from './seating';
import { newKey, proofOf } from './seats';
import * as T from './table';
import { readTableControl, tableControl, type TableControl } from './table-control';
import { MAX_SPECTATORS, TableSession, type MoveResult, type TableSessionConfig } from './table-session.svelte';

type Handlers = Record<string, (x?: unknown) => void>;
vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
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

interface FakePhone {
  got: { t: string; [k: string]: unknown }[];
  conn: End;
  key?: string;
  say(m: object): void;
  types(): string[];
}
function connectPhone(link: HostLink, pid: string, name: string, key?: string): FakePhone {
  const [near, far] = pair();
  const p: FakePhone = { got: [], conn: near, key, say: (m) => near.send(m), types: () => p.got.map((m) => m.t) };
  near.on('data', (raw) => {
    const m = raw as FakePhone['got'][number];
    if (m.t === 'ping') return near.send({ t: 'pong' });
    p.got.push(m);
    if (m.t === 'enrol') { p.key = newKey(); near.send({ t: 'key', key: p.key }); }
    if (m.t === 'prove') {
      void proofOf(p.key, { room: m.room as string, nonce: m.nonce as string, host: '', phone: '' })
        .then((mac) => near.send({ t: 'proof', macs: mac ? [mac] : [] }));
    }
  });
  (link as unknown as { accept(c: unknown): void }).accept(far);
  p.say({ t: 'hello', pid, name, keys: 1, tickets: 1 });
  return p;
}

const realTimeout = setTimeout;
const until = (what: () => boolean, tries = 200): Promise<void> =>
  new Promise((done) => { realTimeout(() => { done(what() || !tries ? undefined : until(what, tries - 1)); }, 5); });

const flushMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

// Minimal test card game for exercising TableSession seams cleanly.
type ToySettings = { rounds: number };
type ToyGame = T.Clocked & S.Room & {
  id: string;
  code: string;
  settings: ToySettings;
  moves: { pid: string; n: number }[];
};
type ToyView = BotView & {
  id: string;
  phase: string;
  at: number;
  moves: number;
  spectator?: true;
  spectators?: number;
  me?: string;
};
type ToyMove = { t: 'act'; n: number } | { t: 'noop' };

const KEY = 'toy:host';
const validToy = (x: unknown): ToyGame | null => {
  const g = x as ToyGame | null;
  return g && typeof g.code === 'string' && Array.isArray(g.players) && Array.isArray(g.moves) ? g : null;
};

function makeSession(opts: {
  autoJoinLocal?: boolean;
  coalesce?: boolean;
  history?: (g: ToyGame, finished: boolean) => void;
  applyMove?: (g: ToyGame, pid: string, msg: ToyMove, now: number) => MoveResult<ToyGame>;
} = {}) {
  let savedSettings: ToySettings = { rounds: 3 };
  const brain = (): Brain<ToyView> => ({ decide: () => null });
  const cfg: TableSessionConfig<ToyGame, ToySettings, ToyView, ToyMove> = {
    gameId: 'toy',
    brain,
    autoJoinLocal: opts.autoJoinLocal,
    coalesce: opts.coalesce,
    history: opts.history,
    store: {
      loadRoom: () => loadSavedLocal(KEY, validToy),
      saveGame: (g, room, localPid) => keepGameLocal(KEY, g, room, localPid),
      loadSettings: () => savedSettings,
      saveSettings: (s) => { savedSettings = s; },
    },
    logic: {
      nameMax: 20,
      newGame: (id, code, settings) => ({
        id, code, settings, phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null,
        players: [], kicked: [], left: [], moves: [],
      }),
      afterReload: T.afterReload,
      isActive: S.isActive,
      join: (g, pid, name, online) => S.join(g, pid, name, online, 4, 20),
      leave: (g, pid) => S.leave(g, pid, (x) => x),
      kick: (g, pid) => S.kick(g, pid, (x) => x),
      canStart: (g) => g.phase === 'lobby' && S.active(g).length >= 2,
      start: (g, now) => T.enter(g, 'turn', now, 10_000),
      pause: T.pause,
      resume: T.resume,
      step: (g, now) => (g.phase === 'turn' ? T.enter(g, 'turn', now, 10_000) : g),
      tick: (g, now) => (g.paused === null && g.deadline !== null && now >= g.deadline ? T.enter(g, 'over', now) : g),
      rematch: (g, id, settings) => ({
        id, code: g.code, settings, phase: 'lobby', at: g.at + 1, deadline: null, paused: null, frozen: null, quiet: null,
        players: S.active(g), kicked: g.kicked.filter((x) => !g.left.includes(x)), left: [], moves: [],
      }),
      quiet: T.quiet,
    },
    view: (g, now, pid, vopts) => ({
      id: g.id,
      phase: g.phase,
      at: g.at,
      left: T.left(g, now),
      paused: g.paused !== null,
      moves: g.moves.length,
      ...(vopts.spectator ? { spectator: true as const } : {}),
      ...(vopts.spectators ? { spectators: vopts.spectators } : {}),
      ...(pid && !vopts.spectator ? { me: pid } : {}),
    }),
    readToHost: (raw): ToyMove | TableControl | null => {
      if (!raw || typeof raw !== 'object') return null;
      const m = raw as Record<string, unknown>;
      if (m.t === 'host') return readTableControl(m);
      if (m.t === 'act' && typeof m.n === 'number') return { t: 'act', n: m.n };
      if (m.t === 'noop') return { t: 'noop' };
      return null;
    },
    applyMove: opts.applyMove ?? ((g, pid, m) => {
      if (m.t === 'noop') return { game: g, refused: false };
      if (g.phase !== 'turn' || m.n < 0) return g;
      return { ...g, at: g.at + 1, moves: [...g.moves, { pid, n: m.n }] };
    }),
  };
  return new TableSession(cfg);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const store = new Map<string, string>();
  const sess = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => sess.get(k) ?? null,
    setItem: (k: string, v: string) => sess.set(k, v),
    removeItem: (k: string) => sess.delete(k),
  });
  vi.stubGlobal('navigator', { locks: fakeLocks });
  locks.held.clear();
});

afterEach(() => {
  clearRoomTokens();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('TableSession', () => {
  it('handles spectator join, view isolation, message ignoring, explicit leave, and disconnect pruning', async () => {
    const s = makeSession();
    await s.open();
    expect(s.localPid).toBeTruthy();
    expect(s.spectatorCount).toBe(0);

    const spec = connectPhone(s.link, 'sp1', SPECTATOR_JOIN_NAME);
    expect(spec.types()).toEqual(['enrol', 'welcome', 'view']);
    expect(s.spectators.has('sp1')).toBe(true);
    expect(s.spectatorCount).toBe(1);
    expect(s.game!.players.some((p) => p.pid === 'sp1')).toBe(false);
    const specView = spec.got.at(-1)?.v as ToyView;
    expect(specView.spectator).toBe(true);
    expect(specView.me).toBeUndefined();

    // Spectator messages (both game moves and host commands) are completely ignored.
    const p2 = connectPhone(s.link, 'p2', 'Bob');
    expect(p2.types()).toContain('welcome');
    spec.say({ t: 'host', cmd: 'start' });
    expect(s.game!.phase).toBe('lobby');
    s.start();
    expect(s.game!.phase).toBe('turn');
    spec.say({ t: 'act', n: 7 });
    expect(s.game!.moves).toHaveLength(0);
    expect(spec.types()).not.toContain('refused');

    // Explicit leave removes spectator immediately.
    spec.say({ t: 'leave' });
    expect(s.spectators.has('sp1')).toBe(false);
    expect(s.spectatorCount).toBe(0);

    // Disconnected spectator is pruned on next broadcast / tick.
    const spec2 = connectPhone(s.link, 'sp2', SPECTATOR_JOIN_NAME);
    expect(s.spectators.has('sp2')).toBe(true);
    expect(s.spectatorCount).toBe(1);
    spec2.conn.close();
    await vi.advanceTimersByTimeAsync(250);
    expect(s.spectators.has('sp2')).toBe(false);
    expect(s.spectatorCount).toBe(0);

    s.close();
  });

  it('never seats a local player as a remote spectator', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();
    expect(s.joinLocal(` ${SPECTATOR_JOIN_NAME} `)).toBe('Choose a player name to join.');
    expect(s.localPid).toBeNull();
    expect(s.spectators.size).toBe(0);
    expect(s.game!.players).toHaveLength(0);
    expect(s.joinLocal('Alex')).toBeNull();
    await flushMicrotasks();
    expect(s.localView?.me).toBe(s.localPid);
    s.close();
  });

  it('persists localPid across reloads and clears it on leaveLocal', async () => {
    const s1 = makeSession();
    await s1.open();
    await flushMicrotasks();
    const firstPid = s1.localPid!;
    expect(firstPid).toBeTruthy();
    expect(s1.localView?.me).toBe(firstPid);
    expect(s1.game).not.toHaveProperty('localPid');
    expect(s1.game).not.toHaveProperty('room');

    // Simulate reload: clear Web Lock and open a fresh session against the same localStorage.
    locks.held.clear();
    const s2 = makeSession();
    await s2.open();
    await flushMicrotasks();
    expect(s2.localPid).toBe(firstPid);
    expect(s2.localView?.me).toBe(firstPid);

    // Leaving local seat switches device to spectator and persists localPid: null.
    s2.leaveLocal();
    expect(s2.localPid).toBeNull();
    expect(s2.localView).toBeNull();
    expect(s2.spectatorCount).toBe(1);

    locks.held.clear();
    const s3 = makeSession();
    await s3.open();
    expect(s3.localPid).toBeNull();
    expect(s3.spectatorCount).toBe(1);
    expect(s3.joinLocal('HostBack')).toBeNull();
    expect(s3.localPid).toBeTruthy();

    s1.close();
    s2.close();
    s3.close();
  });

  it('gates remote host commands on online-aware leaderPid with automatic succession', async () => {
    const historyCalls: { finished: boolean; phase: string }[] = [];
    const s = makeSession({
      autoJoinLocal: false,
      history: (g, finished) => historyCalls.push({ finished, phase: g.phase }),
    });
    await s.open();
    const alice = connectPhone(s.link, 'p1', 'Alice');
    const bob = connectPhone(s.link, 'p2', 'Bob');
    expect(s.game!.players.map((p) => p.pid)).toEqual(['p1', 'p2']);

    // Non-leader Bob cannot start.
    bob.say({ t: 'host', cmd: 'start' });
    expect(s.game!.phase).toBe('lobby');

    // Leader Alice can start and pause/resume.
    alice.say({ t: 'host', cmd: 'start' });
    expect(s.game!.phase).toBe('turn');
    alice.say({ t: 'host', cmd: 'pause' });
    expect(s.game!.paused).not.toBeNull();
    alice.say({ t: 'host', cmd: 'pause' });
    expect(s.game!.paused).toBeNull();

    // Alice drops offline -> Bob becomes the online leader!
    alice.conn.close();
    bob.say({ t: 'host', cmd: 'pause' });
    expect(s.game!.paused).not.toBeNull();
    bob.say({ t: 'host', cmd: 'pause' });
    expect(s.game!.paused).toBeNull();

    // Skip works and is debounced within 800ms.
    const atBefore = s.game!.at;
    bob.say(tableControl('skip', bob.got.at(-1)!.v as ToyView)!);
    expect(s.game!.at).toBe(atBefore + 1);
    bob.say(tableControl('skip', bob.got.at(-1)!.v as ToyView)!);
    expect(s.game!.at).toBe(atBefore + 1);
    await vi.advanceTimersByTimeAsync(850);
    bob.say(tableControl('skip', bob.got.at(-1)!.v as ToyView)!);
    expect(s.game!.at).toBe(atBefore + 2);

    // Advancing past deadline finishes the game and records history once.
    await vi.advanceTimersByTimeAsync(11_000);
    expect(s.game!.phase).toBe('over');
    expect(historyCalls).toEqual([{ finished: true, phase: 'over' }]);

    // Online leader Bob triggers rematch.
    bob.say({ t: 'host', cmd: 'rematch' });
    expect(s.game!.phase).toBe('lobby');

    s.close();
  });

  it('rejects skips overtaken by ordinary play, including retries after debounce', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();
    const alice = connectPhone(s.link, 'p1', 'Alice');
    const bob = connectPhone(s.link, 'p2', 'Bob');
    s.start();
    const skip = () => tableControl('skip', alice.got.at(-1)!.v as ToyView)!;
    const delayed = skip();
    bob.say({ t: 'act', n: 1 });
    const afterMove = s.game!;
    const current = skip();
    alice.say(delayed);
    alice.say({ t: 'host', cmd: 'skip' });
    alice.say({ ...current, id: 'old-game' });
    alice.say({ ...current, phase: 'show' });
    expect(s.game).toBe(afterMove);
    alice.say(current);
    expect(s.game!.at).toBe(afterMove.at + 1);
    await vi.advanceTimersByTimeAsync(850);
    alice.say(current);
    expect(s.game!.at).toBe(afterMove.at + 1);
    s.close();
  });

  it('recovers the last saved snapshot when a later write fails before a reload', async () => {
    const s = makeSession();
    await s.open();
    const saved = s.game!;
    const failure = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('full'); });
    s.settings({ rounds: 5 });
    expect(s.game!.settings.rounds).toBe(5);
    expect(s.saveFailed).toBe(true);
    failure.mockRestore();
    locks.held.clear();
    const restored = makeSession();
    await restored.open();
    expect(restored.game!.id).toBe(saved.id);
    expect(restored.game!.settings).toEqual(saved.settings);
    expect(restored.saveFailed).toBe(false);
    restored.close();
    s.close();
  });

  it('keeps a save warning until the next successful game save', async () => {
    const s = makeSession();
    const fail = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    await s.open();
    expect(s.saveFailed).toBe(true);
    fail.mockRestore();
    await vi.advanceTimersByTimeAsync(500);
    expect(s.saveFailed).toBe(true);
    s.settings({ rounds: 4 });
    expect(s.saveFailed).toBe(false);
    expect(loadSavedLocal(KEY, validToy).game?.settings.rounds).toBe(4);
    s.close();
  });

  it('clears localPid and localView on self-kick', async () => {
    const s = makeSession();
    await s.open();
    await flushMicrotasks();
    const pid = s.localPid!;
    expect(pid).toBeTruthy();

    s.kick(pid);
    expect(s.localPid).toBeNull();
    expect(s.localView).toBeNull();
    expect(s.game!.kicked).toContain(pid);
    expect(loadSavedLocal(KEY, validToy).localPid).toBeNull();

    s.close();
  });

  it('supports { game, refused: false } non-refusal seam and standard refusal feedback', async () => {
    const s = makeSession();
    await s.open();
    const bob = connectPhone(s.link, 'p2', 'Bob');
    s.start();
    await flushMicrotasks();

    // Plain unchanged `g` sends `{ t: 'refused' }` to remote phone and increments `localRefusals` locally.
    bob.say({ t: 'act', n: -1 });
    expect(bob.got.at(-1)).toEqual({ t: 'refused', m: 'act' });

    const beforeLocalRefusals = s.localRefusals;
    s.sendLocal({ t: 'act', n: -1 });
    await flushMicrotasks();
    expect(s.localRefusals).toBe(beforeLocalRefusals + 1);

    // `{ game: g, refused: false }` suppresses `{ t: 'refused' }` for both remote and local seats.
    const bobMsgCount = bob.got.length;
    bob.say({ t: 'noop' });
    expect(bob.got.length).toBe(bobMsgCount);

    s.sendLocal({ t: 'noop' });
    await flushMicrotasks();
    expect(s.localRefusals).toBe(beforeLocalRefusals + 1);

    // Valid move applies and broadcasts.
    bob.say({ t: 'act', n: 42 });
    expect(s.game!.moves).toEqual([{ pid: 'p2', n: 42 }]);

    s.close();
  });

  it('coalesces rapid broadcast bursts onto a microtask when coalesce: true', async () => {
    const s = makeSession({ autoJoinLocal: false, coalesce: true });
    await s.open();
    const alice = connectPhone(s.link, 'p1', 'Alice');
    const bob = connectPhone(s.link, 'p2', 'Bob');
    await flushMicrotasks();

    s.start();
    await flushMicrotasks();

    const viewsBefore = alice.got.filter((m) => m.t === 'view').length;
    alice.say({ t: 'act', n: 1 });
    bob.say({ t: 'act', n: 2 });
    alice.say({ t: 'act', n: 3 });
    // Nothing broadcast synchronously yet.
    expect(alice.got.filter((m) => m.t === 'view').length).toBe(viewsBefore);
    await flushMicrotasks();
    // All three commits coalesced into a single view broadcast with the latest state!
    const viewsAfter = alice.got.filter((m) => m.t === 'view');
    expect(viewsAfter.length).toBe(viewsBefore + 1);
    expect((viewsAfter.at(-1)!.v as ToyView).moves).toBe(3);

    s.close();
  });

  it('rejects spectator admission for any reserved player, local, kicked, or left PID (including restored rooms with empty seat keys)', async () => {
    const s1 = makeSession({ autoJoinLocal: false });
    await s1.open();
    const alice = connectPhone(s1.link, 'p1', 'Alice');
    const bob = connectPhone(s1.link, 'p2', 'Bob');
    const carol = connectPhone(s1.link, 'p3', 'Carol');
    expect(alice.types()).toContain('welcome');
    expect(bob.types()).toContain('welcome');
    expect(carol.types()).toContain('welcome');
    s1.start();
    // Bob leaves mid-game (in left + kicked), Carol is kicked.
    bob.say({ t: 'leave' });
    s1.kick('p3');
    expect(s1.game!.left).toContain('p2');
    expect(s1.game!.kicked).toContain('p3');

    // Simulate reload with an empty seat-key book (e.g. cleared seat storage).
    localStorage.removeItem('toy:seats');
    locks.held.clear();
    const s2 = makeSession({ autoJoinLocal: false });
    await s2.open();

    // Attacker tries to join as spectator using Alice's, Bob's, or Carol's PID.
    for (const reservedPid of ['p1', 'p2', 'p3']) {
      const attacker = connectPhone(s2.link, reservedPid, SPECTATOR_JOIN_NAME);
      expect(attacker.types()).toEqual(['reject']);
      expect(attacker.got[0].why).toBe('That seat already belongs to a player.');
      expect(attacker.key).toBeUndefined();
      expect(s2.spectators.has(reservedPid)).toBe(false);
    }

    // Seated local player PID is also rejected for spectator join.
    expect(s2.joinLocal('LocalHost')).toBeNull();
    const localPid = s2.localPid!;
    const shadowLocal = connectPhone(s2.link, localPid, SPECTATOR_JOIN_NAME);
    expect(shadowLocal.types()).toEqual(['reject']);
    expect(shadowLocal.got[0].why).toBe('That seat already belongs to a player.');
    expect(s2.spectators.has(localPid)).toBe(false);

    s1.close();
    s2.close();
  });

  it('removes a spectator PID from spectators when switching to a named player join', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();

    const spec = connectPhone(s.link, 'sp1', SPECTATOR_JOIN_NAME);
    expect(spec.types()).toContain('welcome');
    expect(s.spectators.has('sp1')).toBe(true);
    expect(s.spectatorCount).toBe(2); // sp1 + local host spectating

    // Same PID reconnects with a player name and proves its enrolled key.
    const asPlayer = connectPhone(s.link, 'sp1', 'Dana', spec.key);
    await until(() => asPlayer.types().includes('welcome'));
    expect(asPlayer.types()).toContain('welcome');
    expect(s.spectators.has('sp1')).toBe(false);
    expect(s.game!.players.some((p) => p.pid === 'sp1' && p.name === 'Dana')).toBe(true);
    expect(s.spectatorCount).toBe(1); // only local host spectating now
    const playerView = asPlayer.got.filter((m) => m.t === 'view').at(-1)?.v as ToyView;
    expect(playerView.spectator).toBeUndefined();
    expect(playerView.me).toBe('sp1');

    s.close();
  });

  it('aborts open() cleanly and releases the link when close() is called while link.own() is in flight', async () => {
    const s = makeSession();
    let resolveOwn!: (ok: boolean) => void;
    const ownSpy = vi.spyOn(s.link, 'own').mockImplementation(() => new Promise<boolean>((r) => { resolveOwn = r; }));
    const openLinkSpy = vi.spyOn(s.link, 'open');
    const closeLinkSpy = vi.spyOn(s.link, 'close');
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

    const opening = s.open();
    // Re-entrant open() while link.own() is in flight is a no-op.
    const second = s.open();
    expect(ownSpy).toHaveBeenCalledTimes(1);

    s.close();
    const closesBeforeResolve = closeLinkSpy.mock.calls.length;
    resolveOwn(true);
    await Promise.all([opening, second]);

    expect(ownSpy).toHaveBeenCalledTimes(1);
    expect(openLinkSpy).not.toHaveBeenCalled();
    expect(closeLinkSpy.mock.calls.length).toBeGreaterThan(closesBeforeResolve);
    expect(setIntervalSpy).not.toHaveBeenCalled();
    expect(s.game).toBeNull();
    expect(s.localPid).toBeNull();
    expect(loadSavedLocal(KEY, validToy).game).toBeNull();
  });

  it('skips resuming a stale saved room when opening via a switchGame code', async () => {
    // First create and start an older room so localStorage holds an active saved game & seat room id.
    const prev = makeSession();
    await prev.open();
    connectPhone(prev.link, 'p2', 'Bob');
    prev.start();
    const staleId = prev.game!.id;
    const staleRoom = prev.link.room;
    expect(prev.game!.phase).toBe('turn');
    locks.held.clear();

    // Another game switches to 'toy' with code 'WXZV'.
    saveSwitchCode('toy' as never, 'WXZV');
    const next = makeSession();
    await next.open();
    expect(next.game!.code).toBe('WXZV');
    expect(next.game!.phase).toBe('lobby');
    expect(next.game!.id).not.toBe(staleId);
    expect(next.link.room).not.toBe(staleRoom);
    expect(next.game!.players.some((p) => p.pid === 'p2')).toBe(false);
    next.close();
    prev.close();
  });

  it('ignores remote host rematch unless the game is over', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();
    const alice = connectPhone(s.link, 'p1', 'Alice');
    const bob = connectPhone(s.link, 'p2', 'Bob');
    expect(bob.types()).toContain('welcome');

    const lobbyId = s.game!.id;
    // Ignored in lobby.
    alice.say({ t: 'host', cmd: 'rematch' });
    expect(s.game!.id).toBe(lobbyId);
    expect(s.game!.phase).toBe('lobby');

    // Ignored mid-game.
    alice.say({ t: 'host', cmd: 'start' });
    expect(s.game!.phase).toBe('turn');
    alice.say({ t: 'act', n: 9 });
    expect(s.game!.moves).toHaveLength(1);
    alice.say({ t: 'host', cmd: 'rematch' });
    expect(s.game!.phase).toBe('turn');
    expect(s.game!.id).toBe(lobbyId);
    expect(s.game!.moves).toHaveLength(1);

    // Succeeds once phase === 'over'.
    await vi.advanceTimersByTimeAsync(11_000);
    expect(s.game!.phase).toBe('over');
    alice.say({ t: 'host', cmd: 'rematch' });
    expect(s.game!.phase).toBe('lobby');
    expect(s.game!.id).not.toBe(lobbyId);

    s.close();
  });

  it('lets the host retake its own local seat after leaveLocal() mid-game', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();
    expect(s.joinLocal('HostPlayer')).toBeNull();
    const hostPid = s.localPid!;
    connectPhone(s.link, 'p2', 'Bob');
    s.start();
    expect(s.game!.phase).toBe('turn');

    // Host leaves mid-game -> seat enters left + kicked.
    s.leaveLocal();
    expect(s.localPid).toBeNull();
    expect(s.game!.left).toContain(hostPid);
    expect(s.game!.kicked).toContain(hostPid);

    // Rejoining locally with the same name reuses lastLocalPid and restores the seat.
    expect(s.joinLocal('HostPlayer')).toBeNull();
    expect(s.localPid).toBe(hostPid);
    expect(s.game!.left).not.toContain(hostPid);
    expect(s.game!.kicked).not.toContain(hostPid);
    expect(s.game!.players.filter((p) => p.name === 'HostPlayer')).toHaveLength(1);

    s.close();
  });

  it('skips early-end history when closing after host handover (link.passed), but still records normal early close', async () => {
    const historyCalls: { id: string; finished: boolean; phase: string }[] = [];
    const s = makeSession({
      history: (g, finished) => historyCalls.push({ id: g.id, finished, phase: g.phase }),
    });

    // Normal early close mid-game records an ended-early history entry.
    await s.open();
    connectPhone(s.link, 'p2', 'Bob');
    s.start();
    const firstId = s.game!.id;
    expect(s.game!.phase).toBe('turn');
    expect(s.link.passed).toBe(false);
    s.close();
    expect(historyCalls).toEqual([{ id: firstId, finished: false, phase: 'turn' }]);
    expect(s.game).toBeNull();
    expect(loadSavedLocal(KEY, validToy).game).toBeNull();

    // Closing after host handover / failover (link.passed === true) must NOT record a fake ended-early game.
    locks.held.clear();
    await s.open();
    connectPhone(s.link, 'p2', 'Bob');
    s.start();
    expect(s.game!.phase).toBe('turn');
    s.link.passed = true;
    s.close();
    expect(historyCalls).toEqual([{ id: firstId, finished: false, phase: 'turn' }]);
    expect(s.game).toBeNull();
    expect(loadSavedLocal(KEY, validToy).game).toBeNull();
  });

  it('rejects bot PIDs from joining as spectators and counts only online spectators against MAX_SPECTATORS', async () => {
    const s = makeSession({ autoJoinLocal: false });
    await s.open();

    // Direct hello hook rejects a bot PID attempting to join as a spectator.
    const hooks = (s.link as unknown as { hooks: { hello(pid: string, name: string, online: ReadonlySet<string>): unknown } }).hooks;
    expect(hooks.hello('bot-1', SPECTATOR_JOIN_NAME, s.online)).toEqual({
      error: 'That seat already belongs to a player.',
    });

    // Fill all MAX_SPECTATORS slots with online spectators.
    const specs = Array.from({ length: MAX_SPECTATORS }, (_, i) =>
      connectPhone(s.link, `sp-${i}`, SPECTATOR_JOIN_NAME),
    );
    expect(specs.every((sp) => sp.types().includes('welcome'))).toBe(true);

    // An extra spectator while all MAX_SPECTATORS are online is rejected.
    const blocked = connectPhone(s.link, 'sp-extra-1', SPECTATOR_JOIN_NAME);
    expect(blocked.types()).toEqual(['reject']);
    expect(blocked.got[0].why).toBe('Too many spectators.');

    // One spectator disconnects (no tick/broadcast has pruned `s.spectators` yet):
    // a new spectator is admitted immediately because only online spectators count.
    specs[0].conn.close();
    const admitted = connectPhone(s.link, 'sp-extra-2', SPECTATOR_JOIN_NAME);
    expect(admitted.types()).toContain('welcome');
    expect(s.spectators.has('sp-extra-2')).toBe(true);
    expect(s.spectators.has('sp-0')).toBe(false);

    s.close();
  });
});

describe('LatestMove', () => {
  it('defaults to phase "turn" and supports custom phase ("bet") or phase list', () => {
    const turnMoves = new LatestMove<{ t: 'play'; at: number }>();
    const m1 = turnMoves.set({ t: 'play', at: 5 });
    expect(turnMoves.keep(m1, { phase: 'turn', at: 5 })).toBe(true);
    expect(turnMoves.keep(m1, { phase: 'bet', at: 5 })).toBe(false);
    expect(turnMoves.keep(m1, { phase: 'turn', at: 6 })).toBe(false);

    // Hold'em uses phase 'bet'
    const betMoves = new LatestMove<{ t: 'call'; at: number }>('bet');
    const b1 = betMoves.set({ t: 'call', at: 3 });
    expect(betMoves.keep(b1, { phase: 'bet', at: 3 })).toBe(true);
    expect(betMoves.keep(b1, { phase: 'turn', at: 3 })).toBe(false);
    expect(betMoves.keep(b1, { phase: 'showdown', at: 3 })).toBe(false);
    betMoves.drop();
    expect(betMoves.keep(b1, { phase: 'bet', at: 3 })).toBe(false);

    // Multi-phase support
    const multi = new LatestMove<{ t: 'go'; at: number }>(['turn', 'bet']);
    const g1 = multi.set({ t: 'go', at: 2 });
    expect(multi.keep(g1, { phase: 'turn', at: 2 })).toBe(true);
    expect(multi.keep(g1, { phase: 'bet', at: 2 })).toBe(true);
    expect(multi.keep(g1, { phase: 'over', at: 2 })).toBe(false);
  });
});
