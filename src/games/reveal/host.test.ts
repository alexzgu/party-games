import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostLink } from '../../lib/room/host-link.svelte';
import { newKey, proofOf } from '../../lib/room/seats';
import { save } from '../../lib/storage';
import { ink, room } from './fixtures.test-helper';
import * as L from './logic';
import type { PhoneView } from './view';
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
    view: () => got.filter((m) => m.t === 'view').at(-1)?.v as PhoneView | undefined, say: (m: object) => near.send(m) };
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

describe('Picture Reveal host local seat', () => {
  it('defaults to TV-only, opts in through a real seat, and cannot take a phone name', async () => {
    const host = await freshHost();
    await host.open();
    expect(host.localPid).toBeNull();
    expect(host.game!.players).toEqual([]);
    const phone = connectPhone(host.link, 'remote', 'Sam');
    expect(host.joinLocal(' SAM ')).toBeTruthy();
    phone.conn.close();
    expect(host.joinLocal('Sam')).toBeTruthy();
    expect(host.localPid).toBeNull();
    expect(host.joinLocal('TV Player')).toBeNull();
    const pid = host.localPid!;
    expect(host.online.has(pid)).toBe(true);
    await flushMicrotasks();
    expect(host.localView?.phase).toBe('lobby');
    expect(loadRoom().localPid).toBe(pid);
    expect(host.link.pids()).toContain(pid);
    host.leaveLocal();
    expect(loadRoom().localPid).toBeNull();
    expect(host.game!.players.map((p) => p.pid)).toEqual(['remote']);
    host.close();
  });

  it('counts the local seat toward capacity and refuses opt-in in a full room', async () => {
    const host = await freshHost();
    save('reveal:host', { ...room('draw', L.MAX_PLAYERS - 1), code: 'BRTS' });
    await host.open();
    expect(host.joinLocal('TV Player')).toBeNull();
    expect(host.game!.players).toHaveLength(L.MAX_PLAYERS);
    expect(connectPhone(host.link, 'extra', 'Extra').got).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'reject', why: 'This room is full.' }),
    ]));
    host.leaveLocal();
    connectPhone(host.link, 'extra', 'Extra');
    expect(host.joinLocal('TV Player')).toBe('This room is full.');
    host.close();
  });

  it('restores only active saved seats, after ownership and before ticking', async () => {
    const g = L.start(room('draw', 2), [], Date.now(), 'a');
    save('reveal:host', { ...g, code: 'BRTS', localPid: 'a' });
    const host = await freshHost();
    await host.open();
    await flushMicrotasks();
    expect(host.localView).toMatchObject({ phase: 'draw' });
    expect(host.localView).not.toHaveProperty('drawPrompt');
    expect(host.online.has('a')).toBe(true);
    vi.resetModules();
    const denied = (await import('./host.svelte')).host;
    await denied.open();
    expect(denied.game).toBeNull();
    expect(denied.localPid).toBeNull();
    host.close();
    for (const saved of [g, { ...L.leave(g, 'a', Date.now()), localPid: 'a' },
      { ...L.kick(g, 'a', Date.now()), localPid: 'a' }]) {
      save('reveal:host', { ...saved, code: 'BRTS' });
      const next = await freshHost();
      await next.open();
      expect(next.localPid).toBeNull();
      expect(loadRoom().localPid).toBeNull();
      next.close();
    }
  });

  it('keeps a creator-only lobby vacant, then clears local state on kick or close', async () => {
    const host = await freshHost();
    await host.open();
    host.joinLocal('TV Player');
    const pid = host.localPid!;
    const oldCode = host.game!.code;
    (host.link as unknown as { peer: { on_: Handlers } }).peer.on_.error({ type: 'unavailable-id' });
    expect(host.game!.code).not.toBe(oldCode);
    host.kick(pid);
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(loadRoom().localPid).toBeNull();
    expect(host.link.pids()).not.toContain(pid);
    host.joinLocal('TV Player');
    host.close();
    expect(host.localPid).toBeNull();
    expect(host.localView).toBeNull();
    expect(loadRoom().game).toBeNull();
  });

  it('handles local guesses, remote leader controls, an active rematch, and stepping out mid-game', async () => {
    const host = await freshHost();
    await host.open();
    host.settings(L.defaultSettings('draw'));
    host.joinLocal('TV Player');
    const pid = host.localPid!;
    const phone = connectPhone(host.link, 'drawer', 'Drawer');
    expect(phone.view()?.hostPid).toBe('drawer');
    phone.say({ t: 'host', cmd: 'start' });
    expect(host.game!.drawPrompts).not.toHaveProperty(pid);
    host.link.act(pid, { t: 'draw', drawing: ink });
    expect(host.game!.drawings).toEqual({});
    const prompt = host.game!.drawPrompts.drawer;
    phone.say({ t: 'draw', drawing: ink });
    expect(host.game!.phase).toBe('reveal');
    phone.say({ t: 'host', cmd: 'pause' });
    await flushMicrotasks();
    expect(host.localView?.paused).toBe(true);
    host.guessLocal(prompt, 1);
    expect(host.game!.solved).toEqual({});
    phone.say({ t: 'host', cmd: 'pause' });
    phone.say({ t: 'host', cmd: 'skip' });
    expect(host.game!.stage).toBe(1);
    host.guessLocal('MaskedWrongGuessCanary', 1);
    await flushMicrotasks();
    expect(host.localView).toMatchObject({ you: { lastNote: 'miss' }, feed: [] });
    expect(JSON.stringify(phone.view())).not.toContain('MaskedWrongGuessCanary');
    host.guessLocal(prompt, 1);
    expect(host.game!.solved[pid].points).toBe(450);
    vi.advanceTimersByTime(L.ROUND_END_MS);
    expect(host.game!.phase).toBe('over');
    phone.say({ t: 'host', cmd: 'rematch' });
    expect(host.game!.phase).toBe('lobby');
    expect(host.localPid).toBe(pid);
    expect(loadRoom().localPid).toBe(pid);
    await host.start();
    host.leaveLocal();
    expect(host.game!.phase).toBe('draw');
    expect(host.game!.left).toContain(pid);
    expect(host.localView).toBeNull();
    expect(loadRoom().localPid).toBeNull();
    phone.say({ t: 'draw', drawing: ink });
    expect(host.game!.phase).toBe('reveal');
    host.close();
  });
});
