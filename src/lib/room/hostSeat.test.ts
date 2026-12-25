import { beforeEach, expect, it, vi } from 'vitest';
import { HostLink } from './host-link.svelte';
import { HostSeat } from './hostSeat.svelte';
import { PhoneLink, type BaseView } from './phone-link.svelte';
import { load, remove, save } from '../storage';

type V = BaseView & { n: number };
const flush = () => new Promise((r) => setTimeout(r));

/** A tiny game on a real host link: a list of players, and a view for everyone after each change. */
function room() {
  const players: { pid: string; name: string }[] = [];
  const heard: [string, unknown][] = [];
  let full = false;
  const link = new HostLink('t', {
    hello: (pid, name, online) => {
      const p = players.find((x) => x.pid === pid);
      if (!p && players.some((x) => x.name === name)) return { error: 'taken' };
      if (!p && full) return { error: 'full' };
      return { pid, name, fresh: !p && !online.has(pid), then: () => { if (!p) players.push({ pid, name }); } };
    },
    message: (pid, m) => heard.push([pid, m]),
    left: () => {}, known: (pid) => players.some((p) => p.pid === pid), vacant: () => true, move: () => {},
  });
  const phone = new PhoneLink<{ t: string }, V>('t', { keep: () => false });
  const seat = new HostSeat('t', link, phone, 20, () => ({ code: 'BCDF', players }));
  return { players, heard, link, phone, seat, fill: () => { full = true; } };
}

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v), removeItem: (k: string) => stored.delete(k),
});
beforeEach(() => { remove('t:here'); remove('t:me'); vi.restoreAllMocks(); });

it('plays on the device that opened the room: views come in, moves go out, and no room is saved to rejoin', async () => {
  save('t:me', { pid: 'me', name: 'Bo', code: 'GHJK' }); // a room elsewhere this device may still go back to
  const r = room();
  expect(r.seat.join('Ann')).toBeNull();
  expect(r.players).toEqual([{ pid: r.seat.pid, name: 'Ann' }]);
  expect(r.link.online.has(r.seat.pid)).toBe(true);
  r.link.send(r.seat.pid, { t: 'view', v: { n: 1, left: null, paused: false } });
  await flush();
  expect(r.phone.link).toBe('live');
  expect(r.phone.view?.n).toBe(1);
  r.phone.send({ t: 'vote' });
  expect(r.heard).toEqual([[r.seat.pid, { t: 'vote' }]]);
  expect(load('t:me', null)).toMatchObject({ code: 'GHJK' });
});

it('comes back to the same seat after a reload, and after watching for a while', () => {
  const r = room();
  r.seat.join('Ann');
  const pid = r.seat.pid;
  r.seat.leave();
  expect(r.seat.pid).toBe('');
  expect(r.link.online.size).toBe(0);
  r.seat.open(false); // reloaded while watching: still watching
  expect(r.seat.pid).toBe('');
  expect(r.seat.join('Other')).toBeNull();
  expect(r.seat.pid).toBe(pid);
  const again = room();
  again.players.push({ pid, name: 'Ann' });
  again.seat.open(false); // reloaded while playing
  expect(again.seat.pid).toBe(pid);
});

it('starts a new room in a new seat, and says why when there is none', () => {
  save('t:here', { pid: 'old', name: 'Ann', on: true });
  const r = room();
  r.seat.open(true);
  expect(r.seat.pid).not.toBe('old');
  expect(r.players).toHaveLength(1);
  const full = room();
  full.fill();
  expect(full.seat.join('Cy')).toBe('full');
  expect(full.seat.pid).toBe('');
  expect(full.phone.link).toBe('idle');
});

it('is out when removed or when the room closes', async () => {
  const r = room();
  r.seat.join('Ann');
  r.link.remove(r.seat.pid, 'bye');
  await flush();
  expect(r.seat.pid).toBe('');
  r.seat.join('Bea');
  r.link.close();
  await flush();
  expect(r.phone.link).toBe('idle');
  expect(r.phone.view).toBeNull();
});
