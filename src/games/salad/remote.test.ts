import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as packs from '../../lib/packs/salad';
import classic from '../../content/salad/classic.json';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { host } from './host.svelte';
import * as L from './logic';
import type { Command } from './protocol';
import { spectatorView, type PhoneView } from './view';
import type { Secret } from './words';
import * as store from './store';

const views = new Map<string, PhoneView>();
const hooks = host.link['hooks'];
const game = () => host.game!;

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
function command(pid: string, cmd: Command, serial = game().serial) {
  hooks.message(pid, { t: 'host', cmd, serial });
}

beforeEach(() => {
  vi.useFakeTimers();
  host.game = L.newGame('BCDF', ['classic'], classic.secrets as Secret[], 19);
  host.link.online = new Set();
  vi.spyOn(host.link, 'pids').mockImplementation(() => [...host.online]);
  vi.spyOn(host.link, 'send').mockImplementation((pid, msg) => { views.set(pid, (msg as { v: PhoneView }).v); });
  vi.spyOn(store, 'saveGame').mockReturnValue(true);
});
afterEach(() => {
  host.game = null;
  host.end();
  views.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('admits up to sixteen watchers alongside a full room only on accepted hello', () => {
  for (let i = 0; i < L.MAX_PLAYERS; i++) connect('p' + i);
  expect(hooks.hello('extra', 'Extra', host.online)).toHaveProperty('error');
  const full = game();
  expect(hooks.hello('w0', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('then');
  expect(hooks.known('w0')).toBe(false);
  for (let i = 0; i < 16; i++) connect('w' + i, SPECTATOR_JOIN_NAME);
  expect(game()).toBe(full);
  expect(views.get('w0')).toMatchObject({ spectator: true, spectators: 16 });
  expect(hooks.hello('extra', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  disconnect('w0');
  expect(hooks.known('w0')).toBe(false);
  connect('extra', SPECTATOR_JOIN_NAME);
  for (const pid of ['p0', 'p1', 'p2']) {
    if (pid === 'p1') hooks.left(pid);
    if (pid === 'p2') host.game = L.kick(game(), pid);
    expect(hooks.hello(pid, SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  }
  connect('extra', 'New player');
  expect(views.get('extra')).toMatchObject({ spectator: false, spectators: 15 });
  hooks.left('w1');
  expect(hooks.known('w1')).toBe(false);
});

it('refreshes leadership without saving in idle and paused phases and rejects stale commands', () => {
  connect('a'); connect('b'); connect('w', SPECTATOR_JOIN_NAME);
  vi.mocked(store.saveGame).mockClear();
  disconnect('a');
  expect(views.get('w')?.hostPid).toBe('b');
  expect(store.saveGame).not.toHaveBeenCalled();
  command('a', 'start'); command('w', 'start');
  expect(game().phase).toBe('lobby');
  command('b', 'start');
  expect(game().phase).toBe('lobby');
  expect(views.get('b')?.canStart).toBe(false);
  connect('a');
  command('a', 'start');
  command('b', 'next');
  expect(game().phase).toBe('pick');
  command('a', 'pause'); command('a', 'pause');
  vi.mocked(store.saveGame).mockClear();
  disconnect('a');
  expect(views.get('b')).toMatchObject({ hostPid: 'b', hostPaused: true });
  expect(store.saveGame).not.toHaveBeenCalled();
  command('a', 'resume'); command('b', 'next');
  expect(game().paused).not.toBeNull();
  command('b', 'resume');
  const serial = game().serial;
  command('b', 'next', serial); command('b', 'next', serial);
  expect(game().phase).toBe('prepare');
  connect('a');
  command('a', 'next');
  disconnect('a');
  expect(L.held(game())).toBe(true);
  command('b', 'pause'); command('b', 'resume');
  expect(L.held(game())).toBe(true);
  connect('a'); host['tick']();
  expect(L.held(game())).toBe(false);
  disconnect('a'); command('b', 'next');
  expect(game().phase).toBe('reveal');
  for (let i = 0; i < 24 && game().phase !== 'over'; i++) command('b', 'next');
  expect(game().phase).toBe('over');
  command('b', 'rematch'); command('b', 'start', 0);
  expect(game().phase).toBe('lobby');
});

it('rejects spectator gameplay before it reaches the reducer', () => {
  connect('a'); connect('b'); connect('w', SPECTATOR_JOIN_NAME);
  command('a', 'start');
  const reducer = vi.spyOn(L, 'fromPhone');
  for (const msg of [{ t: 'select', index: 0, reshuffled: false }, { t: 'word', frame: 0, slot: 0, value: 'x' },
    { t: 'publish', frame: 0 }, { t: 'guess', id: 'probe', text: 'guess' }]) {
    hooks.message('w', { ...msg, serial: game().serial });
  }
  expect(reducer).not.toHaveBeenCalled();
});

it('projects public fields alone in every phase, including when the requested pid owns a draft', () => {
  connect('a'); connect('b');
  const picked = L.startRound(game(), Date.now());
  const prepared = L.step(picked, Date.now(), host.online);
  const turn = prepared.turns[0];
  const secret = { ...turn.secret!, answer: 'PRIVATE SECRET' };
  const draft = { ...turn.draft!, values: ['PRIVATE VALUE'], choices: [['PRIVATE CHOICE']] };
  const result: L.Result = { answer: 'Public reveal', winner: null, winningGuess: null, reason: 'skipped', points: {}, assistPoints: {} };
  for (const phase of ['lobby', 'pick', 'prepare', 'present', 'reveal', 'scores', 'over'] as const) {
    const seeded = { ...prepared, phase, result, turns: [{ ...turn, secret, offers: [secret], draft }],
      sentences: ['Published clue'], guesses: [{ pid: turn.pid, text: 'Published guess', request: 'PRIVATE ACK', id: 1 }] };
    const view = spectatorView(seeded, turn.pid, Date.now());
    for (const key of ['offers', 'selected', 'secret', 'draft', 'ready', 'reshuffled', 'acknowledged']) {
      expect(view).not.toHaveProperty(key);
    }
    expect(JSON.stringify(view)).not.toContain('PRIVATE');
    expect(view.sentences).toEqual(['Published clue']);
    expect(view.guesses).toEqual([{ id: 1, pid: turn.pid, text: 'Published guess' }]);
    expect(view.result).toEqual(phase === 'reveal' ? result : null);
  }
});

it('settles a deadline before checking Next and rejects an offline fallback leader', () => {
  connect('a'); connect('b'); connect('watch', SPECTATOR_JOIN_NAME);
  disconnect('a'); disconnect('b');
  expect(views.get('watch')?.hostPid).toBe('a');
  command('a', 'start');
  expect(game().phase).toBe('lobby');
  connect('a'); connect('b');
  command('a', 'start');
  const serial = game().serial;
  vi.setSystemTime(game().deadline!);
  command('a', 'next', serial);
  expect(game().phase).toBe('prepare');
  expect(game().serial).toBe(serial + 1);
});

it('requires a fresh shared-screen confirmation for the exact seats still away', () => {
  connect('a'); connect('b'); connect('c'); disconnect('c');
  command('a', 'start');
  const old = host.startGate.pending;
  expect(old).toBeTruthy();
  expect(game().phase).toBe('lobby');
  connect('c'); disconnect('b');
  host.startGate.confirm(old, () => host.start());
  expect(game().phase).toBe('lobby');
  expect(host.startGate.pending).not.toBe(old);
  host.startGate.confirm(host.startGate.pending, () => host.start());
  expect(game().phase).toBe('pick');
  expect(host.startGate.pending).toBe('');
});

it('keeps the same lending approval for rematches, forgetting it after the picks change', () => {
  const full = packs.saladPacks()[0];
  const tiny = { ...full, id: 'tiny', name: 'Tiny', secrets: full.secrets.slice(0, 4), custom: true };
  vi.spyOn(packs, 'allSaladPacks').mockReturnValue([tiny, full]);
  vi.spyOn(store, 'saveSettings').mockImplementation(() => true);
  connect('a'); connect('b');
  host.settings({ packIds: [tiny.id], awayMs: L.AWAY_MS });
  command('a', 'start');
  expect(game().phase).toBe('lobby');
  const key = host.asked;
  expect(key).toBeTruthy();
  host.start(key);
  expect(game().phase).toBe('pick');
  expect(game().packLabels).toEqual([tiny.name, full.name]);
  host.game = { ...game(), phase: 'over' };
  host.rematch();
  expect(host.agreed).toBe(key);
  host.start();
  expect(game().phase).toBe('pick');
  host.game = { ...game(), phase: 'over' };
  host.rematch();
  host.settings({ packIds: [full.id], awayMs: L.AWAY_MS });
  host.settings({ packIds: [tiny.id], awayMs: L.AWAY_MS });
  host.start();
  expect(game().phase).toBe('lobby');
  expect(host.asked).toBe(key);
  expect(host.agreed).toBe('');
});

it('tracks storage failure reactively and blocks bot-ID spectator collisions', () => {
  connect('a'); connect('b');
  expect(hooks.hello('bot-spoof', SPECTATOR_JOIN_NAME, host.online)).toHaveProperty('error');
  expect(host.saveFailed).toBe(false);
  vi.mocked(store.saveGame).mockReturnValueOnce(false);
  command('a', 'start');
  expect(host.saveFailed).toBe(true);
  vi.mocked(store.saveGame).mockReturnValue(true);
  command('a', 'pause');
  expect(host.saveFailed).toBe(false);
});
