import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostLink } from '../../lib/room/host-link.svelte';
import { newKey, proofOf } from '../../lib/room/seats';
import { save } from '../../lib/storage';
import { ink, photo, room } from './fixtures.test-helper';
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

describe('whoever opens a Picture Reveal room', () => {
  const seated = async () => {
    const host = await freshHost();
    await host.open();
    await flushMicrotasks();
    const { phone: mine, picture } = await import('./player.svelte');
    return { host, mine, picture };
  };

  it('plays in it, comes back to the same seat after a reload, and may watch instead', async () => {
    const { host, mine } = await seated();
    const pid = host.seat.pid;
    expect(host.game!.players.map((p) => p.pid)).toEqual([pid]);
    expect(host.online.has(pid)).toBe(true);
    expect(mine.view).toMatchObject({ phase: 'lobby', hostPid: pid });
    const again = await seated();
    expect(again.host.seat.pid).toBe(pid);
    again.host.seat.leave();
    expect(again.host.game!.players).toEqual([]);
    expect((await seated()).host.seat.pid).toBe('');
  });

  it('is refused a seat in a full room, and takes one as soon as there is room', async () => {
    save('reveal:host', { ...room('draw', L.MAX_PLAYERS - 1), code: 'BRTS' });
    const { host } = await seated();
    expect(host.seat.join('Ann')).toBeNull();
    expect(host.game!.players).toHaveLength(L.MAX_PLAYERS);
    expect(connectPhone(host.link, 'extra', 'Extra').got).toEqual(expect.arrayContaining([
      expect.objectContaining({ t: 'reject', why: 'This room is full.' }),
    ]));
    host.seat.leave();
    connectPhone(host.link, 'extra', 'Extra');
    expect(host.seat.join('Ann')).toBe('This room is full.');
    host.close();
  });

  it('keeps a lobby of its own vacant, so a taken code moves it, and is out when removed or closed', async () => {
    const { host, mine } = await seated();
    const oldCode = host.game!.code;
    (host.link as unknown as { peer: { on_: Handlers } }).peer.on_.error({ type: 'unavailable-id' });
    expect(host.game!.code).not.toBe(oldCode);
    expect(mine.me?.code).toBe(host.game!.code);
    host.kick(host.seat.pid);
    await flushMicrotasks();
    expect(host.seat.pid).toBe('');
    host.seat.join('Bea');
    host.close();
    await flushMicrotasks();
    expect(mine.view).toBeNull();
    expect(loadRoom().game).toBeNull();
  });

  it('draws, guesses and scores like everyone else, and the lead passes on when they stop playing', async () => {
    const { host, mine } = await seated();
    host.settings(L.defaultSettings('draw'));
    const pid = host.seat.pid;
    const phone = connectPhone(host.link, 'drawer', 'Drawer');
    expect(phone.view()?.hostPid).toBe(pid);
    phone.say({ t: 'host', cmd: 'start' });
    expect(host.game!.phase).toBe('lobby'); // only whoever leads the room starts it
    await host.start();
    await flushMicrotasks();
    expect(mine.view).toMatchObject({ phase: 'draw', drawPrompt: host.game!.drawPrompts[pid] });
    mine.send({ t: 'draw', drawing: ink });
    phone.say({ t: 'draw', drawing: ink });
    expect(host.game!.phase).toBe('reveal');
    while (L.pictureAt(host.game!)!.authorPid === pid) host.skip(), vi.advanceTimersByTime(1000);
    mine.send({ t: 'guess', text: 'Some wrong thing' });
    await flushMicrotasks();
    expect(mine.view).toMatchObject({ you: { lastNote: 'miss' } });
    expect(phone.view()).toMatchObject({ feed: [{ pid, text: 'Some wrong thing' }] });
    mine.send({ t: 'guess', text: L.pictureAt(host.game!)!.answer });
    expect(host.game!.solved[pid].points).toBeGreaterThan(0);
    host.seat.leave();
    expect(host.game!.left).toContain(pid);
    expect(phone.view()?.hostPid).toBe('drawer');
    host.close();
  });
});

describe('the picture on every phone', () => {
  const pics = (p: ReturnType<typeof connectPhone>) => p.got.filter((m) => m.t === 'pic');
  async function playing(share?: true) {
    const { host } = await (async () => { const h = await freshHost(); await h.open(); return { host: h }; })();
    const { Painter } = await import('./picture');
    vi.spyOn(Painter.prototype, 'paint').mockImplementation(async (g) => ({ round: g.round, stage: g.phase === 'reveal' ? g.stage : 4, src: 'data:image/jpeg;base64,AAAA' }));
    const { picture } = await import('./player.svelte');
    const phone = connectPhone(host.link, 'p1', 'Sam');
    const watcher = connectPhone(host.link, 'w1', '\u{1F440}');
    if (share !== undefined || photosOnly) {
      const { albums } = await import('../../lib/pictures/albums.svelte');
      vi.spyOn(albums, 'load').mockResolvedValue([]);
      Object.defineProperty(albums, 'loaded', { value: true, configurable: true });
      vi.spyOn(albums, 'toItems').mockReturnValue([photo(0), photo(1), photo(2), photo(3)]);
      host.settings({ ...L.defaultSettings('photos'), albumId: 'x', rounds: 4, ...(share ? { share } : {}) });
    }
    await host.start();
    await flushMicrotasks();
    return { host, phone, watcher, picture };
  }
  let photosOnly = false;
  beforeEach(() => { photosOnly = false; });

  it('goes out at each stage, to players, watchers and whoever joins late', async () => {
    const { host, phone, watcher, picture } = await playing();
    expect(pics(phone)).toEqual([{ t: 'pic', round: 1, stage: 0, src: 'data:image/jpeg;base64,AAAA' }]);
    expect(pics(watcher)).toHaveLength(1);
    expect(picture.now).toMatchObject({ round: 1, stage: 0 });
    host.skip();
    await flushMicrotasks();
    expect(pics(phone).at(-1)).toMatchObject({ stage: 1 });
    const late = connectPhone(host.link, 'w2', '\u{1F440}');
    expect(pics(late)).toMatchObject([{ round: 1, stage: 1 }]);
    host.close();
  });

  it('keeps the host’s own photos on this device unless they are shared', async () => {
    photosOnly = true;
    const kept = await playing();
    expect(kept.host.game!.phase).toBe('reveal');
    expect(pics(kept.phone)).toEqual([]);
    expect(pics(kept.watcher)).toEqual([]);
    expect(kept.phone.view()).toMatchObject({ onHost: true });
    expect(kept.picture.now).toMatchObject({ round: 1 }); // the host's own player screen
    kept.host.close();
    const shared = await playing(true);
    expect(pics(shared.phone)).toHaveLength(1);
    expect(shared.phone.view()).not.toHaveProperty('onHost');
    shared.host.close();
  });
});

it('a phone reads only a real picture off the link', async () => {
  const { readShown } = await import('./picture');
  const good = { t: 'pic', round: 1, stage: 0, src: 'data:image/jpeg;base64,AAAA' };
  expect(readShown(good)).toEqual({ round: 1, stage: 0, src: good.src });
  for (const bad of [{ ...good, src: 'https://example.com/x.jpg' }, { ...good, src: 'data:image/svg+xml;base64,AAAA' }, { ...good, round: '1' }, { ...good, t: 'view' }, { ...good, src: good.src + 'A'.repeat(400_000) }]) {
    expect(readShown(bad)).toBeNull();
  }
});

it('suppresses early-end History when the room was passed on, and logs normally otherwise', async () => {
  const { history } = await import('../../lib/history');
  const closeWith = async (passed: boolean) => {
    const host = await freshHost();
    await host.open();
    connectPhone(host.link, 'p2', 'Sam');
    await host.start();
    host.game = {
      ...host.game!,
      players: host.game!.players.map((p, i) => (i === 0 ? { ...p, score: 100 } : p)),
    };
    host.link.passed = passed;
    host.close();
  };

  await closeWith(true);
  expect(history()).toHaveLength(0);

  await closeWith(false);
  expect(history()).toHaveLength(1);
  expect(history()[0]).toMatchObject({ game: 'reveal', finished: false });
});
