import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROKER_TROUBLE, LINK_TIMEOUT } from './net';
import { TURN_WAIT_MS, setBroker } from './broker';
import { clearTurnCache, takeAutoJoin } from './directory';
import { PhoneLink, type BaseView } from './phone-link.svelte';
import { SPECTATOR_JOIN_NAME } from './roles';
import { SITE } from '../../site.config';

const nav = vi.hoisted(() => ({ go: vi.fn() }));
vi.mock('../router.svelte', () => ({ go: nav.go }));

type Handlers = Record<string, (x?: unknown) => void>;

/** One dial from the phone: the test plays the host screen on the other end. */
interface FakeConn {
  open: boolean;
  closed: boolean;
  on_: Handlers;
  sent: { t: string }[];
  on(e: string, f: Handlers[string]): void;
  send(m: unknown): void;
  close(): void;
  /** The DataChannel opens. */
  up(): void;
  /** The host screen sends a message. */
  say(m: object): void;
}
interface FakePeer { on_: Handlers; open: boolean; destroyed: boolean; disconnected: boolean; dials: FakeConn[]; options: { config: RTCConfiguration } }

const net = vi.hoisted(() => ({ peers: [] as unknown[] }));
vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: (_id: string | null, broker?: { config?: RTCConfiguration } | null) => {
    const peer = {
      on_: {} as Handlers, open: false, destroyed: false, disconnected: false, dials: [] as FakeConn[],
      options: { config: { iceServers: SITE.iceServers, ...(broker?.config ?? {}) } },
      destroy: () => { peer.destroyed = true; },
      reconnect: () => {},
      on: (e: string, f: Handlers[string]) => { peer.on_[e] = f; },
      connect: () => {
        const c: FakeConn = {
          open: false, closed: false, on_: {}, sent: [],
          on: (e, f) => { c.on_[e] = f; },
          send: (m) => { c.sent.push(JSON.parse(JSON.stringify(m))); },
          close: () => {
            if (c.closed) return;
            c.closed = true;
            c.open = false;
            c.on_.close?.();
          },
          up: () => { c.open = true; c.on_.open?.(); },
          say: (m) => c.on_.data?.(JSON.parse(JSON.stringify(m))),
        };
        peer.dials.push(c);
        return c;
      },
    };
    net.peers.push(peer);
    return peer;
  },
}));

const WATCHDOG_MS = 2000;
const DIAL_TIMEOUT = 10000;

let visibilityChanged: () => void;

beforeEach(() => {
  nav.go.mockReset();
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
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: (event: string, listener: () => void) => {
      if (event === 'visibilitychange') visibilityChanged = listener;
    },
  });
  net.peers.length = 0;
});

afterEach(() => {
  clearTurnCache();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A phone joining room ABCD, its peer registered on the broker and dialling the host. */
function joining() {
  const phone = new PhoneLink<{ t: string }, BaseView>('toy', { keep: () => false });
  phone.join('ABCD', 'Ann');
  const peer = net.peers.at(-1) as FakePeer;
  peer.open = true;
  peer.on_.open?.();
  expect(peer.dials).toHaveLength(1);
  return { phone, peer };
}

describe('PhoneLink handshake watchdog', () => {
  it('a host that goes quiet after the link opens (no welcome, no sign) is dropped and redialled', async () => {
    const { phone, peer } = joining();
    const first = peer.dials[0];
    first.up();
    expect(first.sent.map((m) => m.t)).toEqual(['hello']);
    expect(phone.link).toBe('joining');

    // Silence from the host screen: still waiting just under the timeout...
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT - WATCHDOG_MS);
    expect(first.closed).toBe(false);
    // ...then the watchdog notices and closes the stalled link.
    await vi.advanceTimersByTimeAsync(WATCHDOG_MS * 2);
    expect(first.closed).toBe(true);
    expect(phone.trouble).toMatch(/host stopped responding/i);
    expect(phone.link).toBe('joining'); // still trying, not stopped

    // Normal reconnect backoff dials again, and this time the host answers.
    await vi.advanceTimersByTimeAsync(1000);
    expect(peer.dials).toHaveLength(2);
    const second = peer.dials[1];
    second.up();
    expect(second.sent.map((m) => m.t)).toEqual(['hello']);
    second.say({ t: 'welcome', pid: phone.me!.pid });
    expect(phone.link).toBe('live');
    expect(phone.me?.joined).toBe(true);
  });

  it('a host that keeps pinging during a slow handshake is not dropped', async () => {
    const { phone, peer } = joining();
    const conn = peer.dials[0];
    conn.up();
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(2500);
      conn.say({ t: 'ping' });
    }
    expect(conn.closed).toBe(false);
    expect(phone.link).toBe('joining');
    expect(conn.sent.filter((m) => m.t === 'pong')).toHaveLength(6);
  });

  it('before the link opens, only the dial timeout applies, even with an old `heard`', async () => {
    const { phone, peer } = joining();
    const first = peer.dials[0];
    first.up();
    first.say({ t: 'welcome', pid: phone.me!.pid });
    expect(phone.link).toBe('live');

    // The link drops; the phone redials with a `heard` that is long out of date.
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT * 2);
    expect(first.closed).toBe(true);
    expect(phone.link).toBe('lost');
    const n = peer.dials.length;
    for (let i = 0; i < 100 && peer.dials.length === n; i++) await vi.advanceTimersByTimeAsync(100);
    expect(peer.dials.length).toBe(n + 1);
    const redial = peer.dials.at(-1)!;

    // Unopened, the watchdog leaves it to DIAL_TIMEOUT.
    await vi.advanceTimersByTimeAsync(DIAL_TIMEOUT - WATCHDOG_MS);
    expect(redial.closed).toBe(false);
    redial.up();
    // Opened, it is now held to a fresh LINK_TIMEOUT from `open`, not the stale one.
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT - WATCHDOG_MS);
    expect(redial.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(WATCHDOG_MS * 2);
    expect(redial.closed).toBe(true);
    expect(phone.link).toBe('lost');
  });

  it.each(['joining', 'lost'] as const)('on visibility wake keeps a fresh %s link but redials a stale one', async (state) => {
    const { phone, peer } = joining();
    let conn = peer.dials[0];
    conn.up();
    if (state === 'lost') {
      conn.say({ t: 'welcome', pid: phone.me!.pid });
      conn.close();
      await vi.advanceTimersByTimeAsync(1000);
      conn = peer.dials.at(-1)!;
      conn.up();
    }
    expect(phone.link).toBe(state);
    const dials = peer.dials.length;
    conn.say({ t: 'ping' });

    visibilityChanged();
    expect(conn.closed).toBe(false);
    expect(peer.dials).toHaveLength(dials);

    vi.setSystemTime(Date.now() + LINK_TIMEOUT + 1);
    visibilityChanged();
    expect(conn.closed).toBe(true);
    expect(peer.dials).toHaveLength(dials + 1);
  });

  describe('back from sleep', () => {
    /** Seated, then `ms` in the background without the link noticing. */
    async function slept(ms: number) {
      const { phone, peer } = joining();
      peer.dials[0].up();
      peer.dials[0].say({ t: 'welcome', pid: phone.me!.pid });
      (document as { visibilityState: string }).visibilityState = 'hidden';
      visibilityChanged();
      vi.setSystemTime(Date.now() + ms);
      (document as { visibilityState: string }).visibilityState = 'visible';
      visibilityChanged();
      return { phone, peer, conn: peer.dials[0] };
    }

    it('gives a quiet link three seconds, not nine', async () => {
      const { phone, peer, conn } = await slept(5000);
      expect(phone.link).toBe('live');
      await vi.advanceTimersByTimeAsync(3001);
      expect(conn.closed).toBe(true);
      expect(peer.dials).toHaveLength(2);
    });

    it('keeps a link that speaks up', async () => {
      const { phone, conn } = await slept(5000);
      await vi.advanceTimersByTimeAsync(1000);
      conn.say({ t: 'ping' });
      await vi.advanceTimersByTimeAsync(2500);
      expect(conn.closed).toBe(false);
      expect(phone.link).toBe('live');
    });

    it('after a long sleep asks the online service afresh, once, as the same player', async () => {
      const { phone, peer } = await slept(60_000);
      expect(peer.destroyed).toBe(true);
      expect(net.peers).toHaveLength(2);
      const next = net.peers[1] as FakePeer;
      next.open = true;
      next.on_.open?.();
      expect(next.dials).toHaveLength(1);
      next.dials[0].up();
      expect(next.dials[0].sent[0]).toMatchObject({ t: 'hello', pid: phone.me!.pid });
      await vi.advanceTimersByTimeAsync(1500);
      expect(net.peers).toHaveLength(2);
    });
  });

  it('a dial that never opens still ends at DIAL_TIMEOUT and is retried', async () => {
    const { phone, peer } = joining();
    const first = peer.dials[0];
    await vi.advanceTimersByTimeAsync(DIAL_TIMEOUT + 1);
    expect(first.closed).toBe(true);
    expect(phone.link).toBe('joining');
    await vi.advanceTimersByTimeAsync(1000);
    expect(peer.dials).toHaveLength(2);
  });
});

describe('PhoneLink retry messages', () => {
  it('reports an unknown code immediately on a new join', () => {
    const { phone, peer } = joining();
    peer.on_.error({ type: 'peer-unavailable' });
    expect(phone.link).toBe('stopped');
    expect(phone.stopped).toContain('No game with code ABCD');
    expect(phone.stopped).toContain('Check the game and the code');
  });

  it('stops after 15 missing-host replies, keeping the seat available for a manual rejoin', async () => {
    const { phone, peer } = joining();
    const first = peer.dials[0];
    first.up();
    first.say({ t: 'welcome', pid: phone.me!.pid });
    first.close();
    await vi.advanceTimersByTimeAsync(1000);
    for (let i = 1; i <= 14; i++) {
      peer.on_.error({ type: 'peer-unavailable' });
      expect(phone.link).toBe('lost');
      expect(phone.trouble).toContain('Waiting for the host');
      await vi.advanceTimersByTimeAsync(Math.min(8000, 1000 * 2 ** i));
      expect(peer.dials).toHaveLength(i + 2);
    }
    peer.on_.error({ type: 'peer-unavailable' });
    expect(phone.link).toBe('stopped');
    expect(phone.stopped).toContain('game may have ended');
    expect(phone.me?.code).toBe('ABCD');
    expect(phone.trouble).toBe('');
  });

  it('keeps retrying broker errors and dial timeouts beyond two minutes, then clears the message', async () => {
    const { phone, peer } = joining();
    const first = peer.dials[0];
    first.up();
    first.say({ t: 'welcome', pid: phone.me!.pid });
    first.close();
    await vi.advanceTimersByTimeAsync(1000);
    for (let i = 1; i <= 17; i++) {
      peer.on_.error({ type: 'network' });
      expect(phone.trouble).toBe(BROKER_TROUBLE);
      await vi.advanceTimersByTimeAsync(Math.min(8000, 1000 * 2 ** i));
      expect(peer.dials).toHaveLength(i + 2);
    }
    await vi.advanceTimersByTimeAsync(16 * (DIAL_TIMEOUT + 8000) + DIAL_TIMEOUT);
    expect(phone.link).toBe('lost');
    expect(phone.trouble).toContain('host timed out');
    await vi.advanceTimersByTimeAsync(8000);
    const last = peer.dials.at(-1)!;
    last.up();
    last.say({ t: 'welcome', pid: phone.me!.pid });
    expect(phone.link).toBe('live');
    expect(phone.trouble).toBe('');
  });
});

describe('what a phone just sent', () => {
  type Phone = PhoneLink<{ t: string }, BaseView>;
  /** The newest dial, opened, once the phone's peer is online. */
  function dial(): FakeConn {
    const peer = net.peers.at(-1) as FakePeer;
    if (!peer.open) { peer.open = true; peer.on_.open?.(); }
    const conn = peer.dials.at(-1)!;
    conn.up();
    return conn;
  }
  const seat = (conn: FakeConn) => {
    conn.say({ t: 'welcome', pid: 'p1' });
    conn.say({ t: 'view', v: { left: null, paused: false } });
  };
  /** A phone seated in room BCDF that has just played in the phase with `at` 7. */
  function played(): { p: Phone; conn: FakeConn } {
    const p: Phone = new PhoneLink('hand', { keep: () => true });
    p.join('BCDF', 'Sam');
    const conn = dial();
    seat(conn);
    p.sent = { at: 7 };
    return { p, conn };
  }

  it('stays through new views and a dropped link that reconnects', () => {
    const { p, conn } = played();
    conn.say({ t: 'view', v: { left: 1000, paused: false } });
    expect(p.sent).toEqual({ at: 7 });
    conn.close();
    expect(p.link).toBe('lost');
    vi.advanceTimersByTime(1000);
    const again = dial();
    expect(again).not.toBe(conn);
    seat(again);
    expect(p.link).toBe('live');
    expect(p.sent).toEqual({ at: 7 });
    p.leave();
  });

  it.each<[string, (p: Phone, conn: FakeConn) => void]>([
    ['the host closes the room', (_, conn) => conn.say({ t: 'ended' })],
    ['the host removes the player', (_, conn) => conn.say({ t: 'reject', why: 'Removed by the host.' })],
    ['the seat moves to another phone', (_, conn) => conn.say({ t: 'replaced', moved: 1 })],
    ['another tab takes the seat', (_, conn) => conn.say({ t: 'replaced' })],
    ['the player leaves', (p) => p.leave()],
    ['the phone joins another room', (p) => p.join('CDFG', 'Sam')],
  ])('is gone when %s, so a new room reaching the same phase is not blocked', (_, end) => {
    const { p, conn } = played();
    end(p, conn);
    expect(p.sent).toBeNull();
    p.leave();
  });
});

describe('PhoneLink cross-game room switching', () => {
  it.each([
    ['player', 'Sam', false],
    ['spectator', SPECTATOR_JOIN_NAME, true],
  ] as const)('handles incoming { t: "switch" } for a %s: saves auto-join ticket, leaves cleanly, and navigates', async (_, name, spectator) => {
    vi.stubGlobal('location', { hash: '#/snark/join?code=BCDF', protocol: 'https:', search: '' });
    vi.stubGlobal('history', { state: null, replaceState: () => {} });

    const phone = new PhoneLink<{ t: string }, BaseView>('snark', { keep: () => false });
    phone.join('BCDF', name);
    const peer = net.peers.at(-1) as FakePeer;
    peer.open = true;
    peer.on_.open?.();
    const conn = peer.dials[0];
    conn.up();
    conn.say({ t: 'welcome', pid: phone.me!.pid });
    expect(phone.link).toBe('live');

    conn.say({ t: 'switch', game: 'trivia', code: 'BCDF' });
    await vi.advanceTimersByTimeAsync(0);

    expect(phone.link).toBe('idle');
    expect(phone.stopped).toBe('');
    expect(phone.me?.code).toBe('');
    expect(takeAutoJoin('trivia', 'BCDF')).toMatchObject({ game: 'trivia', code: 'BCDF', name, spectator });
    expect(nav.go).toHaveBeenCalledWith('/trivia/join?code=BCDF');
  });

  it('retries peer-unavailable briefly when joining with { waitHost: true } after a game switch', async () => {
    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam', { waitHost: true });
    const peer = net.peers.at(-1) as FakePeer;
    peer.open = true;
    peer.on_.open?.();

    // New host peer isn't registered yet -> should retry rather than immediately halting.
    peer.on_.error({ type: 'peer-unavailable' });
    expect(phone.link).toBe('joining');
    expect(phone.stopped).toBe('');
    expect(phone.trouble).toMatch(/new game/i);

    await vi.advanceTimersByTimeAsync(1000);
    expect(peer.dials).toHaveLength(2);
    const second = peer.dials[1];
    second.up();
    second.say({ t: 'welcome', pid: phone.me!.pid });
    expect(phone.link).toBe('live');
    phone.leave();
  });

  it('includes fast TURN on the first makePeer call', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveTurn = r; })));

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    expect(net.peers).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(100);
    expect(net.peers).toHaveLength(0);
    resolveTurn(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);

    expect(net.peers).toHaveLength(1);
    const peer = net.peers[0] as FakePeer;
    expect(peer.options.config.iceServers).toEqual([...SITE.iceServers, turn]);
    phone.leave();
  });

  it('falls back at TURN_WAIT_MS and patches live peer ICE servers when late TURN credentials resolve', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveTurn = r; })));

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    expect(net.peers).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
    const peer = net.peers.at(-1) as FakePeer;
    expect(peer.options.config.iceServers).toEqual(SITE.iceServers);

    resolveTurn(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(peer.options.config.iceServers).toEqual([...SITE.iceServers, turn]);
    phone.leave();
  });

  it('cancels pending start when leave() is called before TURN resolves', async () => {
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveTurn = r; })));

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    phone.leave();
    resolveTurn(Response.json({ iceServers: [{ urls: 'turn:turn.example.com:3478' }] }));
    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS);
    expect(net.peers).toHaveLength(0);
    expect(phone.link).toBe('idle');
  });

  it('bypasses TURN wait synchronously on a local broker with zero /ice fetches', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('location', { protocol: 'http:' });
    vi.stubGlobal('fetch', fetchSpy);
    setBroker('127.0.0.1:9000');

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    expect(net.peers).toHaveLength(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    phone.leave();
  });

  it('watchdog does not trigger while waiting for TURN', async () => {
    let resolveTurn!: (r: Response) => void;
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveTurn = r; })));

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    const succeedSpy = vi.spyOn(phone as unknown as { succeed(): void }, 'succeed');
    const loseSpy = vi.spyOn(phone as unknown as { lose(): void }, 'lose');

    (phone as unknown as { check(): void }).check();
    expect(succeedSpy).not.toHaveBeenCalled();
    expect(loseSpy).not.toHaveBeenCalled();
    expect(phone.link).toBe('joining');

    resolveTurn(Response.json({ iceServers: [] }));
    await vi.advanceTimersByTimeAsync(0);
    (phone as unknown as { check(): void }).check();
    expect(succeedSpy).toHaveBeenCalledTimes(1);
    phone.leave();
  });

  it('online and visibilitychange events during waitingTurn do not prematurely call makePeer', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveTurn!: (r: Response) => void;
    let onOnline: (() => void) | undefined;
    vi.stubGlobal('window', {
      addEventListener: (event: string, listener: () => void) => {
        if (event === 'online') onOnline = listener;
      },
    });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveTurn = r; })));

    const phone = new PhoneLink<{ t: string }, BaseView>('trivia', { keep: () => false });
    phone.join('BCDF', 'Sam');
    expect(net.peers).toHaveLength(0);

    onOnline?.();
    (document as { visibilityState: string }).visibilityState = 'visible';
    visibilityChanged();
    expect(net.peers).toHaveLength(0);

    resolveTurn(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(net.peers).toHaveLength(1);
    expect((net.peers[0] as FakePeer).options.config.iceServers).toEqual([...SITE.iceServers, turn]);
    phone.leave();
  });
});
