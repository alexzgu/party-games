import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as packs from '../../lib/packs/snark';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { host } from './host.svelte';
import * as L from './logic';
import type { Command } from './protocol';
import type { PlayerView } from './view';
import * as store from './store';

const hooks = host.link['hooks'];
const views = new Map<string, PlayerView>();
const game = () => host.game!;
const view = (pid: string) => views.get(pid)!;
const bot = 'bot-old';
const watch = () => connect('watch', SPECTATOR_JOIN_NAME);

function connect(pid: string, name = pid) {
  const seat = hooks.hello(pid, name, host.online);
  if ('error' in seat) throw new Error(seat.error);
  host.link.online = new Set([...host.online, seat.pid]);
  seat.then();
}

function disconnect(pid: string) {
  host.link.online = new Set([...host.online].filter((p) => p !== pid));
  host['tick']();
}

function command(pid: string, cmd: Command, generation = view(pid).generation!) {
  hooks.message(pid, { t: 'host', cmd, ...generation });
}

beforeEach(() => {
  vi.useFakeTimers();
  host.game = L.newGame('BCDF', { ...L.DEFAULT_SETTINGS, rounds: 2, final: 'duels' });
  host.link.online = new Set();
  vi.spyOn(host.link, 'pids').mockImplementation(() => [...host.online]);
  vi.spyOn(host.link, 'send').mockImplementation((pid, msg) => {
    if ('v' in msg) views.set(pid, msg.v as PlayerView);
  });
  vi.spyOn(store, 'saveGame').mockReturnValue(true);
  connect(bot);
  connect('a');
  connect('b');
  watch();
});

afterEach(() => {
  host.end();
  views.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('passes command authority between connected humans', () => {
  expect(view('watch').hostPid).toBe('a');
  disconnect('a');
  expect(view('b').hostPid).toBe('b');
  for (const pid of ['a', bot, 'watch']) command(pid, 'start');
  expect(game().phase).toBe('lobby');
  command('b', 'start');
  expect(game().phase).toBe('lobby');
  expect(host.startGate.pending).toBeTruthy();
  host.startGate.confirm(host.startGate.pending, () => host.start());
  expect(game().phase).toBe('write');
  connect('a');
  expect(view('b').hostPid).toBe('a');
  for (const pid of ['b', bot, 'watch']) command(pid, 'pause');
  expect(game().paused).toBeNull();
  command('a', 'pause');
  disconnect('a');
  expect(view('b').controls?.resume).toBe(true);
  command('b', 'resume');
  expect(game().paused).toBeNull();
});

it('keeps watching outside the full roster, including after leaving and rejoining', () => {
  for (let i = 3; i < L.MAX_PLAYERS; i++) connect('p' + i);
  expect(hooks.hello('extra', 'Extra', host.online)).toHaveProperty('error');
  const full = game();
  hooks.left('watch');
  disconnect('watch');
  expect(hooks.known('watch')).toBe(false);
  expect(view('a').spectators).toBe(0);
  watch();
  expect(game()).toBe(full);
  expect(view('watch')).toMatchObject({ spectator: true, spectators: 1,
    screen: { k: 'lobby', players: L.MAX_PLAYERS } });
});

it('broadcasts public screens throughout play and applies commands only to their generation', () => {
  const lobby = view('a').generation!;
  const screens = new Set<string>();
  function inspect() {
    const v = view('watch');
    expect(v.spectator).toBe(true);
    expect(Object.values(v.controls!)).not.toContain(true);
    screens.add(v.screen.k);
    if (['late', 'show', 'watchVote'].includes(v.screen.k)) {
      expect(JSON.stringify(v.screen)).not.toMatch(/"(tasks|safety|authors?|by|mine|ballots|choices|own|voted)":/);
    }
    return v.screen;
  }
  inspect();
  command('a', 'start');
  const write = view('a').generation!;
  connect('late');
  const reducer = vi.spyOn(L, 'fromPhone');
  for (let turn = 0; turn < 40; turn++) {
    const s = inspect();
    if (s.k === 'over') break;
    vi.advanceTimersByTime(900);
    const g = game();
    if (g.phase === 'write') {
      expect(s.k).toBe('late');
      if (g.round !== write.round) {
        command('a', 'skip', write);
        expect(game()).toBe(g);
      }
      const item = g.items[0];
      if (item.kind === 'final') throw new Error('Expected a duel');
      const answer = item.kind === 'lines'
        ? { t: 'lines', lines: ['First', 'Second', 'Third'] }
        : { t: 'answer', text: 'Public answer' };
      reducer.mockClear();
      hooks.message('watch', { ...answer, i: 0, r: g.round });
      expect(reducer).not.toHaveBeenCalled();
      hooks.message(item.a === L.HOUSE ? item.b : item.a, { ...answer, i: 0, r: g.round });
      const generation = view('a').generation!;
      host.skip();
      const advanced = game();
      expect(advanced.phase).not.toBe('write');
      command('a', 'skip', generation);
      expect(game()).toBe(advanced);
    } else if (g.phase === 'vote') {
      expect(s.k).toBe('watchVote');
      if (g.round === 1 && g.at === 0) {
        expect(s).toMatchObject({ answers: expect.arrayContaining(['Public answer']) });
        const vote = { t: 'vote', r: g.round, at: g.at, c: 'a' };
        reducer.mockClear();
        hooks.message('watch', vote);
        expect(reducer).not.toHaveBeenCalled();
        expect(view('late').screen).toMatchObject({ k: 'vote', own: false });
        hooks.message('late', vote);
        expect(game().items[0].ballots).toHaveProperty('late');
      }
      command('a', 'skip');
    } else {
      command('a', g.phase === 'show' ? 'skip' : 'next');
    }
  }
  expect([...screens].sort()).toEqual(['late', 'lobby', 'over', 'reveal', 'scores', 'show', 'watchVote']);
  command('a', 'rematch');
  command('a', 'start', lobby);
  expect(game().phase).toBe('lobby');
});

it('requires fresh TV consent when a leader requests borrowed packs and the roster changes', () => {
  const available = packs.snarkPacks();
  vi.spyOn(packs, 'snarkPacks').mockReturnValue([
    { ...available[0], id: 'tiny', prompts: ['Only one'], finals: [] }, ...available,
  ]);
  host.game = { ...game(), settings: { ...game().settings, packIds: ['tiny'] } };
  command('a', 'start');
  const stale = host.asked;
  expect(stale).toBeTruthy();
  expect(view('a')).toMatchObject({ lendPending: true, controls: { start: false } });
  connect('extra');
  command('a', 'start');
  expect(host.asked).toBeTruthy();
  expect(host.asked).not.toBe(stale);
  host.start(stale);
  expect(game().phase).toBe('lobby');
  host.start(host.asked);
  expect(game().phase).toBe('write');
  expect(game().lent?.prompts.length).toBeGreaterThan(0);
});

it('preserves custom pack prompts, safety answers and finals across host handover when successor lacks the pack', () => {
  const builtins = packs.snarkPacks();
  const customPack = {
    id: 'college-custom',
    name: 'College Custom',
    blurb: 'Dorm life',
    custom: true,
    prompts: Array.from({ length: 12 }, (_, i) => `Dorm prompt ${i}`),
    safety: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`Dorm prompt ${i}`, `Dorm safety ${i}`])),
    finals: Array.from({ length: 4 }, (_, i) => ({
      prompt: `Three dorm rules ${i}`,
      house: ['No microwave fish', 'Lock the door', 'Buy earplugs'] as [string, string, string],
    })),
  };
  const packSpy = vi.spyOn(packs, 'snarkPacks').mockReturnValue([customPack, ...builtins]);

  host.game = { ...game(), settings: { ...game().settings, rounds: 2, final: 'duels', packIds: ['college-custom'] } };
  command('a', 'start');
  expect(game().phase).toBe('write');
  expect(game().deck?.map((d) => d.id)).toEqual(['college-custom']);
  expect(game().items.every((it) => it.prompt.startsWith('Dorm prompt '))).toBe(true);

  // Handover to a successor phone that ONLY has built-in packs installed (customPack is gone!).
  const handedOver = store.validGame(JSON.parse(JSON.stringify(game())))!;
  expect(handedOver).not.toBeNull();
  packSpy.mockReturnValue(builtins);
  host.game = handedOver;

  // Advance from round 1 to the three-line duel final on the successor.
  while (game().phase !== 'scores' && game().phase !== 'over') {
    vi.advanceTimersByTime(900);
    host.skip();
  }
  expect(game().phase).toBe('scores');
  vi.advanceTimersByTime(900);
  host.skip();
  expect(game().phase).toBe('write');
  expect(game().round).toBe(2);
  // Every final duel prompt comes from the handed-over custom pack, NOT Classic!
  expect(game().items.length).toBeGreaterThan(0);
  expect(game().items.every((it) => it.kind === 'lines' && it.prompt.startsWith('Three dorm rules '))).toBe(true);
});

it('tracks storage failure reactively and blocks bot-ID spectator collisions', () => {
  expect(hooks.hello('bot-spoof', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  expect(host.saveFailed).toBe(false);
  vi.mocked(store.saveGame).mockReturnValueOnce(false);
  command('a', 'start');
  expect(host.saveFailed).toBe(true);
  vi.mocked(store.saveGame).mockReturnValue(true);
  command('a', 'pause');
  expect(host.saveFailed).toBe(false);
});
