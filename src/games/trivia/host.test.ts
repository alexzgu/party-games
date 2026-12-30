import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as L from './logic';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { newKey, proofOf } from '../../lib/room/seats';
import type { HostCmd } from './protocol';
import type { View } from './view';
import { view } from './view';

type Handlers = Record<string, (x?: unknown) => void>;

const wire = vi.hoisted(() => ({ peer: {} as Handlers }));

vi.mock('../../lib/room/net', async (original) => ({
  ...(await original<typeof import('../../lib/room/net')>()),
  makePeer: () => {
    const on: Handlers = {};
    wire.peer = on;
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

/** A remote data connection. Keep the real admission, seat proof and message dispatch. */
async function connect(pid: string, name: string, key = newKey()) {
  const handlers: Handlers = {};
  const messages: { t: string; v?: View; room?: string; nonce?: string }[] = [];
  const send = (msg: object) => handlers.data?.(msg);
  const close = () => { conn.open = false; handlers.close?.(); };
  const conn = {
    open: true, close,
    on: (event: string, f: Handlers[string]) => { handlers[event] = f; },
    send: (msg: typeof messages[number]) => { messages.push(structuredClone(msg)); },
  };
  wire.peer.connection(conn);
  send({ t: 'hello', pid, name, keys: 1 });
  const reply = messages.at(-1);
  if (reply?.t === 'enrol') send({ t: 'key', key });
  if (reply?.t === 'prove') {
    const mac = await proofOf(key, { room: reply.room!, nonce: reply.nonce!, host: '', phone: '' });
    send({ t: 'proof', macs: [mac] });
    await vi.waitFor(() => expect(messages.some((m) => m.t === 'welcome')).toBe(true));
  }
  expect(messages.some((m) => m.t === 'welcome')).toBe(true);
  return {
    key, send, close, messages,
    view: () => messages.findLast((m) => m.t === 'view')!.v!,
    cmd: (cmd: HostCmd, at = messages.findLast((m) => m.t === 'view')!.v!.at) => send({ t: 'host', cmd, at }),
  };
}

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
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Smarty Pants host local seat', () => {
  it('auto-seats one online creator, persists the seat, and opens idempotently', async () => {
    const { host, store } = await freshHost();
    await Promise.all([host.open(), host.open()]);
    const pid = host.localPid!;
    expect(pid).toBeTruthy();
    expect([...host.online]).toEqual([pid]);
    expect(host.game!.players.map((p) => p.pid)).toEqual([pid]);
    expect(host.localView).toMatchObject({ phase: 'lobby', hostPid: pid });
    expect(store.loadRoom()).toMatchObject({ localPid: pid, game: { players: host.game!.players } });

    await host.open();
    expect(host.joinLocal('Other')).toBeNull();
    expect(host.game!.players.map((p) => p.pid)).toEqual([pid]);
    expect(host.localPid).toBe(pid);

    host.close();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(store.loadRoom()).toEqual({ game: null, room: '', localPid: null });
  });

  it('submits local answers through HostLink and scores points on reveal', async () => {
    const { host } = await freshHost();
    await host.open();

    expect(host.addBot()).toBeNull();
    const pid = host.localPid!;

    host.controlHere('start');
    expect(host.game!.phase).toBe('category');
    expect(host.localView?.phase).toBe('category');

    // Advance into the answer phase (past skip debounce).
    vi.advanceTimersByTime(1000);
    host.controlHere('skip');
    expect(host.game!.phase).toBe('answer');

    // While paused, answerLocal does nothing.
    host.controlHere('pause');
    const right = host.game!.round!.q.right;
    host.answerLocal(right);
    expect(host.game!.round!.answers[pid]).toBeUndefined();

    // Resume and answer with the right choice.
    host.controlHere('pause');
    vi.advanceTimersByTime(1000);
    host.answerLocal(right);
    expect(host.game!.round!.answers[pid]?.choice).toBe(right);
    expect(host.localView?.mine).toBe(right);
    // Shared host view never leaks which choice was picked before reveal.
    expect(view(host.game!, Date.now()).mine).toBeUndefined();

    // Advance to reveal and check local score gain.
    vi.advanceTimersByTime(1000);
    host.controlHere('skip');
    expect(host.game!.phase).toBe('reveal');
    expect(host.localView?.phase).toBe('reveal');
    const gain = host.localView?.result?.gains.find((g) => g.pid === pid);
    expect(gain?.points).toBe(975);
    expect(host.game!.players.find((p) => p.pid === pid)?.score).toBe(gain!.points);

    host.close();
  });

  it('leaves local seat and reclaims the same seat (and score) on rejoin mid-game', async () => {
    const { host, store } = await freshHost();
    await host.open();

    // Lobby leave drops the seat cleanly.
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
    host.controlHere('start');
    vi.advanceTimersByTime(1000);
    host.controlHere('skip'); // category -> answer
    const right = host.game!.round!.q.right;
    host.answerLocal(right);
    vi.advanceTimersByTime(1000);
    host.controlHere('skip'); // answer -> reveal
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
    expect(first.host.addBot()).toBeNull();
    const pid = first.host.localPid!;
    const name = first.host.game!.players[0].name;
    first.host.controlHere('start');
    expect(first.store.loadRoom().localPid).toBe(pid);

    // Simulate page reload (without calling close(), just a fresh module instance).
    const reloaded = await freshHost();
    await reloaded.host.open();
    expect(reloaded.host.localPid).toBe(pid);
    expect(reloaded.host.online.has(pid)).toBe(true);
    expect(reloaded.host.localView?.phase).toBe('category');
    expect(reloaded.host.localView?.players.find((p) => p.pid === pid)?.name).toBe(name);

    reloaded.host.close();
  });

  it('does not auto-seat a saved room after the creator explicitly steps out', async () => {
    const first = await freshHost();
    await first.host.open();
    first.host.leaveLocal();
    const saved = first.store.loadRoom();
    expect(saved).toMatchObject({ localPid: null, game: { phase: 'lobby', players: [] } });

    const reloaded = await freshHost();
    await reloaded.host.open();
    expect(reloaded.host.game!.code).toBe(saved.game!.code);
    expect(reloaded.host.localPid).toBeNull();
    expect(reloaded.host.localView).toBeNull();
    expect(reloaded.host.online.size).toBe(0);
    expect(reloaded.store.loadRoom().localPid).toBeNull();
    reloaded.host.close();
  });

  it('keeps a legacy room without a saved localPid unseated', async () => {
    localStorage.setItem('hr:trivia:host', JSON.stringify(L.newGame('legacy', 'BCDF', L.DEFAULT_SETTINGS)));
    const { host } = await freshHost();
    await host.open();
    expect(host.game!.id).toBe('legacy');
    expect(host.localPid).toBeNull();
    expect(host.game!.players).toEqual([]);
    host.close();
  });

  it('clears localPid, localView, and lastLocalPid when the local seat is kicked', async () => {
    const { host, store } = await freshHost();
    await host.open();

    const pid = host.localPid!;
    expect(host.addBot()).toBeNull();
    expect(host.addBot()).toBeNull();
    host.controlHere('start');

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
    const savedBefore = localStorage.getItem('hr:trivia:host');
    expect(savedBefore).toBeTruthy();

    const second = await freshHost();
    // Call close() before open() has attached a game: saved storage stays untouched.
    second.host.close();
    expect(localStorage.getItem('hr:trivia:host')).toBe(savedBefore);

    first.host.close();
  });
});

describe('Smarty Pants remote roles', () => {
  it('admits multiple watchers without seats and broadcasts only public quiz state', async () => {
    const { host } = await freshHost();
    await host.open();
    const player = await connect('player', 'Player');
    const watcher = await connect('watcher', SPECTATOR_JOIN_NAME);
    const second = await connect('other-watcher', SPECTATOR_JOIN_NAME);
    const creator = host.localPid!;
    expect(host.game!.players.map((p) => p.pid)).toEqual([creator, 'player']);
    expect(watcher.view()).toMatchObject({ phase: 'lobby', spectator: true, hostPid: creator, canStart: false });
    watcher.cmd('start');
    expect(host.game!.phase).toBe('lobby');

    host.controlHere('start');
    expect(watcher.view()).toMatchObject({ phase: 'category', spectator: true });
    expect(watcher.view().answers).toBeUndefined();
    vi.advanceTimersByTime(L.CATEGORY_MS);
    const { at, n } = watcher.view();
    const right = host.game!.round!.q.right;
    const message = { t: 'answer', at, n, choice: right };
    host.answerLocal(right);
    watcher.send(message);
    second.send(message);
    watcher.cmd('skip');
    expect(host.game!.phase).toBe('answer');
    expect(Object.keys(host.game!.round!.answers)).toEqual([creator]);
    for (const peer of [watcher, second, player]) {
      expect(peer.view()).toMatchObject({ phase: 'answer', answered: [creator], answers: host.game!.round!.q.answers });
      expect(peer.view()).not.toHaveProperty('mine');
      expect(peer.view()).not.toHaveProperty('result');
      expect(JSON.stringify(peer.view())).not.toMatch(/"right"|"choice"|"gains"|"counts"/);
    }

    watcher.close();
    vi.advanceTimersByTime(250);
    const returned = await connect('watcher', SPECTATOR_JOIN_NAME, watcher.key);
    expect(returned.view()).toMatchObject({ phase: 'answer', spectator: true, answered: [creator] });
    expect(returned.view()).not.toHaveProperty('mine');

    player.send({ ...message, at: at - 1 });
    expect(player.messages.at(-1)).toEqual({ t: 'refused', m: 'answer' });
    expect(host.game!.round!.answers.player).toBeUndefined();
    player.send(message);
    expect(returned.view()).toMatchObject({ phase: 'reveal', result: { right } });
    expect(second.view()).toMatchObject({ phase: 'reveal', result: { right } });
    expect(returned.view()).not.toHaveProperty('mine');
    second.send({ t: 'leave' });
    expect(host.online.has('other-watcher')).toBe(false);
    expect(host.game!.players.map((p) => p.pid)).toEqual([creator, 'player']);
    host.close();
  });

  it('authorizes the oldest online human across drops, proven rejoin, and rematch', async () => {
    const { host } = await freshHost();
    await host.open();
    expect(host.addBot()).toBeNull(); // Older than either remote human.
    const bot = host.game!.players[1].pid;
    const oldest = await connect('oldest', 'Oldest');
    const younger = await connect('younger', 'Younger');
    const watcher = await connect('watcher', SPECTATOR_JOIN_NAME);
    const question = 'Shapes | How many sides does a hexagon have? | Six | Four | Five | Seven';
    localStorage.setItem('hr:custom:trivia', JSON.stringify([
      { id: 'shapes', name: 'Shapes', blurb: 'Shape questions', questions: [question] },
    ]));
    host.settings({ ...L.DEFAULT_SETTINGS, packs: ['shapes'] });

    oldest.cmd('start');
    expect(host.game!.phase).toBe('lobby');
    host.leaveLocal();
    expect(oldest.view().canStart).toBe(true);
    host.settings({ ...L.DEFAULT_SETTINGS, packs: [] });
    expect(oldest.view()).toMatchObject({ hostPid: 'oldest', canStart: false });
    oldest.cmd('start');
    expect(host.game!.phase).toBe('lobby');
    host.settings({ ...L.DEFAULT_SETTINGS, packs: ['shapes'] });
    expect(oldest.view()).toMatchObject({ hostPid: 'oldest', canStart: true });
    expect(host.canControlHere).toBe(false);
    host.controlHere('start');
    younger.cmd('start');
    host.link.act(bot, { t: 'host', cmd: 'start', at: host.game!.at });
    expect(host.game!.phase).toBe('lobby');

    oldest.close();
    younger.cmd('start'); // The old UI view does not delay host-side succession.
    expect(host.game!.phase).toBe('lobby');
    expect(host.startGate.pending).toBeTruthy();
    host.startGate.confirm(host.startGate.pending, () => host.controlHere('start'));
    expect(host.game!.phase).toBe('category');
    expect(younger.view().hostPid).toBe('younger');
    expect(host.game!.questions.map((q) => q.question)).toEqual(['How many sides does a hexagon have?']);
    const returned = await connect('oldest', 'Oldest', oldest.key);
    expect(younger.view().hostPid).toBe('oldest');
    younger.cmd('pause');
    watcher.cmd('pause');
    expect(host.game!.paused).toBeNull();
    returned.cmd('pause');
    expect(host.game!.paused).not.toBeNull();
    returned.cmd('pause');
    expect(host.game!.paused).toBeNull();
    returned.cmd('rematch');
    expect(host.game!.phase).toBe('category');

    vi.advanceTimersByTime(L.CATEGORY_MS);
    returned.cmd('skip', host.game!.at - 1); // A delayed command cannot advance the new phase.
    expect(host.game!.phase).toBe('answer');
    returned.cmd('skip');
    expect(host.game!.phase).toBe('reveal');
    expect(returned.view().last).toBe(true);
    vi.advanceTimersByTime(1000);
    returned.cmd('skip');
    expect(host.game!.phase).toBe('over');
    const finished = host.game!;
    younger.cmd('rematch');
    watcher.cmd('rematch');
    expect(host.game).toBe(finished);
    returned.cmd('rematch');
    expect(host.game).toMatchObject({ code: finished.code, phase: 'lobby', asked: finished.asked });
    expect(host.game!.id).not.toBe(finished.id);
    expect(host.game!.players.map(({ pid, score }) => [pid, score])).toEqual([[bot, 0], ['oldest', 0], ['younger', 0]]);
    expect(watcher.view()).toMatchObject({ phase: 'lobby', spectator: true });

    returned.close();
    vi.advanceTimersByTime(250);
    expect(younger.view().hostPid).toBe('younger');
    younger.close();
    vi.advanceTimersByTime(250);
    expect(watcher.view().hostPid).toBeNull();
    host.close();
  });

  it('suppresses early-end History when the room was passed on, and logs normally otherwise', async () => {
    const { history } = await import('../../lib/history');
    const closeAfterRound = async (passed: boolean) => {
      const { host } = await freshHost();
      await host.open();
      expect(host.addBot()).toBeNull();
      host.controlHere('start');
      vi.advanceTimersByTime(1000);
      host.controlHere('skip'); // category -> answer
      host.answerLocal(host.game!.round!.q.right);
      vi.advanceTimersByTime(1000);
      host.controlHere('skip'); // answer -> reveal
      expect(host.game!.results).toHaveLength(1);
      expect(host.game!.phase).not.toBe('over');
      host.link.passed = passed;
      host.close();
    };

    await closeAfterRound(true);
    expect(history()).toHaveLength(0);

    await closeAfterRound(false);
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ game: 'trivia', finished: false });
  });
});
