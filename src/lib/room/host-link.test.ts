import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostLink, SLEEP_GAP, type HostHooks } from './host-link.svelte';
import { LINK_TIMEOUT, PING_MS } from './net';
import { newKey } from './seats';
import { deviceFor } from './devices.svelte';
import { autoFace } from '../faces';
import { faceOf } from '../faces.svelte';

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
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  doc = fakeDocument();
  vi.stubGlobal('document', doc);
});

afterEach(() => {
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
