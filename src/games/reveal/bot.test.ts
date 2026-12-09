import { expect, it } from 'vitest';
import { builtinItems } from '../../lib/pictures/builtin';
import { seeded } from '../../lib/pictures/seed';
import { brain, botView } from './bot';
import { room } from './fixtures.test-helper';
import * as L from './logic';
import { readToHost } from './protocol';
import { phoneView } from './view';

it('submits legal procedural ink from a private draw view and never for spectators', () => {
  const game = L.start(room('draw'), [], 0);
  const view = botView(phoneView(game, 0, 'a'), false);
  expect(view.phase).toBe('draw');
  const rand = seeded(86);
  const look = { view, me: 'a', left: view.left, rand, mem: {} };
  const plan = brain.decide(look)!;
  expect(plan.wait).toBeGreaterThan(0);
  expect(plan.wait).toBeLessThan(L.DRAW_MS);
  expect(readToHost(plan.act()[0])).toMatchObject({ t: 'draw' });
  expect(brain.decide({ ...look, view: botView(phoneView(game, 0), false) })).toBeNull();
});

it('deduces a matching word from only its public mask and does not guess once solved', () => {
  const pictures = builtinItems(['nature']);
  let game = L.start(room('builtin'), pictures, 0);
  for (let i = 0; i < 4; i++) game = L.sharpen(game, i);
  const publicView = phoneView(game, 10, 'a');
  const view = botView(publicView, false);
  const look = { view, me: 'a', left: view.left, rand: seeded(333), mem: {} };
  expect(JSON.stringify(view)).not.toContain(L.pictureAt(game)!.answer);
  const message = readToHost(brain.decide(look)!.act()[0]);
  expect(message).toEqual({ t: 'guess', text: L.pictureAt(game)!.answer, round: game.round });
  if (message?.t !== 'guess') throw new Error('Missing guess');
  game = L.guess(game, 'a', message.text, 11, undefined, message.round).game;
  expect(brain.decide({ ...look, view: botView(phoneView(game, 11, 'a'), false) })).toBeNull();
});
