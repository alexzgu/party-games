import { expect, it } from 'vitest';
import { cardList } from '../../lib/cards/notation';
import { spoonsBrain } from './bot';
import { table, withFour } from './fixtures.test-helper';
import * as L from './logic';
import { view } from './view';

const brain = spoonsBrain();

function decide(g: L.Game, me = 'a', roll = 0) {
  const v = view(g, 0, me);
  return brain.decide({ view: v, me, left: v.left, rand: () => roll, mem: {} });
}

it('protects its most common rank and breaks ties toward higher ranks', () => {
  const g = table();
  g.hands.a = cardList('7s 7d Ks 2c');
  expect(decide(g)).toMatchObject({ wait: 600 });
  expect(decide(g)!.act()).toEqual([{ t: 'pass', deal: 1, beat: 0, card: String(g.hands.a[3]) }]);
  expect(decide(g, 'a', 1)?.wait).toBe(1400);
  expect(L.autoPick(cardList('7s 7d Ks Kc'))).toBe(cardList('7s')[0]);
  expect(L.autoPick(cardList('As Ad Ks Kc'))).toBe(cardList('Ks')[0]);
});

it('opens with four, reacts with a delay, and does not grab twice', () => {
  const g = withFour();
  const open = decide(g)!;
  expect(open.wait).toBe(350);
  expect(decide(g, 'a', 1)?.wait).toBe(800);
  expect(open.act()).toEqual([{ t: 'grab', deal: 1, open: true }]);
  const race = L.grab(g, 'a', { t: 'grab', deal: 1, open: true }, open.wait).game;
  expect(decide(race)).toBeNull();
  expect(decide(race, 'b')?.wait).toBe(450);
  expect(decide(race, 'b', 1)?.wait).toBe(1500);
  expect(decide(race, 'b')?.act()).toEqual([{ t: 'grab', deal: 1, open: false }]);
  expect(decide(L.pause(race, 1000), 'b')).toBeNull();
});

it('plans distinct jobs across beats, rounds, redeals and rematches', () => {
  const g = table();
  const first = decide(g)!;
  const locked = L.pass(g, 'a', first.act()[0] as L.Move & { t: 'pass' }, 600).game;
  expect(decide(locked)).toBeNull();
  const next = L.tick(locked, locked.beatAt!);
  expect(decide(next)?.key).not.toBe(first.key);
  for (const changed of [{ round: 2 }, { id: 'rematch' }, { deal: 2 }]) {
    expect(decide({ ...g, ...changed })?.key).not.toBe(first.key);
  }
});
