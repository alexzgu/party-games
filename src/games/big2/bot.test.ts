import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { cardList as cards } from '../../lib/cards/notation';
import { big2Brain, choose } from './bot';
import * as L from './logic';
import { lowestSingle, plays } from './moves';
import { readToHost } from './protocol';
import { view, type View } from './view';

const base: View = {
  id: 'game', phase: 'turn', at: 5, left: 25000, total: 30000, paused: false, deal: 1, deals: 3, scored: 0, turn: 'b1', log: [],
  players: [{ pid: 'b1', name: '🤖 Ada', cards: 3, points: 0 }, { pid: 'p1', name: 'Sam', cards: 4, points: 0 }],
  hand: cards('4c 9h 9s'),
};
const decide = (v: Partial<View>) => big2Brain().decide({ view: { ...base, ...v }, me: 'b1', left: 25000, rand: seeded(3), mem: {} });
const move = (v: Partial<View>) => decide(v)!.act()[0];

describe('Big 2 bot', () => {
  it('on its own turn, after a short wait, leads the play that finishes soonest, beats the table as cheaply as it can, or passes', () => {
    const plan = decide({})!;
    expect([plan.wait >= 1000, plan.wait < 25000]).toEqual([true, true]);
    // The nines will likely win the trick, and then the four goes out; the four first would hand over the lead.
    expect(move({})).toEqual({ t: 'play', at: 5, cards: cards('9h 9s') });
    expect(move({ hand: cards('4c 9d Jh') })).toEqual({ t: 'play', at: 5, cards: cards('4c') });
    expect(move({ table: { by: 'p1', cards: cards('5d 5s'), kind: 'pair' } })).toEqual({ t: 'play', at: 5, cards: cards('9h 9s') });
    expect(move({ table: { by: 'p1', cards: cards('2d'), kind: 'single' } })).toEqual({ t: 'pass', at: 5 });
    expect([decide({ turn: 'p1' }), decide({ phase: 'result' })]).toEqual([null, null]);
  });

  it('sends only messages the host reads as sent, and the host refuses anything else', () => {
    for (const m of [move({}), move({ table: { by: 'p1', cards: cards('2d'), kind: 'single' } })]) expect(readToHost(m)).toEqual(m);
    expect([readToHost({ t: 'play', at: 5, cards: [] }), readToHost({ t: 'play', at: 5, cards: [52] }), readToHost({ t: 'pass', at: 0 }), readToHost({ t: 'ask', at: 5 })])
      .toEqual([null, null, null, null]);
  });

  const rival = (cardsLeft: number) => ({ players: [base.players[0], { ...base.players[1], cards: cardsLeft }] });
  const led = (hand: string, left = 10) => choose({ ...base, ...rival(left), hand: cards(hand) });

  it('leads pairs and five-card hands, not only single cards', () => {
    expect(led('4c 4h Ks 2s')).toMatchObject({ cards: cards('4c 4h') });
    expect(led('3c 4h 5s 6d 7c Ks 2s')).toMatchObject({ cards: cards('3c 4h 5s 6d 7c') });
  });

  it('follows with a loose card before breaking up a pair', () => {
    const table = { by: 'p1', cards: cards('5d'), kind: 'single' as const };
    expect(choose({ ...base, ...rival(10), table, hand: cards('6c 6s 9d Ah') })).toMatchObject({ cards: cards('9d') });
  });

  it('plays high against someone with one card left, and never a low single when it can lead a pair', () => {
    const table = { by: 'p1', cards: cards('5d'), kind: 'single' as const };
    expect(choose({ ...base, ...rival(1), table, hand: cards('6c 8h 10s 2s') })).toMatchObject({ cards: cards('2s') });
    expect(led('3c 9h 9s Jd', 1)).toMatchObject({ cards: cards('9h 9s') });
  });

  it('remembers the cards played in this deal and forgets the last deal’s', () => {
    const brain = big2Brain(), mem: Record<string, unknown> = {};
    const see = (v: Partial<View>) => brain.decide({ view: { ...base, turn: 'p1', ...v }, me: 'b1', left: null, rand: seeded(1), mem });
    see({ log: [{ n: 1, k: 'play', by: 'p1', cards: cards('2s') }] });
    see({ log: [{ n: 9, k: 'play', by: 'p1', cards: cards('2h') }] });
    expect(mem.seen).toEqual(new Set(cards('2s 2h')));
    see({ deal: 2, log: [{ n: 9, k: 'play', by: 'p1', cards: cards('2h') }, { n: 10, k: 'deal', deal: 2 }, { n: 11, k: 'play', by: 'p1', cards: cards('3d') }] });
    expect(mem.seen).toEqual(new Set(cards('3d')));
  });

  it.each([2, 4])('at a table of %i, ends with far fewer points than players who lead low singles and play whatever fits', (n) => {
    const rand = seeded(n);
    let mine = 0, theirs = 0;
    for (let deal = 0; deal < 150; deal++) {
      let g = L.newGame('g', 'BCDF', { ...L.DEFAULT_SETTINGS, deals: 1 });
      g.players = Array.from({ length: n }, (_, i) => ({ pid: `p${i}`, name: `P${i}` }));
      g = L.start(g, 0, rand);
      const me = `p${deal % n}`;
      while (g.phase === 'turn') {
        const pid = g.turn!, need = L.need(g), hand = L.hand(g, pid);
        const easy = need.table ? plays(hand, need)[0]?.cards : [lowestSingle(hand, need)!];
        const m = pid === me ? choose(view(g, 1, pid))! : easy ? { t: 'play' as const, cards: easy } : { t: 'pass' as const };
        const next = m.t === 'play' ? L.play(g, pid, g.at, m.cards, 1) : L.pass(g, pid, g.at, 1);
        expect(next).not.toBe(g);
        g = next;
      }
      for (const p of g.roster) if (p === me) mine += L.total(g, p); else theirs += L.total(g, p) / (n - 1);
    }
    expect(mine).toBeLessThan(theirs * 0.7);
  }, 30_000); // 150 whole deals: over a second alone, several on a busy machine
});
