import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameId } from '../../app.config';
import { saveSwitchCode } from './directory';
import type { HostLink } from './host-link.svelte';
import { SPECTATOR_JOIN_NAME } from './roles';
import {
  matchesLeaderFence,
  RoomSession,
  type LeaderCommand,
  type RoomGame,
  type RoomSessionConfig,
} from './room-session.svelte';
import { keepGameLocal, loadSavedLocal } from './saved';
import * as S from './seating';
import { newKey, proofOf } from './seats';

type Handlers = Record<string, (x?: unknown) => void>;

vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: () => {
    const on: Handlers = {};
    const peer = {
      on_: on,
      open: true,
      destroyed: false,
      disconnected: false,
      destroy: () => {
        peer.destroyed = true;
      },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => {
        on[e] = f;
      },
      connect: () => {
        throw new Error('unused');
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
      open: true,
      on_: {},
      on: (e, f) => {
        me.on_[e] = f;
      },
      send: (m) => {
        if (me.other?.open) me.other.on_.data?.(JSON.parse(JSON.stringify(m)));
      },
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
  views(): ToyView[];
}

function connectPhone(link: HostLink, pid: string, name: string, key?: string): FakePhone {
  const [near, far] = pair();
  const p: FakePhone = {
    got: [],
    conn: near,
    key,
    say: (m) => near.send(m),
    types: () => p.got.map((m) => m.t),
    views: () => p.got.filter((m) => m.t === 'view').map((m) => m.v as ToyView),
  };
  near.on('data', (raw) => {
    const m = raw as FakePhone['got'][number];
    if (m.t === 'ping') return near.send({ t: 'pong' });
    p.got.push(m);
    if (m.t === 'enrol') {
      p.key = newKey();
      near.send({ t: 'key', key: p.key });
    }
    if (m.t === 'prove') {
      void proofOf(p.key, { room: m.room as string, nonce: m.nonce as string, host: '', phone: '' }).then((mac) =>
        near.send({ t: 'proof', macs: mac ? [mac] : [] }),
      );
    }
  });
  (link as unknown as { accept(c: unknown): void }).accept(far);
  p.say({ t: 'hello', pid, name, keys: 1, tickets: 1 });
  return p;
}

type ToySettings = { limit: number };
interface ToyGame extends RoomGame<ToySettings> {
  id: string;
  at: number;
  round: number;
  turn: number;
  step: number;
  paused: number | null;
  players: { pid: string; name: string }[];
  kicked: string[];
  left: string[];
  hits: number;
}

interface ToyView {
  id: string;
  phase: string;
  round: number;
  turn: number;
  step: number;
  at: number;
  hits: number;
  paused: boolean;
  spectator: boolean;
  spectators: number;
  hostPid: string | null;
  me?: string;
}

type ToyMsg =
  | { t: 'hit'; urgent?: boolean; finish?: boolean }
  | ({ t: 'host' } & LeaderCommand);

const KEY = 'toy-room:host';
const validToy = (x: unknown): ToyGame | null => {
  const g = x as ToyGame | null;
  return g && typeof g.code === 'string' && Array.isArray(g.players) ? g : null;
};

function makeSession(
  opts: Partial<{
    maxSpectators: number;
    autoJoinLocal: boolean;
    isBot: (pid: string) => boolean;
    strictLeaderAt: boolean;
    saveThrottleMs: number;
    broadcastMode: 'sync' | 'microtask' | 'tick';
    tickMs: number;
    saveImpl: (g: ToyGame | null, room: string, localPid?: string | null) => boolean;
    history: (g: ToyGame, finished: boolean) => void;
    useStepFence: boolean;
    beforeOpen: (old: ToyGame | null) => Promise<void> | void;
  }> = {},
) {
  let savedSettings: ToySettings = { limit: 10 };
  const saveSpy = vi.fn((g: ToyGame | null, room: string, localPid?: string | null) => {
    if (opts.saveImpl) return opts.saveImpl(g, room, localPid);
    return keepGameLocal(KEY, g, room, localPid ?? null);
  });

  const cfg: RoomSessionConfig<ToyGame, ToySettings, ToyView, ToyMsg> = {
    gameId: 'toy-room',
    nameMax: 20,
    maxSpectators: opts.maxSpectators ?? 16,
    autoJoinLocal: opts.autoJoinLocal ?? true,
    isBot: opts.isBot,
    strictLeaderAt: opts.strictLeaderAt ?? true,
    saveThrottleMs: opts.saveThrottleMs ?? 0,
    broadcastMode: opts.broadcastMode ?? 'sync',
    tickMs: opts.tickMs ?? 200,
    history: opts.history,
    beforeOpen: opts.beforeOpen,
    markRecorded: (g) => ({ ...g, recorded: true }),
    store: {
      loadRoom: () => loadSavedLocal(KEY, validToy),
      saveGame: saveSpy,
      loadSettings: () => savedSettings,
      saveSettings: (s) => {
        savedSettings = s;
      },
    },
    newGame: (id, code, settings) => ({
      id,
      code,
      phase: 'lobby',
      at: 0,
      round: 0,
      turn: 0,
      step: 0,
      paused: null,
      settings,
      players: [],
      kicked: [],
      left: [],
      hits: 0,
    }),
    afterReload: (g) => ({ ...g, at: g.at + 1 }),
    isActive: S.isActive,
    activePlayers: S.active,
    join: (g, pid, name, online) => {
      const res = S.join(g, pid, name, online, 6, 20);
      if (res.error !== undefined) return res;
      return {
        pid: res.pid,
        game: res.game === g ? g : { ...res.game, at: res.game.at + 1 },
      };
    },
    leave: (g, pid) => {
      const next = S.leave(g, pid, (x) => x);
      return next === g ? g : { ...next, at: next.at + 1 };
    },
    kick: (g, pid) => {
      const next = S.kick(g, pid, (x) => x);
      return next === g ? g : { ...next, at: next.at + 1 };
    },
    canStart: (g) => g.phase === 'lobby' && S.active(g).length >= 1,
    start: (g) => ({ ...g, phase: 'play', round: 1, turn: 1, step: 1, at: g.at + 1 }),
    pause: (g, now) => (g.paused === null ? { ...g, paused: now, at: g.at + 1 } : g),
    resume: (g) => (g.paused !== null ? { ...g, paused: null, at: g.at + 1 } : g),
    step: (g) =>
      g.phase === 'play'
        ? { ...g, turn: g.turn + 1, step: g.step + 1, at: g.at + 1 }
        : g,
    rematch: (g, id, settings) => ({
      id,
      code: g.code,
      phase: 'lobby',
      at: g.at + 1,
      round: 0,
      turn: 0,
      step: 0,
      paused: null,
      settings,
      players: S.active(g),
      kicked: [],
      left: [],
      hits: 0,
    }),
    leaderFence: (g) => ({
      id: g.id,
      phase: g.phase,
      round: g.round,
      turn: g.turn,
      at: g.at,
      ...(opts.useStepFence ? { step: g.step } : {}),
    }),
    readToHost: (raw): ToyMsg | null => {
      if (!raw || typeof raw !== 'object') return null;
      const m = raw as Record<string, unknown>;
      if (m.t === 'host' && typeof m.cmd === 'string') {
        return m as unknown as ToyMsg;
      }
      if (m.t === 'hit') {
        return { t: 'hit', urgent: Boolean(m.urgent), finish: Boolean(m.finish) };
      }
      return null;
    },
    readLeaderCommand: (m) => {
      if (m.t !== 'host') return null;
      const { t: _t, ...cmd } = m;
      return cmd;
    },
    applyMessage: (g, _pid, m) => {
      if (m.t !== 'hit' || g.phase !== 'play') return { game: g, refused: true };
      const next: ToyGame = {
        ...g,
        hits: g.hits + 1,
        at: g.at + 1,
        phase: m.finish ? 'over' : g.phase,
      };
      return { game: next, urgent: m.urgent ? true : false };
    },
    view: (g, _now, pid, vopts) => ({
      id: g.id,
      phase: g.phase,
      round: g.round,
      turn: g.turn,
      step: g.step,
      at: g.at,
      hits: g.hits,
      paused: g.paused !== null,
      spectator: vopts.spectator,
      spectators: vopts.spectators,
      hostPid: vopts.hostPid,
      ...(pid && !vopts.spectator ? { me: pid } : {}),
    }),
  };

  return { session: new RoomSession(cfg), saveSpy };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const store = new Map<string, string>();
  const sessStore = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => sessStore.get(k) ?? null,
    setItem: (k: string, v: string) => sessStore.set(k, v),
    removeItem: (k: string) => sessStore.delete(k),
  });
  vi.stubGlobal('navigator', { locks: fakeLocks });
  locks.held.clear();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('matchesLeaderFence', () => {
  it('enforces id, phase, round, turn, step, and strict vs floor at checks', () => {
    const cur = { id: 'm1', phase: 'play', round: 2, turn: 3, step: 4, at: 10 };
    expect(matchesLeaderFence(cur, { id: 'm1', phase: 'play', round: 2, turn: 3, step: 4, at: 10 })).toBe(true);
    expect(matchesLeaderFence(cur, { id: 'm2', at: 10 })).toBe(false);
    expect(matchesLeaderFence(cur, { phase: 'lobby', at: 10 })).toBe(false);
    expect(matchesLeaderFence(cur, { round: 1, at: 10 })).toBe(false);
    expect(matchesLeaderFence(cur, { turn: 2, at: 10 })).toBe(false);
    expect(matchesLeaderFence(cur, { step: 3, at: 10 })).toBe(false);
    expect(matchesLeaderFence(cur, { at: 9 }, { strictAt: true })).toBe(false);

    // Real-time mode (strictAt: false): accepts `at` within [floorAt, cur.at], rejects older than floorAt
    expect(matchesLeaderFence(cur, { at: 8, step: 4 }, { strictAt: false, floorAt: 7 })).toBe(true);
    expect(matchesLeaderFence(cur, { at: 6, step: 4 }, { strictAt: false, floorAt: 7 })).toBe(false);
    expect(matchesLeaderFence(cur, { at: 11, step: 4 }, { strictAt: false, floorAt: 7 })).toBe(false);

    // requireToken blocks unfenced commands
    expect(matchesLeaderFence(cur, {}, { requireToken: true })).toBe(false);
    expect(matchesLeaderFence(cur, { phase: 'play' }, { requireToken: true, strictAt: true })).toBe(false);
  });
});

describe('RoomSession', () => {
  it('counts only online spectators against maxSpectators so disconnected spectators never block slots', async () => {
    const { session } = makeSession({ maxSpectators: 2, autoJoinLocal: false });
    await session.open();

    const s1 = connectPhone(session.link, 'sp-1', SPECTATOR_JOIN_NAME);
    const s2 = connectPhone(session.link, 'sp-2', SPECTATOR_JOIN_NAME);
    expect(s1.types()).toContain('welcome');
    expect(s2.types()).toContain('welcome');
    expect(session.spectatorCount).toBe(2);

    // 3rd spectator rejected while both are online
    const s3 = connectPhone(session.link, 'sp-3', SPECTATOR_JOIN_NAME);
    expect(s3.types()).toContain('reject');
    expect(s3.got.find((m) => m.t === 'reject')?.why).toBe('Too many spectators.');

    // s1 drops offline — BEFORE any tick runs, s4 should be admitted immediately
    s1.conn.close();
    expect(session.spectatorCount).toBe(1);

    const s4 = connectPhone(session.link, 'sp-4', SPECTATOR_JOIN_NAME);
    expect(s4.types()).toContain('welcome');
    expect(s4.views().at(-1)?.spectator).toBe(true);
    expect(session.spectatorCount).toBe(2);
    expect(session.spectators.has('sp-1')).toBe(false);
    expect(session.spectators.has('sp-4')).toBe(true);

    // Explicit leave frees a slot immediately
    s2.say({ t: 'leave' });
    expect(session.spectatorCount).toBe(1);
    expect(session.spectators.has('sp-2')).toBe(false);

    session.close();
  });

  it('prevents spectator joins from colliding with bot IDs or player IDs', async () => {
    const { session } = makeSession({
      autoJoinLocal: false,
      isBot: (id) => id.startsWith('bot-') || id.startsWith('ai-'),
    });
    await session.open();

    // Custom bot ID rejected on spectator join
    const aiSpec = connectPhone(session.link, 'ai-alpha', SPECTATOR_JOIN_NAME);
    expect(aiSpec.types()).toContain('reject');
    expect(aiSpec.got.find((m) => m.t === 'reject')?.why).toBe('That seat already belongs to a player.');

    // Existing player ID rejected on spectator join
    const p1 = connectPhone(session.link, 'p-1', 'Maya');
    expect(p1.types()).toContain('welcome');
    const p1AsSpec = connectPhone(session.link, 'p-1', SPECTATOR_JOIN_NAME);
    expect(p1AsSpec.types()).toContain('reject');
    expect(p1AsSpec.got.find((m) => m.t === 'reject')?.why).toBe('That seat already belongs to a player.');

    session.close();
  });

  it('supports Watch-only hosting vs Host & play local seat toggle cleanly', async () => {
    const { session } = makeSession({ autoJoinLocal: true });
    await session.open({ watchOnly: true });

    // No ghost player created in Watch-only mode
    expect(session.localPid).toBeNull();
    expect(session.watchOnly).toBe(true);
    expect(session.game!.players).toHaveLength(0);

    // Rejects spectator sentinel name for local seat
    expect(session.joinLocal(SPECTATOR_JOIN_NAME)).toBe('Choose a player name to join.');
    expect(session.localPid).toBeNull();

    // Toggle into Host & play
    expect(session.setWatchOnly(false, 'HostPlayer')).toBeNull();
    const pid = session.localPid;
    expect(pid).toBeTruthy();
    expect(session.watchOnly).toBe(false);
    expect(session.game!.players.map((p) => p.name)).toEqual(['HostPlayer']);
    expect(session.localView?.me).toBe(pid);

    // Reload restores localPid
    locks.held.clear();
    const second = makeSession({ autoJoinLocal: false });
    await second.session.open();
    expect(second.session.localPid).toBe(pid);
    expect(second.session.watchOnly).toBe(false);

    // Toggle back to Watch only removes player in lobby and persists null localPid
    second.session.setWatchOnly(true);
    expect(second.session.localPid).toBeNull();
    expect(second.session.watchOnly).toBe(true);
    expect(second.session.localView).toBeNull();
    expect(second.session.game!.players).toHaveLength(0);

    locks.held.clear();
    const third = makeSession({ autoJoinLocal: true });
    await third.session.open();
    expect(third.session.localPid).toBeNull();
    expect(third.session.watchOnly).toBe(true);

    session.close();
    second.session.close();
    third.session.close();
  });

  it('fences stale phone-leader skip/advance commands in both strict and real-time modes', async () => {
    // 1) Strict turn-based mode
    const { session: strict } = makeSession({ autoJoinLocal: false, strictLeaderAt: true });
    await strict.open();
    const p1 = connectPhone(strict.link, 'p1', 'Alice');
    const p2 = connectPhone(strict.link, 'p2', 'Bob');
    expect(p1.types()).toContain('welcome');
    expect(p2.types()).toContain('welcome');

    // Non-leader ignored
    p2.say({ t: 'host', cmd: 'start', at: strict.game!.at });
    expect(strict.game!.phase).toBe('lobby');

    // Leader starts
    p1.say({ t: 'host', cmd: 'start', at: strict.game!.at });
    expect(strict.game!.phase).toBe('play');
    const turn1 = strict.game!.turn;
    const at1 = strict.game!.at;

    // Unfenced skip rejected
    p1.say({ t: 'host', cmd: 'skip' });
    expect(strict.game!.turn).toBe(turn1);

    // Wrong phase rejected
    p1.say({ t: 'host', cmd: 'skip', phase: 'lobby', at: at1 });
    expect(strict.game!.turn).toBe(turn1);

    // Valid fenced skip succeeds
    p1.say({ t: 'host', cmd: 'skip', id: strict.game!.id, phase: 'play', round: 1, turn: turn1, at: at1 });
    expect(strict.game!.turn).toBe(turn1 + 1);

    // Wait past skip debounce; replaying the stale fence from turn1 is STILL rejected!
    vi.advanceTimersByTime(1000);
    p1.say({ t: 'host', cmd: 'skip', id: strict.game!.id, phase: 'play', round: 1, turn: turn1, at: at1 });
    expect(strict.game!.turn).toBe(turn1 + 1);
    strict.close();
    locks.held.clear();

    // 2) Real-time mode (strictLeaderAt: false + step fence)
    const { session: rt } = makeSession({ autoJoinLocal: false, strictLeaderAt: false, useStepFence: true });
    await rt.open();
    const r1 = connectPhone(rt.link, 'r1', 'Cara');
    r1.say({ t: 'host', cmd: 'start', at: rt.game!.at });
    expect(rt.game!.phase).toBe('play');
    const stepStartAt = rt.game!.at;

    // Concurrent action bumps `at` within the same step
    r1.say({ t: 'hit' });
    expect(rt.game!.at).toBe(stepStartAt + 1);

    // Skip sent with earlier `at` from the SAME step still succeeds
    r1.say({ t: 'host', cmd: 'skip', phase: 'play', step: 1, at: stepStartAt });
    expect(rt.game!.step).toBe(2);

    // Now step 2 started at a higher floor; stale skip with step 1 OR old `at` is rejected
    vi.advanceTimersByTime(1000);
    r1.say({ t: 'host', cmd: 'skip', phase: 'play', step: 1, at: stepStartAt });
    expect(rt.game!.step).toBe(2);
    r1.say({ t: 'host', cmd: 'skip', at: stepStartAt });
    expect(rt.game!.step).toBe(2);

    rt.close();
  });

  it('throttles non-urgent saves, flushes on phase change/flushSave, and tracks saveFailed reactively', async () => {
    let shouldFail: 'ok' | 'false' | 'throw' = 'ok';
    const { session, saveSpy } = makeSession({
      autoJoinLocal: false,
      saveThrottleMs: 1000,
      saveImpl: (g, room, localPid) => {
        if (shouldFail === 'false') return false;
        if (shouldFail === 'throw') throw new Error('QuotaExceededError');
        return keepGameLocal(KEY, g, room, localPid ?? null);
      },
    });
    await session.open();
    const p1 = connectPhone(session.link, 'p1', 'Alice');
    session.start();
    saveSpy.mockClear();

    // 5 rapid non-urgent actions trigger 0 immediate saves
    for (let i = 0; i < 5; i++) p1.say({ t: 'hit' });
    expect(session.game!.hits).toBe(5);
    expect(saveSpy).toHaveBeenCalledTimes(0);

    // Advancing 1000ms flushes exactly 1 throttled save
    vi.advanceTimersByTime(1000);
    expect(saveSpy).toHaveBeenCalledTimes(1);

    // Schedule another save, then flushSave() explicitly -> saves once and cancels pending timer
    p1.say({ t: 'hit' });
    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(session.flushSave()).toBe(true);
    expect(saveSpy).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2000);
    expect(saveSpy).toHaveBeenCalledTimes(2);

    // Storage returning false sets saveFailed = true
    shouldFail = 'false';
    expect(session.flushSave()).toBe(false);
    expect(session.saveFailed).toBe(true);

    // Storage throwing also sets saveFailed = true without crashing
    shouldFail = 'throw';
    expect(session.flushSave()).toBe(false);
    expect(session.saveFailed).toBe(true);

    // Storage recovering clears saveFailed = false
    shouldFail = 'ok';
    expect(session.flushSave()).toBe(true);
    expect(session.saveFailed).toBe(false);

    // Phase change (play -> over) flushes immediately without waiting for throttle
    saveSpy.mockClear();
    p1.say({ t: 'hit', finish: true });
    expect(session.game!.phase).toBe('over');
    expect(saveSpy).toHaveBeenCalledTimes(1);

    session.close();
  });

  it('coalesces non-urgent broadcasts in tick and microtask modes and broadcasts immediately on phase changes', async () => {
    // 1) Tick-coalesced mode
    const { session: tickSess } = makeSession({
      autoJoinLocal: false,
      broadcastMode: 'tick',
      tickMs: 200,
    });
    await tickSess.open();
    const p1 = connectPhone(tickSess.link, 'p1', 'Alice');
    tickSess.start();
    const viewsAfterStart = p1.views().length;

    // 4 rapid non-urgent hits produce 0 immediate broadcasts
    p1.say({ t: 'hit' });
    p1.say({ t: 'hit' });
    p1.say({ t: 'hit' });
    p1.say({ t: 'hit' });
    expect(tickSess.game!.hits).toBe(4);
    expect(p1.views().length).toBe(viewsAfterStart);

    // Next 200ms tick flushes a single coalesced broadcast with hits=4
    vi.advanceTimersByTime(200);
    expect(p1.views().length).toBe(viewsAfterStart + 1);
    expect(p1.views().at(-1)?.hits).toBe(4);

    // Phase transition (pause) broadcasts immediately without waiting for tick
    tickSess.pause();
    expect(p1.views().length).toBe(viewsAfterStart + 2);
    expect(p1.views().at(-1)?.paused).toBe(true);
    tickSess.close();
    locks.held.clear();

    // 2) Microtask-coalesced mode
    const { session: microSess } = makeSession({
      autoJoinLocal: false,
      broadcastMode: 'microtask',
    });
    await microSess.open();
    const m1 = connectPhone(microSess.link, 'm1', 'Ben');
    microSess.start();
    const beforeMicro = m1.views().length;
    m1.say({ t: 'hit' });
    m1.say({ t: 'hit' });
    m1.say({ t: 'hit' });
    expect(m1.views().length).toBe(beforeMicro);
    await Promise.resolve();
    expect(m1.views().length).toBe(beforeMicro + 1);
    expect(m1.views().at(-1)?.hits).toBe(3);
    microSess.close();
  });

  it('guards early-end history recording with !link.passed and avoids double-recording on finish', async () => {
    const entries: { finished: boolean; phase: string }[] = [];
    const { session: handed } = makeSession({
      autoJoinLocal: true,
      history: (g, finished) => entries.push({ finished, phase: g.phase }),
    });
    await handed.open();
    handed.start();
    handed.link.passed = true;
    handed.close();
    expect(entries).toEqual([]);

    // Normal mid-game close records unfinished history once
    locks.held.clear();
    const { session: manual } = makeSession({
      autoJoinLocal: true,
      history: (g, finished) => entries.push({ finished, phase: g.phase }),
    });
    await manual.open();
    manual.start();
    manual.close();
    expect(entries).toEqual([{ finished: false, phase: 'play' }]);

    // Finished game records once on transition to over, never again on close
    entries.length = 0;
    locks.held.clear();
    const { session: done } = makeSession({
      autoJoinLocal: false,
      history: (g, finished) => entries.push({ finished, phase: g.phase }),
    });
    await done.open();
    const p1 = connectPhone(done.link, 'p1', 'Alice');
    done.start();
    p1.say({ t: 'hit', finish: true });
    expect(done.game!.phase).toBe('over');
    done.close();
    expect(entries).toEqual([{ finished: true, phase: 'over' }]);
  });

  it('prevents concurrent open() re-entry during async beforeOpen', async () => {
    let releaseBeforeOpen!: () => void;
    const beforeOpen = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseBeforeOpen = resolve;
        }),
    );
    const { session } = makeSession({ autoJoinLocal: false, beforeOpen });

    const first = session.open();
    // Yield so `link.own()` finishes and execution pauses inside `beforeOpen`.
    await Promise.resolve();
    await Promise.resolve();
    expect(beforeOpen).toHaveBeenCalledTimes(1);

    // Concurrent open() while `beforeOpen` is still pending must be a no-op.
    const second = session.open();
    await second;
    expect(beforeOpen).toHaveBeenCalledTimes(1);
    expect(session.game).toBeNull();

    releaseBeforeOpen();
    await first;
    expect(session.game).not.toBeNull();
    expect(session.game!.phase).toBe('lobby');
    expect(locks.held.size).toBe(1);

    session.close();
    await Promise.resolve();
    expect(locks.held.size).toBe(0);
  });

  it('releases the Web Lock and resets opening when beforeOpen rejects', async () => {
    let shouldFail = true;
    const beforeOpen = vi.fn(async () => {
      if (shouldFail) throw new Error('IndexedDB unavailable');
    });
    const { session } = makeSession({ autoJoinLocal: false, beforeOpen });

    await expect(session.open()).rejects.toThrow('IndexedDB unavailable');
    await Promise.resolve();
    expect(session.game).toBeNull();
    expect(locks.held.size).toBe(0);

    // Subsequent open() can acquire the lock and open normally.
    shouldFail = false;
    await session.open();
    expect(session.game).not.toBeNull();
    expect(session.game!.phase).toBe('lobby');
    expect(locks.held.size).toBe(1);

    session.close();
    await Promise.resolve();
    expect(locks.held.size).toBe(0);
  });

  it('starts a fresh lobby on the switched code instead of resuming a stale saved mid-game', async () => {
    // Seed a stale saved mid-game in localStorage for `toy-room`.
    const { session: oldSess } = makeSession({ autoJoinLocal: false });
    await oldSess.open();
    const p1 = connectPhone(oldSess.link, 'p-stale', 'StalePlayer');
    oldSess.start();
    p1.say({ t: 'hit', urgent: true });
    expect(oldSess.game!.phase).toBe('play');
    expect(oldSess.game!.hits).toBe(1);
    const staleRoomId = oldSess.link.room;
    // Simulate previous tab gone (lock released, stale save left in localStorage).
    locks.held.clear();

    // SwitchGame wrote a switch ticket for `toy-room` with valid 4-letter code `WXZB`.
    saveSwitchCode('toy-room' as GameId, 'WXZB');

    const seenOld: (ToyGame | null)[] = [];
    const { session: switched } = makeSession({
      autoJoinLocal: false,
      beforeOpen: (old) => {
        seenOld.push(old);
      },
    });
    await switched.open();

    expect(seenOld).toEqual([null]);
    expect(switched.game).not.toBeNull();
    expect(switched.game!.code).toBe('WXZB');
    expect(switched.game!.phase).toBe('lobby');
    expect(switched.game!.players).toHaveLength(0);
    expect(switched.game!.hits).toBe(0);
    expect(switched.link.room).not.toBe(staleRoomId);

    switched.close();
    oldSess.close();
  });
});
