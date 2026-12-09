import { expect, it } from 'vitest';
import { BOT_PID } from '../../lib/room/host-link.svelte';
import { demo } from './demo';
import { table, withFour } from './fixtures.test-helper';
import { lettersFor, roundStatus } from './labels';
import * as L from './logic';
import { view } from './view';
import { secrecy } from './view.test-helper';

it('serializes only the addressed hand and pick while passing and grabbing', () => {
  let g = withFour(table(8));
  g = L.pass(g, 'b', { t: 'pass', deal: g.deal, beat: 0, card: String(g.hands.b[0]) }, 99).game;
  expect(view(g, 99, 'a').players.find((p) => p.pid === 'b')?.locked).toBe(true);
  secrecy(g, 99);
  g = L.grab(g, 'a', { t: 'grab', deal: g.deal, open: true }, 100).game;
  secrecy(g, 100);
  expect(view(g, 100).lastRound).toBeUndefined();
  g = L.tick(g, g.grabAt!);
  const result = view(g, 5200);
  expect(result.lastRound?.revealed).toEqual(g.hands.a);
  expect(result.lastRound).not.toHaveProperty('hands');
  expect(view({ ...g, phase: 'over' }, 5300).lastRound).toEqual(result.lastRound);
});

it('chooses the first active online human and sorts final standings by score then misses', () => {
  const bot = BOT_PID + '1';
  const g = { ...table(), players: [{ pid: bot, name: 'Bot' }, ...table().players] };
  expect(view(g, 0).hostPid).toBe('a');
  expect(view(g, 0, undefined, { online: new Set([bot, 'c', 'd']) }).hostPid).toBe('c');
  expect(view({ ...g, kicked: ['c'] }, 0, undefined, { online: new Set([bot, 'c', 'd']) }).hostPid).toBe('d');
  const done: L.Game = { ...g, phase: 'over', score: { a: 2, b: 1, c: 2 }, misses: { a: 3, b: 0, c: 1 } };
  expect(view(done, 0).players.map((p) => p.pid)).toEqual(['c', 'a', 'b', 'd']);
  expect(lettersFor(0)).toBe('');
  expect(lettersFor(3)).toBe('SPO');
  expect(lettersFor(7)).toBe('SPOON');
});

it('has self-contained demos for public and private screens', () => {
  expect(demo('lobby', false).phase).toBe('lobby');
  expect(demo('passing', false).you).toBeUndefined();
  expect(demo('full', true).players).toHaveLength(8);
  expect(demo('picked', true).you?.picked).not.toBeNull();
  expect(roundStatus(demo('open', true))).toContain('Four of a kind');
  expect(roundStatus(demo('paused', true))).toBe('Paused');
  expect(demo('grab', true).you?.grabbed).toBe(true);
  expect(demo('result', false).lastRound?.revealed).toHaveLength(4);
  expect(demo('over', false).phase).toBe('over');
});
