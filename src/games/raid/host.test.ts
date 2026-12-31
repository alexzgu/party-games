import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { history } from '../../lib/history';
import { botLevel } from '../../lib/room/botLevel.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { newKey, proofOf } from '../../lib/room/seats';
import * as L from './logic';
import { StrikeBatcher } from './player.svelte';
import { MAX_SPECTATORS } from './state';
import type { PhoneView } from './view';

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

async function tryConnect(pid: string, name: string, key = newKey()) {
  const handlers: Handlers = {};
  const messages: { t: string; v?: PhoneView; room?: string; nonce?: string; why?: string }[] = [];
  const send = (msg: object) => handlers.data?.(msg);
  const close = () => { conn.open = false; handlers.close?.(); };
  const conn = {
    open: true,
    close,
    on: (event: string, f: Handlers[string]) => { handlers[event] = f; },
    send: (msg: (typeof messages)[number]) => { messages.push(structuredClone(msg)); },
  };
  wire.peer.connection(conn);
  send({ t: 'hello', pid, name, keys: 1 });
  const reply = messages.at(-1);
  if (reply?.t === 'enrol') send({ t: 'key', key });
  if (reply?.t === 'prove') {
    const mac = await proofOf(key, { room: reply.room!, nonce: reply.nonce!, host: '', phone: '' });
    send({ t: 'proof', macs: [mac] });
    await vi.waitFor(() => expect(messages.some((m) => m.t === 'welcome' || m.t === 'reject')).toBe(true));
  }
  return {
    key,
    send,
    close,
    messages,
    welcomed: messages.some((m) => m.t === 'welcome'),
    rejected: messages.find((m) => m.t === 'reject')?.why ?? null,
    view: () => messages.findLast((m) => m.t === 'view')?.v,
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
  const [{ host }, { phone }, store] = await Promise.all([
    import('./host.svelte'),
    import('./player.svelte'),
    import('./store'),
  ]);
  return { host, phone, store };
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

describe('Raid Night host room session', () => {
  it('enforces the 16-spectator cap (16 admitted, 17th rejected) and gives spectators read-only views', async () => {
    const { host } = await freshHost();
    await host.open();

    const specs = [];
    for (let i = 1; i <= MAX_SPECTATORS; i++) {
      const c = await tryConnect(`spec-${i}`, SPECTATOR_JOIN_NAME);
      expect(c.welcomed, `spectator ${i}`).toBe(true);
      expect(c.view()?.spectator).toBe(true);
      expect(c.view()?.you).toBeNull();
      specs.push(c);
    }
    expect(host.spectatorCount).toBe(MAX_SPECTATORS);

    // 17th spectator rejected
    const over = await tryConnect('spec-17', SPECTATOR_JOIN_NAME);
    expect(over.welcomed).toBe(false);
    expect(over.rejected).toBe('Too many spectators.');

    // Spectators cannot send combat actions or host commands
    host.start();
    const hpBefore = host.game!.boss!.hp;
    specs[0].send({ t: 'act', act: 'strike', count: 4, at: host.game!.at });
    specs[0].send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.boss!.hp).toBe(hpBefore);
    expect(host.game!.paused).toBeNull();

    host.close();
  });

  it('hands phone-leader controls to the oldest online human phone when host watches', async () => {
    const { host } = await freshHost();
    await host.open();

    // Host switches to "Just watch"
    host.seat.leave();
    expect(host.seat.pid).toBe('');

    const p1 = await tryConnect('human-1', 'Maya');
    const p2 = await tryConnect('human-2', 'Leo');
    expect(p1.welcomed).toBe(true);
    expect(p2.welcomed).toBe(true);

    expect(p1.view()?.hostPid).toBe('human-1');
    expect(p1.view()?.canStart).toBe(true);
    expect(p2.view()?.canStart).toBe(false);

    // Non-leader cannot start
    p2.send({ t: 'host', cmd: 'start', at: host.game!.at });
    expect(host.game!.phase).toBe('lobby');

    // Leader starts, pauses, resumes, and triggers rematch after over
    p1.send({ t: 'host', cmd: 'start', at: host.game!.at });
    expect(host.game!.phase).toBe('battle');

    p1.send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.paused).not.toBeNull();
    p1.send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.paused).toBeNull();

    // Force victory and verify leader can rematch
    const lowBoss = { ...host.game!, boss: { ...host.game!.boss!, hp: 1 } };
    host.game = lowBoss;
    p1.send({ t: 'act', act: 'strike', count: 1, at: host.game!.at });
    expect(host.game!.phase).toBe('over');

    p1.send({ t: 'host', cmd: 'rematch', at: host.game!.at });
    expect(host.game!.phase).toBe('lobby');

    host.close();
  });

  it('excludes host.seat.pid from kicking (UI list and host.kick guard)', async () => {
    const { host } = await freshHost();
    await host.open();
    const selfPid = host.seat.pid;
    expect(selfPid).toBeTruthy();

    const guest = await tryConnect('guest-1', 'Sam');
    expect(guest.welcomed).toBe(true);

    // kickablePlayers excludes host.seat.pid
    expect(L.kickablePlayers(host.game!, selfPid).map((p) => p.pid)).toEqual(['guest-1']);

    // host.kick(selfPid) is a strict no-op
    host.kick(selfPid);
    expect(host.game!.players.some((p) => p.pid === selfPid)).toBe(true);
    expect(host.game!.kicked).not.toContain(selfPid);

    // Kicking another player works normally
    host.kick('guest-1');
    expect(host.game!.kicked).toContain('guest-1');

    host.close();
  });

  it('suppresses early-end History logging when link.passed is true (host handover)', async () => {
    const { host } = await freshHost();
    await host.open();
    host.settings({ boss: 'wyrm', difficulty: 'normal' });
    host.start();

    // Land a strike so the battle has progress worth recording
    host.link.act(host.seat.pid, { t: 'act', act: 'strike', count: 1, at: host.game!.at });
    expect(host.game!.boss!.hp).toBeLessThan(host.game!.boss!.maxHp);

    // Simulate handover: mark link.passed = true before close -> MUST NOT record early end
    Object.defineProperty(host.link, 'passed', { value: true, configurable: true });
    host.close();
    expect(history().filter((e) => e.game === 'raid')).toHaveLength(0);

    // Now open a fresh battle and close normally without handover -> SHOULD record early end
    const second = await freshHost();
    await second.host.open();
    second.host.settings({ boss: 'kraken', difficulty: 'normal' });
    second.host.start();
    second.host.link.act(second.host.seat.pid, { t: 'act', act: 'strike', count: 1, at: second.host.game!.at });
    second.host.close();

    const entries = history().filter((e) => e.game === 'raid');
    expect(entries).toHaveLength(1);
    expect(entries[0].finished).toBe(false);
    expect(entries[0].title).toContain('Glitch Kraken');
  });

  it('batches rapid Strike taps every 200ms up to count 4', () => {
    const sent: number[] = [];
    const batcher = new StrikeBatcher((count) => sent.push(count), 200);

    batcher.tap();
    batcher.tap();
    batcher.tap();
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(200);
    expect(sent).toEqual([3]);

    // 4 taps flush immediately without waiting for 200ms
    batcher.tap();
    batcher.tap();
    batcher.tap();
    batcher.tap();
    expect(sent).toEqual([3, 4]);
  });

  it('runs a full simulated boss battle with bots and terminates cleanly', async () => {
    botLevel.set('hard');
    const { host } = await freshHost();
    await host.open();
    host.seat.leave(); // pure bot party simulation
    host.settings({ boss: 'titan', difficulty: 'normal' });

    expect(host.addBot()).toBeNull();
    expect(host.addBot()).toBeNull();
    expect(host.addBot()).toBeNull();
    expect(host.game!.players).toHaveLength(3);

    host.start();
    expect(host.game!.phase).toBe('battle');

    // Step through up to 4 minutes of game time in 200ms ticks (async so microtask deliveries flush!)
    let ticks = 0;
    while (host.game!.phase === 'battle' && ticks < 1200) {
      await vi.advanceTimersByTimeAsync(200);
      ticks++;
    }

    expect(host.game!.phase).toBe('over');
    expect(['victory', 'defeat']).toContain(host.game!.outcome);
    expect(host.game!.outcome).toBe('victory');
    expect(L.mvpAwards(host.game!).length).toBeGreaterThan(0);

    // Finished battle was recorded in History
    const entries = history().filter((e) => e.game === 'raid');
    expect(entries).toHaveLength(1);
    expect(entries[0].finished).toBe(true);
    expect(entries[0].title).toContain('Clockwork Titan');

    host.close();
  });

  it('throttles localStorage writes and coalesces broadcasts during rapid combat strikes', async () => {
    const { host } = await freshHost();
    await host.open({ watchOnly: true });
    const p1 = await tryConnect('p1', 'Nova');
    const p2 = await tryConnect('p2', 'Rex');
    expect(p1.welcomed).toBe(true);
    expect(p2.welcomed).toBe(true);

    host.settings({ boss: 'wyrm', difficulty: 'normal' });
    host.start();
    expect(host.game!.phase).toBe('battle');

    const setItemSpy = vi.spyOn(localStorage, 'setItem');
    setItemSpy.mockClear();
    const p1ViewsBefore = p1.messages.filter((m) => m.t === 'view').length;
    const p2ViewsBefore = p2.messages.filter((m) => m.t === 'view').length;

    // Rapid actions from both players in the same tick
    p1.send({ t: 'act', act: 'strike', count: 2, at: host.game!.at });
    p2.send({ t: 'act', act: 'strike', count: 2, at: host.game!.at });
    p1.send({ t: 'act', act: 'shield', at: host.game!.at });
    p2.send({ t: 'act', act: 'shield', at: host.game!.at });

    // Game state updated immediately, but 0 synchronous localStorage writes and 0 immediate fan-out broadcasts!
    expect(host.game!.boss!.hp).toBeLessThan(host.game!.boss!.maxHp);
    expect(setItemSpy).toHaveBeenCalledTimes(0);
    expect(p1.messages.filter((m) => m.t === 'view').length).toBe(p1ViewsBefore);
    expect(p2.messages.filter((m) => m.t === 'view').length).toBe(p2ViewsBefore);

    // One 200ms tick coalesces all 4 actions into exactly 1 broadcast per phone (still 0 localStorage saves)
    vi.advanceTimersByTime(200);
    expect(p1.messages.filter((m) => m.t === 'view').length).toBe(p1ViewsBefore + 1);
    expect(p2.messages.filter((m) => m.t === 'view').length).toBe(p2ViewsBefore + 1);
    expect(setItemSpy).toHaveBeenCalledTimes(0);

    // After 1000ms save throttle elapses, exactly 1 localStorage write occurs
    vi.advanceTimersByTime(800);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    // Phase change (pause) flushes save and broadcast immediately
    setItemSpy.mockClear();
    const p1ViewsPrePause = p1.messages.filter((m) => m.t === 'view').length;
    host.pause();
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(p1.messages.filter((m) => m.t === 'view').length).toBe(p1ViewsPrePause + 1);
    expect(p1.view()?.paused).toBe(true);

    host.close();
  });

  it('fences stale phone-leader skip commands across boss callouts while allowing strikes during the same callout', async () => {
    const { host } = await freshHost();
    await host.open({ watchOnly: true });
    const leader = await tryConnect('lead-1', 'Aria');
    const ally = await tryConnect('ally-2', 'Kai');
    expect(leader.welcomed).toBe(true);
    expect(ally.welcomed).toBe(true);

    leader.send({ t: 'host', cmd: 'start', id: host.game!.id, phase: 'lobby', at: host.game!.at });
    expect(host.game!.phase).toBe('battle');

    const firstCallId = host.game!.callout!.id;
    const firstCallAt = host.game!.at;

    // Unfenced skip (no at/calloutId/phase/id) is rejected
    leader.send({ t: 'host', cmd: 'skip' });
    expect(host.game!.callout!.id).toBe(firstCallId);

    // Ally strikes during the same callout, bumping g.at
    ally.send({ t: 'act', act: 'strike', count: 1, at: host.game!.at });
    expect(host.game!.at).toBeGreaterThan(firstCallAt);

    // Leader's skip captured before the strike STILL succeeds for the SAME callout!
    leader.send({
      t: 'host',
      cmd: 'skip',
      id: host.game!.id,
      phase: 'battle',
      at: firstCallAt,
      calloutId: firstCallId,
    });
    const secondCallId = host.game!.callout!.id;
    expect(secondCallId).toBeGreaterThan(firstCallId);

    // Wait past skip debounce; replaying the stale skip from firstCallId is rejected!
    vi.advanceTimersByTime(1000);
    leader.send({
      t: 'host',
      cmd: 'skip',
      id: host.game!.id,
      phase: 'battle',
      at: firstCallAt,
      calloutId: firstCallId,
    });
    expect(host.game!.callout!.id).toBe(secondCallId);

    // Even an older phone sending only stale `at` (no calloutId) is rejected!
    leader.send({ t: 'host', cmd: 'skip', at: firstCallAt });
    expect(host.game!.callout!.id).toBe(secondCallId);

    // Wrong phase is rejected
    leader.send({ t: 'host', cmd: 'skip', phase: 'lobby', at: host.game!.at, calloutId: secondCallId });
    expect(host.game!.callout!.id).toBe(secondCallId);

    host.close();
  });

  it('supports Watch-only hosting without spawning a ghost raider or inflating boss HP', async () => {
    const { host } = await freshHost();
    await host.open({ watchOnly: true });

    expect(host.localPid).toBeNull();
    expect(host.watchOnly).toBe(true);
    expect(host.game!.players).toHaveLength(0);

    const p1 = await tryConnect('solo-1', 'Zoe');
    expect(p1.welcomed).toBe(true);
    expect(host.game!.players.map((p) => p.pid)).toEqual(['solo-1']);

    host.settings({ boss: 'wyrm', difficulty: 'normal' });
    host.start();
    expect(host.game!.phase).toBe('battle');
    // Only 1 active raider (Zoe), so boss HP scales to partySize=1, NOT 2!
    expect(host.game!.players).toHaveLength(1);
    expect(host.game!.boss!.maxHp).toBe(L.bossMaxHp(1, 'normal'));

    host.close();
  });

  it('flushes throttled state on passOn() and restores cleanly after handover settleIn', async () => {
    const { host, store } = await freshHost();
    await host.open();
    const guest = await tryConnect('heir-1', 'Sam');
    expect(guest.welcomed).toBe(true);

    host.settings({ boss: 'wyrm', difficulty: 'normal' });
    host.start();
    const initialHp = host.game!.boss!.hp;

    // Land a throttled strike (not yet written to localStorage)
    guest.send({ t: 'act', act: 'strike', count: 2, at: host.game!.at });
    const damagedHp = host.game!.boss!.hp;
    expect(damagedHp).toBeLessThan(initialHp);

    // passOn() flushes throttled state to storage immediately before handover
    host.passOn();
    const saved = store.loadRoom();
    expect(saved.game?.boss?.hp).toBe(damagedHp);

    // Simulate reload on the new host device from the saved room
    const { settleIn, savedRoom } = await import('../../lib/room/handover');
    const spare = savedRoom('raid');
    expect(spare).not.toBeNull();
    host.link.passed = true;
    host.close();

    // Re-settle as heir-1 on a fresh host instance
    expect(await settleIn('raid', 'heir-1', { rank: 0, ...spare!, art: {} })).toBe(true);
    const next = await freshHost();
    await next.host.open();
    expect(next.host.game!.phase).toBe('battle');
    expect(next.host.game!.boss!.hp).toBe(damagedHp);
    expect(next.host.game!.paused).not.toBeNull();
    expect(next.host.localPid).toBe('heir-1');

    next.host.close();
  });
});
