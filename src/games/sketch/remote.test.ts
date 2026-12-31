import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import * as packs from '../../lib/packs/sketch';
import { DEFAULT_SETTINGS, MAX_PLAYERS, newGame } from './core';
import { host } from './host.svelte';
import type { HostCommand } from './protocol';
import type { PhoneView } from './view';
import * as store from './store';

const hooks = host.link['hooks'];
const game = () => host.game!;
const views = new Map<string, PhoneView>();
const view = (pid: string) => views.get(pid)!;
const bot = 'bot-first';
const stroke = [{ c: 0, w: 5, p: [10, 10] }];

function join(pid: string, name = pid) {
  const seat = hooks.hello(pid, name, host.online);
  if ('error' in seat) throw new Error(seat.error);
  host.link.online = new Set([...host.online, seat.pid]);
  seat.then();
}
function disconnect(pid: string) {
  host.link.online = new Set([...host.online].filter((p) => p !== pid));
  host['tick']();
}
function cmd(pid: string, cmd: HostCommand['cmd'], dir?: number, at = game().at) {
  hooks.message(pid, { t: 'host', cmd, ...view(pid).generation, at, ...(dir === undefined ? {} : { dir }) });
}
function skip() {
  vi.advanceTimersByTime(900);
  cmd('a', 'skip');
}
function room(mode: 'guess' | 'telephone') {
  host.game = newGame('session', 'BCDF', { ...DEFAULT_SETTINGS, mode, rounds: 1 });
  join(bot); join('a'); join('b'); join('w', SPECTATOR_JOIN_NAME);
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-01'));
  vi.spyOn(host.link, 'pids').mockImplementation(() => [...host.online]);
  vi.spyOn(host.link, 'send').mockImplementation((pid, msg) => {
    if ('v' in msg) views.set(pid, msg.v as PhoneView);
  });
  vi.spyOn(store, 'saveGame').mockReturnValue(true);
  vi.spyOn(store, 'saveArt').mockResolvedValue(true);
  vi.spyOn(store, 'clearArt').mockResolvedValue();
});
afterEach(() => {
  host.game = null;
  host.close();
  host['lastSkip'] = -Infinity;
  views.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('keeps handoffs private and transfers album control to the oldest online human', () => {
  room('telephone');
  expect(view('w').hostPid).toBe('a');
  cmd(bot, 'start'); cmd('w', 'start');
  expect(game().phase).toBe('lobby');
  cmd('a', 'start');
  join('late');
  expect(view('late').order).toEqual([bot, 'a', 'b']);
  expect(view('late').task).toBeUndefined();
  expect(view('w').task).toBeUndefined();
  hooks.message('w', { t: 'line', at: game().at, text: 'fake' });
  expect(game().tel!.chains.flat().every((e) => e === null)).toBe(true);
  hooks.message('a', { t: 'line', at: game().at, text: 'Private handoff' });
  skip();
  expect([bot, 'a', 'b'].map((p) => view(p).task?.line)).toContain('Private handoff');
  expect(JSON.stringify(view('w'))).not.toContain('Private handoff');
  const id = view('a').task!.id;
  hooks.message('w', { t: 'draw', at: game().at, d: stroke });
  expect(host.art).toEqual({});
  hooks.message('a', { t: 'draw', at: game().at, d: stroke });
  skip();
  expect([bot, 'a', 'b'].map((p) => view(p).task?.art)).toContain(id);
  expect(view('w').task).toBeUndefined();
  vi.mocked(host.link.send).mockClear();
  hooks.message('w', { t: 'art?', id });
  expect(host.link.send).not.toHaveBeenCalled();
  skip();
  expect(view('w').album).toMatchObject({ entry: 0, chain: 0 });
  expect(view('w').album?.next).toBeUndefined();
  vi.mocked(host.link.send).mockClear();
  hooks.message('w', { t: 'art?', id });
  expect(host.link.send).not.toHaveBeenCalled();
  const first = game().at;
  cmd('a', 'rematch'); cmd('a', 'page', -1);
  expect(game().at).toBe(first);
  disconnect('a');
  expect(view('b').hostPid).toBe('b');
  cmd('a', 'page', 1); cmd(bot, 'page', 1); cmd('w', 'page', 1);
  expect(game().at).toBe(first);
  cmd('b', 'page', 1); cmd('b', 'page', 1, first);
  expect(view('w').album?.entry).toBe(1);
  join('a');
  cmd('b', 'page', -1);
  expect(view('w').album?.entry).toBe(1);
  cmd('a', 'page', -1);
  expect(view('w').album?.entry).toBe(0);
  for (let i = 0; i < 8; i++) cmd('a', 'page', 1);
  expect(view('w').album?.end).toBe(true);
  const end = game();
  cmd('a', 'page', 1);
  expect(game()).toBe(end);
  cmd('a', 'rematch');
  expect(game().phase).toBe('lobby');
});

it('serves public live ink mid-stroke and keeps named late guessers eligible', () => {
  room('guess');
  cmd('a', 'start');
  expect(view(bot).offer).toHaveLength(3);
  expect(view('w').offer).toBeUndefined();
  expect(view('a').offer).toBeUndefined();
  hooks.message('w', { t: 'pick', at: game().at, i: 0 });
  expect(game().phase).toBe('pick');
  hooks.message(bot, { t: 'pick', at: game().at, i: 0 });
  const at = game().at;
  hooks.message(bot, { t: 'ink', at, n: 1, all: stroke });
  join('mid', SPECTATOR_JOIN_NAME);
  const id = view('mid').ink!;
  expect(view('mid').word).toBeUndefined();
  expect(view('mid').guessing).toBe(false);
  hooks.message('mid', { t: 'art?', id });
  expect(host.link.send).toHaveBeenLastCalledWith('mid', { t: 'art', id, d: stroke, n: 1 });
  const delta = { i: 0, o: 2, d: [{ c: 0, w: 5, p: [4, 0] }] };
  hooks.message(bot, { t: 'ink', at, n: 2, ...delta });
  expect(host.link.send).toHaveBeenCalledWith('mid', { t: 'ink', id, n: 2, ...delta });
  const art = host.art;
  hooks.message('mid', { t: 'ink', at, n: 3, all: [] });
  hooks.message('mid', { t: 'guess', at, text: game().dg!.word });
  expect(host.art).toBe(art);
  expect(game().dg!.feed).toEqual([]);
  join('late');
  expect(view('late').guessing).toBe(true);
  hooks.message('late', { t: 'guess', at, text: game().dg!.word });
  expect(view('mid').got).toEqual(['late']);
  cmd('a', 'pause');
  disconnect('a');
  cmd('a', 'resume'); cmd('mid', 'resume'); cmd(bot, 'resume');
  expect(view('b').canResume).toBe(true);
  cmd('b', 'resume');
  join('a');
  skip();
  expect(view('mid').phase).toBe('reveal');
  vi.advanceTimersByTime(900);
  cmd('a', 'next');
  skip(); skip();
  expect(view('mid').phase).toBe('over');
  cmd('a', 'rematch');
  expect(view('mid').phase).toBe('lobby');
});

it('admits a watcher beside a full roster and lets the watcher leave and rejoin', () => {
  room('guess');
  for (let i = 3; i < MAX_PLAYERS; i++) join('p' + i);
  expect(hooks.hello('extra', 'Extra', host.online)).toHaveProperty('error');
  join('extra', SPECTATOR_JOIN_NAME);
  expect(view('extra')).toMatchObject({ spectator: true, spectators: 2 });
  hooks.left('extra');
  disconnect('extra');
  expect(hooks.known('extra')).toBe(false);
  join('extra', SPECTATOR_JOIN_NAME);
  expect(view('extra').players).toHaveLength(MAX_PLAYERS);
  expect(view('extra').players.some((p) => p.pid === 'extra')).toBe(false);
});

it('requires fresh TV consent after the roster changes a pending pack request', () => {
  const classic = packs.sketchPacks().find((p) => p.id === 'classic')!;
  vi.spyOn(packs, 'sketchPacks').mockReturnValue([
    { ...classic, words: ['Apple'] }, { ...classic, id: 'loan', name: 'Loan' },
  ]);
  room('guess');
  cmd('a', 'start');
  const old = host.asked;
  expect(old).toBeTruthy();
  expect(view('a')).toMatchObject({ lendPending: true, canStart: false });
  cmd('a', 'start');
  expect(game().phase).toBe('lobby');
  join('late');
  expect(view('a').lendPending).toBe(false);
  cmd('a', 'start');
  expect(host.asked).toBeTruthy();
  expect(host.asked).not.toBe(old);
  host.start(old);
  expect(game().phase).toBe('lobby');
  host.start(host.asked);
  expect(game().phase).toBe('pick');
});

it('tracks storage failure reactively, blocks bot-ID spectator collisions, and preserves HostHooks.art', () => {
  room('telephone');
  expect(hooks.hello('bot-spoof', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  expect(host.saveFailed).toBe(false);
  vi.mocked(store.saveGame).mockReturnValueOnce(false);
  cmd('a', 'start');
  expect(host.saveFailed).toBe(true);
  vi.mocked(store.saveGame).mockReturnValue(true);
  skip();
  expect(host.saveFailed).toBe(false);
  hooks.message('a', { t: 'draw', at: game().at, d: stroke });
  expect(hooks.art?.()).toBe(host.art);
  expect(Object.keys(hooks.art?.() ?? {}).length).toBe(1);
});
