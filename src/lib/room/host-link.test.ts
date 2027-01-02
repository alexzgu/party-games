import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PASS_TIMEOUT_MS } from './handover';
import { HostLink, ROOM_PROTO, SLEEP_GAP, VERSION_MISMATCH, type HostHooks } from './host-link.svelte';
import { PhoneLink, type BaseView, type Sent } from './phone-link.svelte';
import { TURN_WAIT_MS, setBroker } from './broker';
import { clearRoomTokens, clearTurnCache } from './directory';
import { SITE } from '../../site.config';
import { LINK_TIMEOUT, PING_MS } from './net';
import { save } from '../storage';
import { newKey } from './seats';
import { deviceFor } from './devices.svelte';
import { autoFace } from '../faces';
import { faceOf } from '../faces.svelte';

type Handlers = Record<string, (x?: unknown) => void>;
const netPeers: { on_: Handlers; open: boolean; destroyed: boolean; disconnected: boolean; options: { config: RTCConfiguration } }[] = [];
vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: (_id: string | null, broker?: { config?: RTCConfiguration } | null) => {
    const on: Handlers = {};
    const peer = {
      on_: on, open: true, destroyed: false, disconnected: false,
      options: { config: { iceServers: SITE.iceServers, ...(broker?.config ?? {}) } },
      destroy: () => { peer.destroyed = true; },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => { on[e] = f; },
      connect: () => { throw new Error('unused'); },
    };
    netPeers.push(peer);
    return peer;
  },
}));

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

/** A phone on the far end: answers pings while `alive`, and counts the pings it got. */
interface FakePhone { conn: End; alive: boolean; pings: number; got: string[] }
function connectPhone(link: HostLink, pid: string, name: string, says: object = {}): FakePhone {
  const [near, far] = pair();
  const p: FakePhone = { conn: near, alive: true, pings: 0, got: [] };
  near.on('data', (raw) => {
    const m = raw as { t: string };
    if (m.t === 'ping') {
      p.pings++;
      if (p.alive) near.send({ t: 'pong' });
      return;
    }
    p.got.push(m.t);
    if (m.t === 'enrol') near.send({ t: 'key', key: newKey() });
  });
  (link as unknown as { accept(c: unknown): void }).accept(far);
  near.send({ t: 'hello', pid, name, keys: 1, tickets: 1, ...says });
  return p;
}

function makeLink(): HostLink {
  const players = new Set<string>();
  const hooks: HostHooks = {
    hello: (pid, name) => ({ pid, name, fresh: !players.has(pid), then: () => { players.add(pid); } }),
    message: () => {},
    left: () => {},
    known: (pid) => players.has(pid),
    vacant: () => true,
    move: () => {},
  };
  return new HostLink('toy', hooks);
}

/** A document that can be hidden and shown, with its listeners counted. */
function fakeDocument() {
  const listeners = new Map<string, Set<() => void>>();
  const doc = {
    visibilityState: 'visible' as 'visible' | 'hidden',
    addEventListener: (e: string, f: () => void) => {
      if (!listeners.has(e)) listeners.set(e, new Set());
      listeners.get(e)!.add(f);
    },
    removeEventListener: (e: string, f: () => void) => { listeners.get(e)?.delete(f); },
    count: (e: string) => listeners.get(e)?.size ?? 0,
    fire: (e: string) => { for (const f of [...(listeners.get(e) ?? [])]) f(); },
  };
  return doc;
}

/**
 * The host screen asleep for `ms`: no timers run and nothing is heard (iOS freezes the page), then
 * the clock jumps. `systemTime` moves only Date, as a frozen page would see it.
 */
function sleep(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

let doc: ReturnType<typeof fakeDocument>;

beforeEach(() => {
  netPeers.length = 0;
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
  doc = fakeDocument();
  vi.stubGlobal('document', doc);
});

afterEach(() => {
  clearRoomTokens();
  clearTurnCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openWith(...names: string[]): Promise<{ link: HostLink; phones: FakePhone[] }> {
  const link = makeLink();
  link.open('ABCD', '');
  const phones = names.map((n, i) => connectPhone(link, `p${i}`, n));
  await vi.advanceTimersByTimeAsync(0);
  expect([...link.online].sort()).toEqual(names.map((_, i) => `p${i}`));
  return { link, phones };
}

describe('HostLink knows what each player joined on', () => {
  it('shows a known device while its player is connected, and nothing for a page that says none or nonsense', async () => {
    const link = makeLink();
    link.open('ABCD', '');
    const tablet = connectPhone(link, 'p0', 'Ana', { device: 'tablet' });
    connectPhone(link, 'p1', 'Ben');
    connectPhone(link, 'p2', 'Cy', { device: '<b>fridge</b>' });
    await vi.advanceTimersByTimeAsync(0);
    expect(link.online.size).toBe(3);
    expect(['p0', 'p1', 'p2'].map(deviceFor)).toEqual(['tablet', undefined, undefined]);
    tablet.conn.close();
    expect(deviceFor('p0')).toBeUndefined();
    connectPhone(link, 'p3', 'Di', { device: 'computer' });
    await vi.advanceTimersByTimeAsync(0);
    expect(deviceFor('p3')).toBe('computer');
    link.close();
    expect(deviceFor('p3')).toBeUndefined();
  });
});

describe('HostLink passes on the emoji each player picked', () => {
  it('tells every phone, a late one too, keeps it while its player is away and ignores anything else', async () => {
    const link = makeLink();
    const heard: Record<string, unknown[]> = {};
    const join = (pid: string, name: string, says: object = {}) => {
      const p = connectPhone(link, pid, name, says);
      const old = p.conn.on_.data;
      p.conn.on('data', (raw) => { const m = raw as { t: string; faces?: unknown }; if (m.t === 'faces') (heard[pid] ??= []).push(m.faces); old?.(raw); });
      return p;
    };
    join('p0', 'Ann');
    const bob = join('p1', 'Bob', { face: '👻' });
    await vi.advanceTimersByTimeAsync(0);
    expect(heard.p0).toEqual([[['Bob', '👻']]]);
    expect(bob.got.filter((t) => t === 'faces')).toHaveLength(1);
    expect(faceOf('bob')).toBe('👻');
    bob.conn.close();
    const cy = join('p2', 'Cy', { face: '<img>' });
    await vi.advanceTimersByTimeAsync(0);
    expect(cy.got.filter((t) => t === 'faces')).toHaveLength(1);
    expect(heard.p0).toHaveLength(1); // nothing new to hear
    expect(faceOf('Cy')).toBe(autoFace('Cy'));
    link.remove('p1', 'Removed');
    expect(heard.p0.at(-1)).toEqual([]);
    link.close();
  });
});

describe('HostLink keeps phones through a host screen that slept', () => {
  it('a gap between ping ticks gives every phone a fresh window and pings at once', async () => {
    const { link, phones } = await openWith('Ann', 'Bob');
    const before = phones.map((p) => p.pings);
    sleep(60_000); // far longer than LINK_TIMEOUT
    // Pongs during the sleep never arrived: the phones are silent too, as the screen saw it.
    for (const p of phones) p.alive = false;
    await vi.advanceTimersByTimeAsync(PING_MS); // the first tick after waking
    expect(link.online.size).toBe(2);
    phones.forEach((p, i) => expect(p.pings).toBeGreaterThan(before[i]));
    // They answer now that the screen is awake, and stay.
    for (const p of phones) p.alive = true;
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT * 3);
    expect(link.online.size).toBe(2);
    link.close();
  });

  it('a visibility wake gives every phone a fresh window and pings at once', async () => {
    const { link, phones } = await openWith('Ann', 'Bob');
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    sleep(60_000);
    doc.visibilityState = 'visible';
    const before = phones.map((p) => p.pings);
    doc.fire('visibilitychange');
    phones.forEach((p, i) => expect(p.pings).toBe(before[i] + 1));
    for (const p of phones) p.alive = false;
    await vi.advanceTimersByTimeAsync(PING_MS); // a normal tick right after: nobody dropped
    expect(link.online.size).toBe(2);
    link.close();
  });

  it('gives an unseated connection wake grace before enforcing its join deadline', async () => {
    const { link } = await openWith();
    const [phone, host] = pair();
    (link as unknown as { accept(c: unknown): void }).accept(host);
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT);

    sleep(60_000);
    doc.fire('visibilitychange');
    await vi.advanceTimersByTimeAsync(PING_MS); // the original join deadline has fired
    expect(phone.open).toBe(true);

    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT);
    expect(phone.open).toBe(false);
    link.close();
  });

  it('only a sleep-sized gap counts: an ordinary late tick does not', () => {
    expect(SLEEP_GAP).toBeGreaterThan(PING_MS * 2);
    expect(SLEEP_GAP).toBeLessThan(LINK_TIMEOUT);
  });

  it('a phone that is truly gone still drops once the window after waking runs out', async () => {
    const { link, phones } = await openWith('Ann', 'Bob');
    sleep(60_000);
    phones[0].alive = false; // Ann's phone died during the sleep; Bob's answers
    await vi.advanceTimersByTimeAsync(PING_MS);
    expect(link.online.size).toBe(2);
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT + PING_MS * 2);
    expect([...link.online]).toEqual(['p1']);
    expect(phones[0].conn.open).toBe(false);
    link.close();
  });

  it('without a sleep, a silent phone drops after LINK_TIMEOUT as before', async () => {
    const { link, phones } = await openWith('Ann', 'Bob');
    phones[1].alive = false;
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT + PING_MS);
    expect([...link.online]).toEqual(['p0']);
    link.close();
  });

  it('close() removes the visibility listener, and a later visibility change does nothing', async () => {
    const { link, phones } = await openWith('Ann');
    expect(doc.count('visibilitychange')).toBe(1);
    link.open('ABCD', ''); // opening again adds no second listener
    expect(doc.count('visibilitychange')).toBe(1);
    link.close();
    expect(doc.count('visibilitychange')).toBe(0);
    const pings = phones[0].pings;
    doc.fire('visibilitychange');
    expect(phones[0].pings).toBe(pings);
  });
});

describe('Room protocol version & acknowledged voluntary handover', () => {
  it('rejects a phone sending a mismatched explicit proto version, while allowing matching or omitted proto', async () => {
    const link = makeLink();
    link.open('ABCD', '');

    const badMsgs: { t: string; why?: string }[] = [];
    const [nearBad, farBad] = pair();
    nearBad.on('data', (raw) => badMsgs.push(raw as { t: string; why?: string }));
    (link as unknown as { accept(c: unknown): void }).accept(farBad);
    nearBad.send({ t: 'hello', proto: ROOM_PROTO + 1, pid: 'p-bad', name: 'OldPhone', keys: 1, tickets: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(badMsgs).toEqual([{ t: 'reject', why: VERSION_MISMATCH }]);
    expect(link.online.has('p-bad')).toBe(false);

    const goodMsgs: { t: string; proto?: number }[] = [];
    const [nearOk, farOk] = pair();
    nearOk.on('data', (raw) => {
      const m = raw as { t: string; proto?: number };
      goodMsgs.push(m);
      if (m.t === 'enrol') nearOk.send({ t: 'key', key: newKey() });
    });
    (link as unknown as { accept(c: unknown): void }).accept(farOk);
    nearOk.send({ t: 'hello', proto: ROOM_PROTO, pid: 'p-ok', name: 'NewPhone', keys: 1, tickets: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(goodMsgs.find((m) => m.t === 'welcome')).toMatchObject({ t: 'welcome', proto: ROOM_PROTO });
    expect(link.online.has('p-ok')).toBe(true);

    link.close();
  });

  it('halts PhoneLink with VERSION_MISMATCH if host replies with a different explicit proto', () => {
    const phone = new PhoneLink<{ t: string }, BaseView, Sent>('toy', { keep: () => false });
    (phone as unknown as { receive(m: object): void }).receive({ t: 'welcome', proto: ROOM_PROTO + 99, pid: 'p1' });
    expect(phone.link).toBe('stopped');
    expect(phone.stopped).toBe(VERSION_MISMATCH);
  });

  it('waits for successor { t: "took" } ack on voluntary passOn, and falls back after PASS_TIMEOUT_MS if unacked', async () => {
    // 1. Acknowledged handover releases immediately on `{ t: 'took' }`, NOT after 700ms blind wait.
    const link1 = makeLink();
    link1.open('ABCD', '');
    const heir1 = connectPhone(link1, 'p0', 'Ann');
    await vi.advanceTimersByTimeAsync(0);
    save('toy:host', { code: 'ABCD', phase: 'play', players: [{ pid: 'p0', name: 'Ann' }], room: link1.room });
    await vi.advanceTimersByTimeAsync(1100);
    expect(link1.heir).toBe('p0');

    link1.passOn();
    expect(heir1.got).toContain('yours');
    // Still holding past old 700ms mark while waiting for successor ack:
    await vi.advanceTimersByTimeAsync(1000);
    expect(link1.passed).toBe(false);

    // Successor confirms `{ t: 'took' }` -> host releases immediately!
    heir1.conn.send({ t: 'took' });
    expect(link1.passed).toBe(true);
    link1.close();

    // 2. Unacknowledged handover falls back after PASS_TIMEOUT_MS (~3000ms) so host never hangs.
    const link2 = makeLink();
    link2.open('WXYZ', '');
    const heir2 = connectPhone(link2, 'p1', 'Bob');
    await vi.advanceTimersByTimeAsync(0);
    save('toy:host', { code: 'WXYZ', phase: 'play', players: [{ pid: 'p1', name: 'Bob' }], room: link2.room });
    await vi.advanceTimersByTimeAsync(1100);
    expect(link2.heir).toBe('p1');

    link2.passOn();
    expect(heir2.got).toContain('yours');
    await vi.advanceTimersByTimeAsync(PASS_TIMEOUT_MS - 100);
    expect(link2.passed).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(link2.passed).toBe(true);
    link2.close();
  });
});

describe('HostLink room directory registration & cross-game room switching', () => {
  it('registers (code, game, token) on peer open and unregisters with matching x-room-token on explicit close', async () => {
    const reqs: { url: string; method?: string; headers: Headers; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      reqs.push({ url: String(url), method: init.method, headers: new Headers(init.headers), body: typeof init.body === 'string' ? init.body : undefined });
      return Response.json({ ok: true });
    }));

    const link = new HostLink('snark', {
      hello: (pid, name) => ({ pid, name, fresh: true, then: () => {} }),
      message: () => {},
      left: () => {},
      known: () => false,
      vacant: () => true,
      move: () => {},
    });
    link.open('BCDF', '');
    netPeers.at(-1)!.on_.open?.();
    await vi.advanceTimersByTimeAsync(0);

    expect(reqs).toHaveLength(1);
    expect(reqs[0].method).toBe('POST');
    expect(reqs[0].url).toMatch(/\/room$/);
    const putBody = JSON.parse(reqs[0].body!) as { code: string; game: string; token: string };
    expect(putBody).toMatchObject({ code: 'BCDF', game: 'snark' });
    expect(putBody.token).toMatch(/^[A-Za-z0-9_-]{8,64}$/);

    link.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(reqs).toHaveLength(2);
    expect(reqs[1].method).toBe('DELETE');
    expect(reqs[1].url).toMatch(/\/room\/BCDF$/);
    expect(reqs[1].headers.get('x-room-token')).toBe(putBody.token);
  });

  it('switchGame broadcasts { t: "switch" }, skips ended/unregister on close, and hands the exact code & token to the next HostLink', async () => {
    const reqs: { url: string; method?: string; headers: Headers; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      reqs.push({ url: String(url), method: init.method, headers: new Headers(init.headers), body: typeof init.body === 'string' ? init.body : undefined });
      return Response.json({ ok: true });
    }));

    const players = new Set<string>();
    const oldLink = new HostLink('snark', {
      hello: (pid, name) => ({ pid, name, fresh: !players.has(pid), then: () => { players.add(pid); } }),
      message: () => {},
      left: () => {},
      known: (pid) => players.has(pid),
      vacant: () => true,
      move: () => {},
    });
    oldLink.open('GHJK', '');
    netPeers.at(-1)!.on_.open?.();
    await vi.advanceTimersByTimeAsync(0);
    const origToken = (JSON.parse(reqs[0].body!) as { token: string }).token;

    const phoneMsgs: unknown[] = [];
    const p = connectPhone(oldLink, 'p0', 'Ann');
    const prevHandler = p.conn.on_.data;
    p.conn.on('data', (raw) => { phoneMsgs.push(raw); prevHandler?.(raw); });
    await vi.advanceTimersByTimeAsync(0);

    const dest = oldLink.switchGame('trivia');
    expect(dest).toBe('#/trivia/host');
    expect(phoneMsgs).toContainEqual({ t: 'switch', game: 'trivia', code: 'GHJK' });

    // Closing after switchGame must NOT send `{ t: 'ended' }` or `DELETE /room/GHJK`.
    oldLink.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(phoneMsgs.some((m) => (m as { t?: string }).t === 'ended')).toBe(false);
    expect(reqs.some((r) => r.method === 'DELETE')).toBe(false);
    expect(JSON.parse(reqs.at(-1)!.body!)).toEqual({ code: 'GHJK', game: 'trivia', token: origToken });

    // Opening the new game's HostLink picks up the switched code and calls hooks.move('GHJK').
    const moved: string[] = [];
    const nextLink = new HostLink('trivia', {
      hello: (pid, name) => ({ pid, name, fresh: true, then: () => {} }),
      message: () => {},
      left: () => {},
      known: () => false,
      vacant: () => true,
      move: (c) => { moved.push(c); },
    });
    nextLink.open('MNPQ', '');
    expect(nextLink.at).toBe('GHJK');
    expect(moved).toEqual(['GHJK']);
    nextLink.close();
  });

  it('includes fast TURN on the first makePeer call', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).endsWith('/ice')) return new Promise<Response>((r) => { resolveTurn = r; });
      return Promise.resolve(Response.json({ ok: true }));
    }));

    const link = makeLink();
    link.open('BCDF', '');
    expect(netPeers).toHaveLength(0);
    expect(link.status).toBe('connecting');

    await vi.advanceTimersByTimeAsync(100);
    expect(netPeers).toHaveLength(0);
    resolveTurn(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);

    expect(netPeers).toHaveLength(1);
    expect(netPeers[0].options.config.iceServers).toEqual([...SITE.iceServers, turn]);
    link.close();
  });

  it('destroys a prior peer on re-open, falls back at TURN_WAIT_MS, and patches live peer ICE servers when late TURN resolves', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).endsWith('/ice')) return new Promise<Response>((r) => { resolveTurn = r; });
      return Promise.resolve(Response.json({ ok: true }));
    }));

    const link = makeLink();
    link.open('BCDF', '');
    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
    const firstPeer = netPeers.at(-1)!;
    expect(firstPeer.destroyed).toBe(false);
    expect(firstPeer.options.config.iceServers).toEqual(SITE.iceServers);

    // Re-opening destroys the prior peer instance so it never leaks.
    link.open('GHJK', '');
    expect(firstPeer.destroyed).toBe(true);
    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
    const secondPeer = netPeers.at(-1)!;
    expect(secondPeer).not.toBe(firstPeer);
    expect(secondPeer.destroyed).toBe(false);
    expect(secondPeer.options.config.iceServers).toEqual(SITE.iceServers);

    // Late TURN arrival still patches the live peer's ICE config.
    resolveTurn(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(secondPeer.options.config.iceServers).toEqual([...SITE.iceServers, turn]);
    link.close();
  });

  it('cancels pending open when close() or re-open happens before TURN resolves', async () => {
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).endsWith('/ice')) return new Promise<Response>((r) => { resolveTurn = r; });
      return Promise.resolve(Response.json({ ok: true }));
    }));

    const link = makeLink();
    link.open('BCDF', '');
    link.close();
    resolveTurn(Response.json({ iceServers: [{ urls: 'turn:turn.example.com:3478' }] }));
    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
    expect(netPeers).toHaveLength(0);

    // Re-open cancels first attempt and only connects once.
    clearTurnCache();
    let resolveSecond!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (String(url).endsWith('/ice')) return new Promise<Response>((r) => { resolveSecond = r; });
      return Promise.resolve(Response.json({ ok: true }));
    }));
    link.open('BCDF', '');
    link.open('GHJK', '');
    resolveSecond(Response.json({ iceServers: [] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(netPeers).toHaveLength(1);
    expect(link.at).toBe('GHJK');
    link.close();
  });

  it('bypasses TURN wait synchronously on a local broker with zero /ice fetches', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('window', {});
    vi.stubGlobal('location', { protocol: 'http:' });
    vi.stubGlobal('fetch', fetchSpy);
    setBroker('127.0.0.1:9000');

    const link = makeLink();
    link.open('BCDF', '');
    expect(netPeers).toHaveLength(1);
    expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/ice'))).toBe(false);
    link.close();
  });
});
