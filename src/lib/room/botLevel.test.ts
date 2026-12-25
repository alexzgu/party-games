import { describe, expect, it } from 'vitest';
import { big2Brain } from '../../games/big2/bot';
import * as B from '../../games/big2/logic';
import { view as big2View } from '../../games/big2/view';
import { fishBrain } from '../../games/fish/bot';
import * as F from '../../games/fish/logic';
import { view as fishView } from '../../games/fish/view';
import { holdemBrain } from '../../games/holdem/bot';
import * as H from '../../games/holdem/logic';
import { view as holdemView } from '../../games/holdem/view';
import type { Rank } from '../cards/deck';
import { seeded, type Brain, type BotView } from './bots';
import type { BotLevel } from './botLevel.svelte';

// Whole games of one easy bot against one hard one, each seeing only its own phone, taking turns to start.
const LEVELS: Record<string, BotLevel> = { a: 'easy', b: 'hard' };
const pair = (i: number) => (i % 2 ? ['a', 'b'] : ['b', 'a']).map((pid) => ({ pid, name: pid }));

function player<V extends BotView>(brain: () => Brain<V>, rand: () => number) {
  const seats = Object.fromEntries(Object.keys(LEVELS).map((pid) => [pid, { brain: brain(), mem: {} }]));
  const look = (pid: string, view: V) => seats[pid].brain.decide({ view, me: pid, left: null, rand, mem: seats[pid].mem, level: LEVELS[pid] });
  return look;
}

describe('easy bots', () => {
  it('leave Big 2 with more points than hard ones', () => {
    const points = { a: 0, b: 0 }, rand = seeded(5);
    for (let i = 0; i < 80; i++) {
      const move = player(big2Brain, rand);
      let g = B.start({ ...B.newGame(`g${i}`, 'BCDF', { ...B.DEFAULT_SETTINGS, deals: 1 }), players: pair(i) }, 0, rand);
      while (g.phase === 'turn') {
        for (const p of ['a', 'b']) if (p !== g.turn) move(p, big2View(g, 1, p));
        const pid = g.turn!, m = move(pid, big2View(g, 1, pid))!.act()[0] as { t: string; cards: number[] };
        const next = m.t === 'play' ? B.play(g, pid, g.at, m.cards, 1) : B.pass(g, pid, g.at, 1);
        expect(next).not.toBe(g);
        g = next;
      }
      points.a += B.total(g, 'a'); points.b += B.total(g, 'b');
    }
    expect(points.a).toBeGreaterThan(points.b * 1.4);
  });

  it('lay down fewer books in Go Fish', () => {
    const books = { a: 0, b: 0 }, rand = seeded(6);
    for (let i = 0; i < 80; i++) {
      const move = player(fishBrain, rand);
      let g = F.start({ ...F.newGame(`g${i}`, 'BCDF', F.DEFAULT_SETTINGS), players: pair(i) }, 0, rand);
      for (let n = 0; g.phase !== 'over' && n < 2000; n++) {
        const plans = ['a', 'b'].map((p) => move(p, fishView(g, 1, p)));
        if (g.phase !== 'turn') { g = F.step(g, 1, rand); continue; }
        const m = plans[g.turn === 'a' ? 0 : 1]!.act()[0] as { to: string; rank: Rank };
        g = F.ask(g, g.turn!, g.at, m.to, m.rank, 1);
      }
      expect(g.phase).toBe('over');
      books.a += g.books.a.length; books.b += g.books.b.length;
    }
    expect(books.b).toBeGreaterThan(books.a * 1.15);
  });

  it("lose their chips at Hold'em", () => {
    const won = { a: 0, b: 0 }, rand = seeded(7);
    for (let i = 0; i < 24; i++) {
      const move = player(holdemBrain, rand);
      let g = H.start({ ...H.newGame(`g${i}`, 'HOLD', { ...H.DEFAULT_SETTINGS, chips: 500, blind: 20 }), players: pair(i) }, 0, rand);
      for (let n = 0; g.phase !== 'over' && n < 600; n++) {
        if (g.phase !== 'bet') { g = H.step(g, 1, rand); continue; }
        const pid = g.turn!, next = H.act(g, pid, g.at, move(pid, holdemView(g, 1, pid))!.act()[0] as H.Move, 1);
        expect(next).not.toBe(g);
        g = next;
      }
      won[H.stack(g, 'a') > H.stack(g, 'b') ? 'a' : 'b']++;
    }
    expect(won.b).toBeGreaterThan(won.a * 1.5);
  });
});
