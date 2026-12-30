// When a room moves to another device: a phone takes it over only once its host is really gone, and
// a host whose room went on elsewhere steps down instead of running a second one (handover.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NEXT_MS, QUIET_MS, SILENT_MS, savedRoom } from './handover';
import { HostLink } from './host-link.svelte';
import { PhoneLink, type BaseView, type Sent } from './phone-link.svelte';
import { newKey } from './seats';
import { load, save } from '../storage';

/** A stand-in for the online service: peers by id, and links between them. */
interface Conn { open: boolean; on_: Record<string, (x?: unknown) => void>; other?: Conn; on(e: string, f: (x?: unknown) => void): void; send(m: unknown): void; close(): void }
interface Peer { id: string | null; open: boolean; destroyed: boolean; disconnected: boolean; on_: Record<string, (x?: unknown) => void>; links: Conn[] }
const net = vi.hoisted(() => ({ ids: new Map<string, unknown>(), dead: new Set<string>() }));
vi.mock('./net', async (original) => ({
  ...(await original<typeof import('./net')>()),
  makePeer: (id: string | null) => {
    const end = (): Conn => {
      const c: Conn = {
        open: false, on_: {}, on: (e, f) => { c.on_[e] = f; },
        send: (m) => { const o = c.other; if (c.open && o?.open) { const copy = JSON.parse(JSON.stringify(m)); setTimeout(() => o.on_.data?.(copy), 5); } },
        close: () => { if (!c.open) return; c.open = false; c.on_.close?.(); c.other?.close(); },
      };
      return c;
    };
    const peer = {
      id, open: false, destroyed: false, disconnected: false, on_: {} as Peer['on_'], links: [] as Conn[],
      on: (e: string, f: (x?: unknown) => void) => { peer.on_[e] = f; },
      reconnect: () => {},
      destroy: () => { peer.destroyed = true; peer.open = false; if (id && net.ids.get(id) === peer) net.ids.delete(id); for (const c of peer.links) c.close(); },
      connect: (to: string) => {
        const [a, b] = [end(), end()];
        [a.other, b.other] = [b, a];
        const host = net.ids.get(to) as typeof peer | undefined;
        setTimeout(() => {
          if (net.dead.has(to)) return; // the service still lists a host that is gone
          if (!host) return peer.on_.error?.({ type: 'peer-unavailable' });
          a.open = b.open = true;
          peer.links.push(a);
          host.links.push(b);
          host.on_.connection?.(b);
          a.on_.open?.();
        }, 20);
        return a;
      },
    };
    setTimeout(() => {
      if (peer.destroyed) return;
      if (id && (net.ids.has(id) || net.dead.has(id))) { peer.destroyed = true; return peer.on_.error?.({ type: 'unavailable-id' }); }
      if (id) net.ids.set(id, peer);
      peer.open = true;
      peer.on_.open?.();
    }, 20);
    return peer;
  },
}));

const doc = { visibilityState: 'visible', seen: [] as (() => void)[], addEventListener: (_: string, f: () => void) => { doc.seen.push(f); }, removeEventListener: () => {} };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  Object.assign(doc, { visibilityState: 'visible', seen: [] });
  vi.stubGlobal('document', doc);
  net.ids.clear();
  net.dead.clear();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ID = 'toy';

/** A host's link with a two-line game: whoever says hello has a row, saved as a game's store does. */
function hosting(room = ''): HostLink {
  const players: { pid: string; name: string }[] = [];
  const link: HostLink = new HostLink(ID, {
    hello: (pid, name) => ({ pid, name, fresh: !players.some((p) => p.pid === pid), then: () => {
      if (!players.some((p) => p.pid === pid)) players.push({ pid, name });
      save(`${ID}:host`, { code: 'ABCD', phase: 'play', players, room: link.room });
      link.send(pid, { t: 'view', v: { left: null, paused: false } });
    } }),
    message: () => {}, left: () => {}, known: (pid) => players.some((p) => p.pid === pid), vacant: () => false, move: () => {},
  });
  link.open('ABCD', room);
  return link;
}
const phoneHere = () => new PhoneLink<{ t: string }, BaseView, Sent>(ID, { keep: () => false });

/** A host, and one phone seated in its room and first in line. */
async function room() {
  const host = hosting();
  await wait(50);
  const phone = phoneHere();
  phone.join('ABCD', 'Ann');
  await wait(3000);
  await vi.waitFor(() => expect(phone.link).toBe('live'));
  await wait(1500);
  expect(host.heir).toBe(phone.me!.pid);
  return { host, phone, hostId: [...net.ids.keys()][0] };
}
/** The host's device dies; `listed`: the online service has not noticed. */
function die(host: HostLink, hostId: string, listed = false) {
  const h = host as unknown as { peer: { destroy(): void } | null; pinger: ReturnType<typeof setInterval>; sparer: ReturnType<typeof setInterval> };
  clearInterval(h.pinger);
  clearInterval(h.sparer);
  if (listed) net.dead.add(hostId);
  const peer = h.peer;
  h.peer = null;
  peer!.destroy();
}

describe('the next in line', () => {
  it('takes the room once nobody runs it any more, and not before', async () => {
    const { host, phone, hostId } = await room();
    die(host, hostId);
    await wait(QUIET_MS - 3000);
    expect(phone.takeOver).toBe(false);
    await wait(6000);
    expect(phone.takeOver).toBe(true);
    expect(await phone.inherit()).toBe(true);
    expect([phone.link, phone.me!.code]).toEqual(['idle', '']);
    expect(savedRoom(ID)).toMatchObject({ game: { code: 'ABCD', players: [{ pid: phone.me!.pid }] } });
    expect(load(`${ID}:here`, null)).toEqual({ pid: phone.me!.pid, name: 'Ann', on: true });
  });

  it('waits longer when the host only does not answer: it may be this phone that is cut off', async () => {
    const { host, phone, hostId } = await room();
    die(host, hostId, true);
    await wait(QUIET_MS + 8000);
    expect(phone.takeOver).toBe(false);
    await wait(SILENT_MS - QUIET_MS);
    expect(phone.takeOver).toBe(true);
  });

  it('second in line gives the first its chance', async () => {
    const { host, phone, hostId } = await room();
    (phone as unknown as { spare: { rank: number } }).spare.rank = 1;
    die(host, hostId);
    await wait(QUIET_MS + NEXT_MS - 3000);
    expect(phone.takeOver).toBe(false);
    await wait(6000);
    expect(phone.takeOver).toBe(true);
  });

  it('takes nothing while asleep, nor for the time it slept', async () => {
    const { host, phone, hostId } = await room();
    die(host, hostId);
    await wait(4000);
    doc.visibilityState = 'hidden';
    for (const f of doc.seen) f();
    await wait(60_000);
    expect(phone.takeOver).toBe(false);
    doc.visibilityState = 'visible';
    for (const f of doc.seen) f();
    await wait(5000);
    expect(phone.takeOver).toBe(false);
    await wait(QUIET_MS);
    expect(phone.takeOver).toBe(true);
  });

  it('leaves the room be when this device is in the middle of another of its own', async () => {
    const { host, phone, hostId } = await room();
    die(host, hostId);
    save(`${ID}:host`, { code: 'WXYZ', phase: 'play', players: [], room: newKey() });
    await wait(QUIET_MS + 5000);
    expect(phone.takeOver).toBe(true);
    expect(await phone.inherit()).toBe(false);
    expect(load<{ code: string } | null>(`${ID}:host`, null)?.code).toBe('WXYZ');
    expect(phone.link).toBe('lost');
    await wait(5000);
    expect(phone.takeOver).toBe(false);
  });

  it('takes nothing when the host ends the game', async () => {
    const { host, phone } = await room();
    host.close();
    await wait(QUIET_MS + SILENT_MS);
    expect([phone.takeOver, phone.link]).toEqual([false, 'stopped']);
  });
});

describe('the old host', () => {
  it('passes the room on: the next in line has it at once, and this device lets the code go', async () => {
    const { host, phone, hostId } = await room();
    host.passOn();
    await wait(100);
    expect(phone.takeOver).toBe(true);
    expect(host.passed).toBe(false);
    // Asked for its room while it lets go, it no longer speaks for it: the new host must not step down.
    expect(await phone.inherit()).toBe(true);
    const next = hosting(load<{ room: string }>(`${ID}:host`, { room: '' }).room);
    await wait(15_000);
    expect([host.passed, next.passed, next.status]).toEqual([true, false, 'open']);
    expect(net.ids.has(hostId)).toBe(true);
  });

  it('back later, finds its room run elsewhere and steps down; the new one stays', async () => {
    const { host, phone, hostId } = await room();
    const id = host.room;
    die(host, hostId);
    await wait(QUIET_MS + 5000);
    expect(await phone.inherit()).toBe(true);
    const next = hosting(id);
    await wait(100);
    const back = hosting(id);
    await wait(5000);
    expect([back.passed, next.passed, next.status]).toEqual([true, false, 'open']);
  });

  it('keeps its room when the code is only held by a leftover, or by someone else’s room', async () => {
    const { host, hostId } = await room();
    const id = host.room;
    die(host, hostId, true);
    const back = hosting(id);
    await wait(20_000);
    expect(back.passed).toBe(false);
    net.dead.clear();
    await wait(10_000);
    expect([back.passed, back.status]).toEqual([false, 'open']);
    const other = hosting();
    await wait(5000);
    expect([other.passed, back.passed]).toEqual([false, false]);
  });
});

describe('handover suppresses early-end History across all 9 non-card room games', () => {
  const cases = [
    {
      name: 'snark',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/snark/host.svelte'), import('../../games/snark/logic')]);
        const g = L.newGame('BCDF', L.DEFAULT_SETTINGS);
        host.game = { ...g, phase: 'write', players: [{ pid: 'a', name: 'Ann', color: 0, score: 500, active: true }] };
        return { link: host.link, shut: () => host.end() };
      },
    },
    {
      name: 'brawl',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/brawl/host.svelte'), import('../../games/brawl/logic')]);
        const g = L.newGame('g1', 'BCDF', L.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'draw',
          players: [{ pid: 'a', name: 'Ann', score: 100 }, { pid: 'b', name: 'Bob', score: 0 }],
          results: [{ title: 'Test', fighters: [null, null], artists: ['a', 'b'], votes: [2, 0], points: [100, 0], winner: 0, rematch: false }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'sketch',
      setup: async () => {
        const [{ host }, core] = await Promise.all([import('../../games/sketch/host.svelte'), import('../../games/sketch/core')]);
        const g = core.newGame('g1', 'BCDF', core.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'guess',
          players: [{ pid: 'a', name: 'Ann', score: 200 }, { pid: 'b', name: 'Bob', score: 0 }],
          dg: { round: 1, order: ['a', 'b'], turn: 0, drawer: 'a', pool: [], offer: [], word: 'Cat', hints: [], shown: 0, got: [], feed: [], close: {}, away: null, points: [] },
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'hand',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/hand/host.svelte'), import('../../games/hand/logic')]);
        const g = L.newGame('g1', 'BCDF', L.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'answer',
          players: [{ pid: 'a', name: 'Ann', score: 1 }, { pid: 'b', name: 'Bob', score: 0 }],
          results: [{ prompt: 'Try ___', by: 'a', texts: ['this'] }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'salad',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/salad/host.svelte'), import('../../games/salad/logic')]);
        const g = L.newGame('BCDF', ['classic'], [], 1, 60_000);
        host.game = {
          ...g, phase: 'present', total: 1, solved: 1,
          players: [{ pid: 'a', name: 'Ann', seat: 0, score: 100, roundPoints: 100, kicked: false }],
        };
        return { link: host.link, shut: () => host.end() };
      },
    },
    {
      name: 'reveal',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/reveal/host.svelte'), import('../../games/reveal/logic')]);
        const g = L.newGame('g1', 'BCDF', L.defaultSettings('builtin'));
        host.game = {
          ...g, phase: 'reveal', round: 1,
          items: [{ id: 'i1', answer: 'Cat', ref: { kind: 'builtin', id: 'cat' } }],
          players: [{ pid: 'a', name: 'Ann', score: 100 }, { pid: 'b', name: 'Bob', score: 0 }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'trivia',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/trivia/host.svelte'), import('../../games/trivia/logic')]);
        const g = L.newGame('g1', 'BCDF', L.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'reveal',
          players: [{ pid: 'a', name: 'Ann', score: 900 }],
          results: [{ category: 'Science', question: 'Q?', right: 'Yes', correct: 1, of: 1 }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'rather',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/rather/host.svelte'), import('../../games/rather/logic')]);
        const g = L.newGame('g1', 'BCDF', L.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'reveal',
          players: [{ pid: 'a', name: 'Ann', score: 1 }],
          results: [{ prompt: 'fly or swim', counts: [1, 0], winner: 0 }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
    {
      name: 'likely',
      setup: async () => {
        const [{ host }, L] = await Promise.all([import('../../games/likely/host.svelte'), import('../../games/likely/logic')]);
        const g = L.newGame('g1', 'BCDF', L.DEFAULT_SETTINGS);
        host.game = {
          ...g, phase: 'reveal',
          players: [{ pid: 'a', name: 'Ann' }],
          scores: { a: 1 },
          results: [{ prompt: 'forget their keys', top: ['Ann'], votes: 1 }],
        };
        return { link: host.link, shut: () => host.close() };
      },
    },
  ] as const;

  it.each(cases)('$name skips History when link.passed is true and logs when false', async ({ name, setup }) => {
    const { clearHistory, history } = await import('../history');
    clearHistory();

    const handed = await setup();
    handed.link.passed = true;
    handed.shut();
    expect(history()).toEqual([]);

    const manual = await setup();
    manual.link.passed = false;
    manual.shut();
    expect(history()).toHaveLength(1);
    expect(history()[0]).toMatchObject({ game: name, finished: false });
  });
});
