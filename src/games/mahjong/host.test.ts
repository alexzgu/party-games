import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { botLevel } from '../../lib/room/botLevel.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { newKey, proofOf } from '../../lib/room/seats';
import * as L from './logic';
import { TOTAL_TILES } from './tiles';
import type { View } from './view';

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
      destroy: () => {
        peer.destroyed = true;
      },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => {
        on[e] = f;
        if (e === 'open') queueMicrotask(() => f());
      },
    };
    return peer;
  },
}));

async function tryConnect(pid: string, name: string, key: string | null = newKey()) {
  const handlers: Handlers = {};
  const messages: { t: string; v?: View; room?: string; nonce?: string; why?: string }[] = [];
  const send = (msg: object) => handlers.data?.(msg);
  const close = () => {
    conn.open = false;
    handlers.close?.();
  };
  const conn = {
    open: true,
    close,
    on: (event: string, f: Handlers[string]) => {
      handlers[event] = f;
    },
    send: (msg: (typeof messages)[number]) => {
      messages.push(structuredClone(msg));
    },
  };
  wire.peer.connection(conn);
  send(key === null ? { t: 'hello', pid, name } : { t: 'hello', pid, name, keys: 1 });
  const reply = messages.at(-1);
  if (reply?.t === 'enrol' && key !== null) send({ t: 'key', key });
  if (reply?.t === 'prove' && key !== null) {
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
  const [{ host }, store] = await Promise.all([import('./host.svelte'), import('./store')]);
  return { host, store };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const mem = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
  });
  vi.stubGlobal('navigator', { locks: fakeLocks });
  locks.held.clear();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Mahjong HostSession', () => {
  it('auto-fills 3 live bots on 1-player start and lets local host discard', async () => {
    const { host } = await freshHost();
    await host.open();
    expect(host.localPid).toBeTruthy();
    expect(host.game!.phase).toBe('lobby');
    expect(host.game!.players).toHaveLength(1);

    host.start();
    expect(host.game!.phase).toBe('discard');
    expect(host.game!.players).toHaveLength(4);
    expect(host.game!.seats).toHaveLength(4);
    expect(host.localView?.mySeat).toBe(0);
    expect(host.localView?.myTurn).toBe(true);
    expect(host.localView?.myHand).toHaveLength(14);

    // Local host discards first tile cleanly
    const tile = host.localView!.myHand[0];
    const beforeAt = host.game!.at;
    host.localDiscard(tile);
    expect(host.game!.at).toBeGreaterThan(beforeAt);

    host.close();
  });

  it('supports remote phones joining, discarding, refusing illegal moves, and privacy', async () => {
    const { host } = await freshHost();
    await host.open();

    const p2 = await tryConnect('remote-2', 'Kenji');
    const p3 = await tryConnect('remote-3', 'Sora');
    const p4 = await tryConnect('remote-4', 'Lin');
    expect(p2.welcomed && p3.welcomed && p4.welcomed).toBe(true);

    host.start();
    expect(host.game!.phase).toBe('discard');
    expect(host.game!.seats).toHaveLength(4);

    // Privacy: p2's view only shows p2's 13 tiles, never host's 14 tiles
    const p2v = p2.view()!;
    expect(p2v.myHand).toHaveLength(13);
    expect(p2v.seats.every((s) => s.revealedHand === undefined)).toBe(true);
    const hostHand = new Set(host.game!.seats[0].hand);
    expect(p2v.myHand.some((t) => hostHand.has(t))).toBe(false);

    // Out-of-turn discard by p2 is refused
    p2.send({ t: 'discard', at: host.game!.at, tile: p2v.myHand[0] });
    expect(p2.messages.some((m) => m.t === 'refused')).toBe(true);

    // Host discards, eventually reaching p2 or claim
    host.localDiscard(host.game!.seats[0].hand[0]);
    if (host.game!.phase === 'claim') {
      // Pass all eligible remote claims
      for (const [pid, client] of [
        ['remote-2', p2],
        ['remote-3', p3],
        ['remote-4', p4],
      ] as const) {
        if (host.game!.phase === 'claim' && host.game!.pending?.options[pid]) {
          client.send({ t: 'claim', at: host.game!.at, choice: 'pass' });
        }
      }
    }
    expect(host.game!.phase).toBe('discard');
    expect(host.game!.turn).toBe(1);

    // Now p2 discards legally
    const p2TurnAt = host.game!.at;
    const p2Tile = p2.view()!.myHand[0];
    p2.send({ t: 'discard', at: p2TurnAt, tile: p2Tile });
    expect(host.game!.at).toBeGreaterThan(p2TurnAt);

    host.close();
  });

  it('enforces 16-spectator cap and read-only private spectator views', async () => {
    const { host } = await freshHost();
    await host.open();

    const specs = [];
    for (let i = 1; i <= L.MAX_SPECTATORS; i++) {
      const c = await tryConnect(`spec-${i}`, SPECTATOR_JOIN_NAME);
      expect(c.welcomed).toBe(true);
      expect(c.view()?.spectator).toBe(true);
      expect(c.view()?.myHand).toEqual([]);
      specs.push(c);
    }
    expect(host.spectatorCount).toBe(L.MAX_SPECTATORS);

    const extra = await tryConnect('spec-17', SPECTATOR_JOIN_NAME);
    expect(extra.welcomed).toBe(false);
    expect(extra.rejected).toBe('Too many spectators.');

    host.start();
    const atBefore = host.game!.at;
    // Spectator cannot discard or send leader commands
    specs[0].send({ t: 'discard', at: atBefore, tile: host.game!.seats[0].hand[0] });
    specs[0].send({ t: 'host', cmd: 'pause', at: atBefore });
    expect(host.game!.at).toBe(atBefore);
    expect(host.game!.paused).toBeNull();
    expect(specs[0].view()?.myHand).toEqual([]);

    host.close();
  });

  it('supports Watch-only hosting with phone-leader start, pause/resume, skip, and rematch', async () => {
    const { host } = await freshHost();
    await host.open({ watchOnly: true });
    expect(host.watchOnly).toBe(true);
    expect(host.localPid).toBeNull();

    const p1 = await tryConnect('lead-1', 'Mei');
    const p2 = await tryConnect('guest-2', 'Kenji');
    expect(p1.welcomed && p2.welcomed).toBe(true);
    expect(p1.view()?.hostPid).toBe('lead-1');
    expect(p1.view()?.canStart).toBe(true);
    expect(p2.view()?.canStart).toBe(false);

    // Non-leader cannot start
    p2.send({ t: 'host', cmd: 'start', at: host.game!.at });
    expect(host.game!.phase).toBe('lobby');

    // Leader starts -> auto-pads 2 bots
    p1.send({ t: 'host', cmd: 'start', at: host.game!.at });
    expect(host.game!.phase).toBe('discard');
    expect(host.game!.seats).toHaveLength(4);

    // Leader pauses & resumes (including idempotent 'resume' command)
    p1.send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.paused).not.toBeNull();
    p1.send({ t: 'host', cmd: 'resume', at: host.game!.at });
    expect(host.game!.paused).toBeNull();
    // Repeated 'resume' while unpaused is an idempotent no-op
    p1.send({ t: 'host', cmd: 'resume', at: host.game!.at });
    expect(host.game!.paused).toBeNull();
    // Backwards-compatible 'pause' toggle still works
    p1.send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.paused).not.toBeNull();
    p1.send({ t: 'host', cmd: 'pause', at: host.game!.at });
    expect(host.game!.paused).toBeNull();

    // Leader skips active turn
    const preSkipAt = host.game!.at;
    p1.send({ t: 'host', cmd: 'skip', at: preSkipAt });
    expect(host.game!.at).toBeGreaterThan(preSkipAt);

    host.close();
  });

  it('supports plain-HTTP mid-game name rejoin and idempotent local controlHere resume', async () => {
    // Plain HTTP has no crypto.subtle, so HostLink admits purely via logic.join() rules
    const origCrypto = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: origCrypto.getRandomValues.bind(origCrypto) });

    const { host } = await freshHost();
    await host.open();

    const p2 = await tryConnect('remote-2', 'Kenji', null);
    expect(p2.welcomed).toBe(true);
    host.start();
    const p2Hand = [...host.game!.seats[1].hand];

    // Local host pause + idempotent resume via controlHere
    host.controlHere('pause');
    expect(host.game!.paused).not.toBeNull();
    host.controlHere('resume');
    expect(host.game!.paused).toBeNull();
    host.controlHere('resume');
    expect(host.game!.paused).toBeNull();

    // p2 drops connection and rejoins over plain HTTP with a brand-new pid using the same name
    p2.close();
    const p2Rejoin = await tryConnect('fresh-http-pid', 'Kenji', null);
    expect(p2Rejoin.welcomed).toBe(true);
    expect(p2Rejoin.view()?.mySeat).toBe(1);
    expect(p2Rejoin.view()?.myHand).toEqual(p2Hand);

    // A brand-new player name is still rejected mid-game
    const stranger = await tryConnect('stranger-pid', 'Stranger', null);
    expect(stranger.welcomed).toBe(false);
    expect(stranger.rejected).toBe('Game already started.');

    host.close();
  });

  it('runs a full 4-bot 1-hand match through HostSession to game over', async () => {
    botLevel.set('hard');
    const { host } = await freshHost();
    await host.open({ watchOnly: true });
    host.settings({ ...L.DEFAULT_SETTINGS, hands: 1, minFan: 0 });
    expect(host.addBot()).toBeNull();

    host.start();
    expect(host.game!.phase).toBe('discard');
    expect(host.game!.seats).toHaveLength(4);

    let ticks = 0;
    while (host.game!.phase !== 'over' && ticks < 1500) {
      await vi.advanceTimersByTimeAsync(250);
      ticks++;
    }

    expect(host.game!.phase).toBe('over');
    expect(host.game!.history).toHaveLength(1);
    expect(host.game!.players.reduce((s, p) => s + p.score, 0)).toBe(4 * L.START_SCORE);

    host.close();
  });

  it('persists state on passOn() and restores cleanly after handover settleIn()', async () => {
    const { host, store } = await freshHost();
    await host.open();
    const heir = await tryConnect('heir-1', 'Sora');
    expect(heir.welcomed).toBe(true);

    host.settings({ ...L.DEFAULT_SETTINGS, hands: 4 });
    host.start();
    host.localDiscard(host.game!.seats[0].hand[0]);
    const snapAt = host.game!.at;

    host.passOn();
    const saved = store.loadRoom();
    expect(saved.game?.at).toBe(snapAt);

    const { settleIn, savedRoom } = await import('../../lib/room/handover');
    const spare = savedRoom('mahjong');
    expect(spare).not.toBeNull();
    host.link.passed = true;
    host.close();

    expect(await settleIn('mahjong', 'heir-1', { rank: 0, ...spare!, art: {} })).toBe(true);
    const next = await freshHost();
    await next.host.open();
    expect(next.host.game!.at).toBe(snapAt);
    expect(next.host.game!.paused).not.toBeNull();
    expect(next.host.localPid).toBe('heir-1');

    // Verify all 136 tiles survived handover intact
    const g = next.host.game!;
    const all = [
      ...g.wall,
      ...g.deadWall,
      ...g.seats.flatMap((s) => [...s.hand, ...s.discards, ...s.melds.flatMap((m) => m.tiles)]),
      ...(g.pending ? [g.pending.tile] : []),
    ];
    expect(new Set(all).size).toBe(TOTAL_TILES);

    next.host.close();
  });
});
