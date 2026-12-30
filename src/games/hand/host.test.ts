import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { host } from './host.svelte';
import * as L from './logic';
import type { View } from './view';
import type { HostCommand } from './protocol';
import * as store from './store';

vi.mock('./store', () => ({
  saveGame: vi.fn(), saveSettings: vi.fn(), loadSettings: () => L.DEFAULT_SETTINGS,
}));
vi.mock('../../lib/packs/hand', () => ({
  handPacks: () => ['classic', 'small'].map((id) => ({
    id, name: id, prompts: ['Try ___'], answers: Array.from({ length: id === 'small' ? 1 : 150 }, (_, i) => id + i),
  })),
}));
vi.mock('../../lib/history', () => ({ record: vi.fn() }));

const hooks = host.link['hooks'];
const views = new Map<string, View>();
const state = () => host.game!;
const cmd = (pid: string, cmd: HostCommand, at = state().at) => hooks.message(pid, { t: 'host', cmd, at });
function join(pid: string, name = pid) {
  const result = hooks.hello(pid, name, host.online);
  if ('error' in result) throw Error(result.error);
  host.link.online = new Set([...host.online, result.pid]);
  result.then();
}

beforeEach(() => {
  vi.useFakeTimers();
  host.game = L.newGame('g', 'BCDF', L.DEFAULT_SETTINGS);
  host.link.online = new Set();
  views.clear();
  vi.spyOn(host.link, 'pids').mockImplementation(() => [...host.online]);
  vi.spyOn(host.link, 'send').mockImplementation((pid, msg) => {
    if ('v' in msg) views.set(pid, msg.v as View);
  });
});
afterEach(() => {
  host.close();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('admits watchers in a full room only upon acceptance, caps them and releases disconnected slots', () => {
  for (let i = 0; i < L.MAX_PLAYERS; i++) join('seat' + i);
  const full = state();
  expect(hooks.hello('extra', 'Extra', host.online)).toHaveProperty('error');
  for (const pid of ['seat1', L.HOUSE, 'bot-reserved', '__proto__']) {
    expect(hooks.hello(pid, SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  }
  hooks.hello('pending', SPECTATOR_JOIN_NAME, host.online);
  expect(hooks.known('pending')).toBe(false);
  for (let i = 0; i < 16; i++) join('watch' + i, SPECTATOR_JOIN_NAME);
  expect(hooks.hello('extra', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  expect(views.get('watch0')).toMatchObject({ spectator: true, spectators: 16, hostPid: 'seat0' });
  vi.mocked(store.saveGame).mockClear();
  host.link.online = new Set([...host.online].filter(pid => !['seat0', 'watch0'].includes(pid)));
  host['tick']();
  expect(views.get('watch1')).toMatchObject({ spectators: 15, hostPid: 'seat1' });
  expect(hooks.known('watch0')).toBe(false);
  join('extra', SPECTATOR_JOIN_NAME);
  hooks.left('extra');
  expect(hooks.known('extra')).toBe(false);
  expect(state()).toBe(full);
  expect(store.saveGame).not.toHaveBeenCalled();
});

it('keeps the judge independent of phone succession and rejects watcher inputs before reducers', () => {
  ['bot-first', 'a', 'b', 'c'].forEach(pid => join(pid));
  join('watch', SPECTATOR_JOIN_NAME);
  vi.spyOn(Math, 'random').mockReturnValue(0.3); // seat a judges
  cmd('a', 'start');
  expect(state().round?.judge).toBe('a');
  const apply = vi.spyOn(host, 'apply' as never);
  for (const t of ['play', 'trade', 'spot', 'pick', 'vote', 'host']) {
    hooks.message('watch', { t, cmd: 'next', at: state().at, i: 0, cards: [0], texts: [''], n: 0 });
  }
  expect(apply).not.toHaveBeenCalled();
  expect(views.get('watch')?.hand).toBeUndefined();
  for (const pid of state().round!.players) {
    hooks.message(pid, { t: 'play', at: state().at, cards: [state().hands[pid][0]], texts: [''] });
  }
  expect(state().phase).toBe('judge');
  host.link.online = new Set(['bot-first', 'b', 'c', 'watch']);
  host['tick']();
  expect(views.get('b')?.hostPid).toBe('b');
  cmd('a', 'next');
  hooks.message('b', { t: 'pick', at: state().at, i: 0 });
  hooks.message('b', { t: 'spot', at: state().at, i: 0 });
  expect(state().round?.spotlight).toBeNull();
  expect(state().phase).toBe('judge');
  cmd('b', 'pause');
  const paused = state();
  cmd('b', 'pause');
  expect(state()).toBe(paused);
  cmd('b', 'resume');
  expect(state().paused).toBeNull();
  const oldAt = state().at;
  vi.advanceTimersByTime(L.JUDGE_AWAY_MS);
  host['tick']();
  expect(state().phase).toBe('vote');
  cmd('b', 'next', oldAt);
  expect(state().phase).toBe('vote');
  cmd('b', 'next');
  expect(state().phase).toBe('reveal');
  cmd('b', 'next');
  expect(state().phase).toBe('reveal');
});

it('requires TV consent and invalidates its question on a changed roster or settings', () => {
  ['a', 'b', 'c'].forEach(pid => join(pid));
  host.settings({ ...L.DEFAULT_SETTINGS, packs: ['small'] });
  cmd('a', 'start');
  const key = host.asked;
  expect(key).toBeTruthy();
  expect(views.get('a')?.confirmPacks).toBe(true);
  expect(views.get('b')?.confirmPacks).toBe(false);
  join('d');
  expect(views.get('a')?.confirmPacks).toBe(false);
  host.start(key);
  expect(state().phase).toBe('lobby');
  cmd('a', 'start');
  host.dismiss();
  expect(views.get('a')?.confirmPacks).toBe(false);
  cmd('a', 'start');
  host.settings({ ...state().settings, house: true });
  expect(host.asked).toBe('');
  cmd('a', 'start');
  host.start(host.asked);
  expect(state().phase).toBe('answer');
});

it('excludes removed, left and house seats and guards rematch across generations', () => {
  ['a', 'b', 'c'].forEach(pid => join(pid));
  host.game = { ...state(), phase: 'over', at: 50, kicked: ['a'], left: ['b'],
    players: [{ pid: L.HOUSE, name: 'House', score: 9 }, ...state().players] };
  host.link.online = new Set([...host.online, L.HOUSE]);
  host['tick']();
  expect(views.get('c')?.hostPid).toBe('c');
  for (const pid of ['a', 'b']) expect(hooks.hello(pid, SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  cmd('c', 'rematch', 49);
  expect(state().phase).toBe('over');
  cmd('c', 'rematch');
  expect(state()).toMatchObject({ phase: 'lobby', at: 51 });
});

function startWithAwaySeat(draw: number) {
  vi.spyOn(Math, 'random').mockReturnValue(draw);
  for (const pid of ['a', 'b', 'c', 'd']) join(pid);
  host.link.online = new Set(['b', 'c', 'd']);
  cmd('b', 'start');
  expect(state().phase).toBe('lobby');
  expect(host.startGate.pending).toBeTruthy();
  host.startGate.confirm(host.startGate.pending, () => host.start());
  expect(state().phase).toBe('answer');
  expect(state().hands.a.length).toBeGreaterThan(0);
}

it('asks on the shared screen when a phone leader starts with an away seat', () => {
  startWithAwaySeat(0.3);
  expect(state().round?.judge).toBe('b');
  expect(state().round?.players).toContain('a');
});

it('also asks when the away seat becomes the first judge', () => {
  startWithAwaySeat(0);
  expect(state().round?.judge).toBe('a');
  expect(state().round?.players).toEqual(['b', 'c', 'd']);
});

it('suppresses early-end History when the room was passed on, and logs normally otherwise', async () => {
  const { record } = await import('../../lib/history');
  const scored = () => ({
    ...L.newGame('g', 'BCDF', L.DEFAULT_SETTINGS),
    phase: 'answer' as const,
    players: [{ pid: 'a', name: 'Ann', score: 1 }, { pid: 'b', name: 'Bob', score: 0 }, { pid: 'c', name: 'Cy', score: 0 }],
    results: [{ prompt: 'Try ___', by: 'a', texts: ['this'] }],
  });

  host.game = scored();
  host.link.passed = true;
  host.close();
  expect(record).not.toHaveBeenCalled();

  host.game = scored();
  host.link.passed = false;
  host.close();
  expect(record).toHaveBeenCalledTimes(1);
  expect(vi.mocked(record).mock.calls[0][0]).toMatchObject({ game: 'hand', finished: false });
});
