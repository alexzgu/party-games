import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import classic from '../../content/brawl/classic.json';
import * as history from '../../lib/history';
import type { Drawing } from '../../lib/ink';
import * as packs from '../../lib/packs/brawl';
import { BOT_PID } from '../../lib/room/host-link.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { host } from './host.svelte';
import * as L from './logic';
import type { HostCommand, ToHost } from './protocol';
import * as store from './store';
import type { View } from './view';

const bot = BOT_PID + 'older';
const watcher = 'watch';
const drawing: Drawing = [{ c: 0, w: 5, p: [10, 20, 4, 0] }];
const short = { id: 'short', name: 'Short Pack', blurb: 'One title', titles: ['Tiny contender'] };
const views = new Map<string, View>();
const art = new Map<string, Record<string, Drawing>>();
const hooks = host.link['hooks'];
const game = () => host.game!;
const view = (pid: string) => views.get(pid)!;

// Simulate admitted phones at the HostLink hooks, in welcome/leave order.
function connect(pid: string, name = pid) {
  const seat = hooks.hello(pid, name, host.online);
  if ('error' in seat) throw new Error(seat.error);
  host.link.online = new Set([...host.online, seat.pid]);
  seat.then();
}

function disconnect(pid: string, leave = false) {
  host.link.online = new Set([...host.online].filter((online) => online !== pid));
  if (leave) hooks.left(pid);
  else host['tick']();
}

function room() {
  connect(bot, 'Older bot');
  connect('a', 'Alice');
  connect('b', 'Bob');
  connect(watcher, SPECTATOR_JOIN_NAME);
}

function message(pid: string, msg: ToHost) {
  hooks.message(pid, msg);
}

function command(pid: string, cmd: HostCommand['cmd'], generation = view(pid).generation!) {
  message(pid, { t: 'host', cmd, ...generation });
}

function next() {
  vi.setSystemTime(Date.now() + 1000);
  command('a', 'next');
}

function until(phase: L.Phase) {
  for (let i = 0; i < 64 && game().phase !== phase; i++) next();
  expect(game().phase).toBe(phase);
}

function drawAssigned() {
  const at = game().at;
  const artists = [...host.online].filter((pid) => view(pid).draw);
  for (const pid of artists) message(pid, { t: 'draw', at, name: `${pid} fighter`, d: drawing });
}

beforeEach(() => {
  vi.useFakeTimers();
  host.game = L.newGame('game-one', 'BCDF', L.DEFAULT_SETTINGS);
  host.link.online = new Set();
  vi.spyOn(packs, 'brawlPacks').mockReturnValue([classic, short]);
  vi.spyOn(host.link, 'pids').mockImplementation(() => [...host.online]);
  vi.spyOn(host.link, 'send').mockImplementation((pid, msg) => {
    const frame = msg as { t: 'view'; v: View } | { t: 'art'; id: string; d: Drawing };
    if (frame.t === 'view') views.set(pid, frame.v);
    else if (frame.t === 'art') art.set(pid, { ...art.get(pid), [frame.id]: frame.d });
  });
  vi.spyOn(store, 'saveGame').mockReturnValue(true);
  vi.spyOn(store, 'saveArt').mockResolvedValue(true);
  vi.spyOn(store, 'clearArt').mockResolvedValue();
  vi.spyOn(history, 'record').mockReturnValue('history');
});

afterEach(() => {
  host.close();
  views.clear();
  art.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('passes leadership between live human seats and rejects commands from former leaders, watchers and bots', () => {
  room();
  expect(view('a')).toMatchObject({ hostPid: 'a', canStart: true });
  disconnect('a');
  expect(view('b')).toMatchObject({ hostPid: 'b', canStart: true });
  for (const pid of ['a', watcher, bot]) command(pid, 'start');
  expect(game().phase).toBe('lobby');
  command('b', 'start');
  expect(game().phase).toBe('lobby');
  expect(host.startGate.pending).toBeTruthy();
  host.startGate.confirm(host.startGate.pending, () => host.start());
  expect(game().phase).toBe('draw');
  command('b', 'pause');
  expect(view('b')).toMatchObject({ paused: true, canResume: true, canNext: false });
  connect('a', 'Alice');
  expect(view('b')).toMatchObject({ hostPid: 'a', canResume: false });
  command('b', 'resume');
  expect(game().frozen).not.toBeNull();
  command('a', 'resume');
  expect(game().frozen).toBeNull();
});

it('lets a watcher leave and rejoin a full roster without changing players or packs', () => {
  for (let i = 0; i < L.MAX_PLAYERS; i++) connect(`p${i}`);
  const full = game();
  expect(hooks.hello('extra', 'Extra', host.online)).toHaveProperty('error');
  expect(hooks.hello(watcher, SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('then');
  expect(hooks.known(watcher)).toBe(false);
  connect(watcher, SPECTATOR_JOIN_NAME);
  expect(view(watcher)).toMatchObject({ spectator: true, spectators: 1, players: full.players, canStart: false });
  disconnect(watcher, true);
  expect(hooks.known(watcher)).toBe(false);
  expect(view('p0').spectators).toBe(0);
  connect(watcher, SPECTATOR_JOIN_NAME);
  expect(view('p0')).toMatchObject({ spectators: 1, players: full.players });
  expect(game()).toBe(full);
});

it('serves published fighter art to watchers, rejects watcher actions and gives late players the next round', () => {
  room();
  command('a', 'start');
  const firstDraw = game();
  message(watcher, { t: 'draw', at: game().at, name: 'Watcher fighter', d: drawing });
  expect(game()).toBe(firstDraw);
  expect(host.art).toEqual({});

  connect('late', 'Late Player');
  expect(view('late').draw).toBeUndefined();
  expect(view('late').artists).not.toContain('late');
  drawAssigned();
  expect(game().phase).toBe('challenge');
  const challenger = L.current(game()).artists[1];
  const opponent = view(challenger).draw!.opponent!;
  expect(view(watcher).draw).toBeUndefined();
  message(watcher, { t: 'art?', id: opponent.id });
  expect(art.has(watcher)).toBe(false);
  message(challenger, { t: 'art?', id: opponent.id });
  expect(art.get(challenger)?.[opponent.id]).toEqual(drawing);
  drawAssigned();
  expect(game().phase).toBe('title');
  next();
  expect(game().phase).toBe('vote');
  expect(view(watcher).cards?.[0]).toEqual(opponent);
  message(watcher, { t: 'art?', id: opponent.id });
  expect(art.get(watcher)?.[opponent.id]).toEqual(drawing);
  expect(view(watcher).vote).toBe(false);
  message(watcher, { t: 'vote', at: game().at, side: 1 });
  expect(game().votes).toEqual({});
  message('late', { t: 'vote', at: game().at, side: 0 });
  next();
  expect(view(watcher).result?.votes).toEqual([1, 0]);

  until('scores');
  next();
  expect(view('late')).toMatchObject({ phase: 'draw', round: 2, draw: { id: expect.any(String) } });
  drawAssigned();
  drawAssigned();
  until('tag');
  const tags = game().tags;
  expect(view(watcher).options).toBeUndefined();
  message(watcher, { t: 'tag', at: game().at, id: '' });
  expect(game().tags).toEqual(tags);
});

it('rejects delayed bout commands across phase changes and rematches', () => {
  room();
  command('a', 'start');
  drawAssigned();
  drawAssigned();
  until('vote');
  const bout = view('a').generation!;
  next();
  expect(game().phase).toBe('payout');
  command('a', 'pause', bout);
  expect(game().frozen).toBeNull();
  until('over');
  command('a', 'rematch');
  expect(game()).toMatchObject({ phase: 'lobby', round: 0 });
  expect(game().id).not.toBe(bout.id);
  command('a', 'start');
  command('a', 'skip', bout);
  // Isolate game ID validation by supplying the live phase and counter with the old ID.
  command('a', 'pause', { ...view('a').generation!, id: bout.id });
  expect(game()).toMatchObject({ phase: 'draw', frozen: null });
});

it('requires fresh TV consent after a roster change while a leader’s pack request is pending', () => {
  host.game = L.newGame('game-one', 'BCDF', { ...L.DEFAULT_SETTINGS, packs: [short.id] });
  room();
  command('a', 'start');
  const stale = host.asked;
  expect(stale).toBeTruthy();
  expect(view('a')).toMatchObject({ phase: 'lobby', lendPending: true, canStart: false });
  connect('extra');
  expect(host.asked).toBe('');
  command('a', 'start');
  expect(host.asked).toBeTruthy();
  expect(host.asked).not.toBe(stale);
  host.start(stale);
  expect(game()).toMatchObject({ phase: 'lobby', titles: [], settings: { packs: [short.id] } });
  host.start(host.asked);
  expect(game()).toMatchObject({ phase: 'draw', lent: [classic.name], settings: { packs: [short.id] } });
});

it('tracks storage failure reactively and preserves HostHooks.art for handover', () => {
  room();
  expect(hooks.hello('bot-spoof', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  expect(host.saveFailed).toBe(false);
  vi.mocked(store.saveGame).mockReturnValueOnce(false);
  command('a', 'start');
  expect(host.saveFailed).toBe(true);
  vi.mocked(store.saveGame).mockReturnValue(true);
  drawAssigned();
  expect(host.saveFailed).toBe(false);
  expect(hooks.art?.()).toBe(host.art);
  expect(Object.keys(hooks.art?.() ?? {}).length).toBeGreaterThan(0);
});
