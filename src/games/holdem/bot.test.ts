import { describe, expect, it } from 'vitest';
import { cardList } from '../../lib/cards/notation';
import { seeded } from '../../lib/room/bots';
import { choose, holdemBrain, potShare } from './bot';
import { demo } from './demo';
import * as L from './logic';
import { readToHost } from './protocol';
import { view, type View } from './view';

const pair = (cards: string): NonNullable<View['hole']> => {
  const [a, b] = cardList(cards);
  return [a, b];
};

function table(count: number, rand = seeded(12)) {
  const g = L.newGame('game', 'HOLD', { chips: 250, blind: 25, seconds: 30 });
  g.players = Array.from({ length: count }, (_, i) => ({ pid: String(i), name: 'Player ' + i }));
  return L.start(g, 0, rand);
}

describe('Hold’em bot', () => {
  const base = demo('preflop', true);
  const decision = (hole: string, changes: Partial<View>) =>
    choose({ ...base, hole: pair(hole), ...changes }, 'a', () => 0);

  it.each([
    ['As Ah', '', 'raise'], ['2c 7h', '', 'fold'],
    ['As Js', '2s 4s 8s', 'raise'], ['2c 7h', '3h Jd As', 'fold'],
  ])('plays %s on [%s] against a large bet', (hole, board, action) => {
    const cards = board ? cardList(board) : [];
    expect(decision(hole, { board: cards, currentBet: 300, minRaise: 150 })).toEqual(
      action === 'raise' ? { t: 'raise', at: base.at, to: 450 } : { t: 'fold', at: base.at });
    expect(decision(hole, { board: cards, currentBet: 0 })?.t).toBe(action === 'raise' ? 'raise' : 'check');
  });

  it('calls affordable bets and respects closed raising and short stacks', () => {
    expect(decision('2c 7h', { currentBet: 20 })?.t).toBe('call');
    expect(decision('Ah As', { currentBet: 100, raiseLocked: true })?.t).toBe('call');
    const players = base.players.map(p => p.pid === 'a' ? { ...p, bet: 10, chips: 35 } : p);
    expect(decision('Ah As', { players, currentBet: 40, minRaise: 30 })).toEqual({ t: 'raise', at: base.at, to: 45 });
    expect(decision('Ah As', { players, currentBet: 80 })?.t).toBe('call');
  });

  it('bets top pair and two pair, and does not fold aces to a normal bet', () => {
    const board = cardList('Kd 8s 3c');
    const pot = { pot: 100, board, currentBet: 0 };
    expect(decision('Ks Ah', pot)?.t).toBe('raise');
    expect(decision('Ks 8h', pot)?.t).toBe('raise');
    expect(decision('7c 2h', pot)?.t).toBe('check');
    const rival = base.players.map((p) => p.pid === 'b' ? { ...p, bet: 200 } : p);
    for (const roll of [0, 0.5, 0.99]) {
      expect(choose({ ...base, board, players: rival, pot: 500, currentBet: 200, hole: pair('As Ah') }, 'a', () => roll)?.t).not.toBe('fold');
    }
  });

  it('pays to draw to a flush only when the price is right', () => {
    const board = cardList('Kd 8d 3c 2s');
    const facing = (bet: number, pot: number) => {
      const players = base.players.map((p) => p.pid === 'b' ? { ...p, bet } : p.pid === 'a' ? p : { ...p, folded: true as const });
      return choose({ ...base, board, players, currentBet: bet, pot, hole: pair('7d 6d') }, 'a', () => 0.99)?.t;
    };
    expect(facing(40, 400)).toBe('call');
    expect(facing(400, 500)).toBe('fold');
  });

  it('judges its chances: aces beat one random hand about 85% of the time, seven others about 39%', () => {
    const share = (rivals: number) => potShare(cardList('As Ah'), [], Array(rivals).fill(false), seeded(5), 4000);
    expect(share(1)).toBeGreaterThan(0.82);
    expect(share(1)).toBeLessThan(0.88);
    expect(share(7)).toBeGreaterThan(0.36);
    expect(share(7)).toBeLessThan(0.41);
  });

  it('wins chips over many hands from players who call everything', () => {
    const rand = seeded(8);
    let net = 0;
    for (let hand = 0; hand < 400; hand++) {
      let g = table(4, rand);
      g = L.dealHand({ ...g, dealerIdx: hand % 4, chips: { '0': 1000, '1': 1000, '2': 1000, '3': 1000 } }, 0, rand);
      while (g.phase === 'bet') {
        const pid = g.turn!;
        const move: L.Move = pid === '0' ? choose(view(g, 1, pid), pid, rand)! : { t: (g.bets[pid] ?? 0) < g.currentBet ? 'call' : 'check' };
        const next = L.act(g, pid, g.at, move, 1);
        expect(next).not.toBe(g);
        g = next;
      }
      net += g.chips['0'] - 1000;
    }
    expect(net).toBeGreaterThan(0);
  });

  it('waits for an actionable private turn', () => {
    for (const changes of [{ paused: true }, { hole: undefined }, { turn: 'd' }, { phase: 'showdown' as const }]) {
      expect(holdemBrain().decide({ view: { ...base, ...changes }, me: 'a', left: base.left, mem: {}, rand: seeded(2) })).toBeNull();
    }
  });

  it('calls the all-in blind heads-up when the third player leaves', () => {
    let g = table(3);
    g = L.dealHand({ ...g, dealerIdx: -1, chips: { '0': 250, '1': 250, '2': 40 } }, 1, seeded(4));
    g = L.leave(g, '0', 2);
    expect(g.turn).toBe('1');
    const v = view(g, 3, '1');
    expect(v.raiseLocked).toBe(true);
    expect(L.act(g, '1', g.at, { t: 'raise', to: 100 }, 3)).toBe(g);
    const move = choose({ ...v, hole: pair('As Ah') }, '1', () => 0)!;
    expect(move.t).toBe('call');
    expect(L.act(g, '1', move.at, move, 3).showdown?.pot).toBe(80);
  });

  it('calls all-in for the smaller main pot while deeper stacks contest the side pot', () => {
    let g = table(3);
    g = L.dealHand({ ...g, dealerIdx: -1, chips: { '0': 250, '1': 60, '2': 250 } }, 1, seeded(4));
    g = L.act(g, '0', g.at, { t: 'raise', to: 250 }, 2);
    for (const pid of ['1', '2']) {
      const move = choose({ ...view(g, 3, pid), hole: pair('Ah As') }, pid, () => 0)!;
      expect(move.t).toBe('call');
      g = L.act(g, pid, move.at, move, 3);
    }
    expect(g.showdown?.pot).toBe(560);
    expect(g.chips['1']).toBeLessThanOrEqual(180);
    expect(Object.values(g.chips).reduce((a, b) => a + b)).toBe(560);
  });

  it.each([2, 4, 6])('finishes a seeded %i-seat tournament using only accepted bot messages', count => {
    const rand = seeded(71);
    let g = table(count, rand);
    if (count === 2) {
      expect(g.bets).toEqual({ '0': 25, '1': 50 });
      expect(g.turn).toBe('0');
    }
    for (let step = 1; step <= 4000; step++) {
      const stacks = Object.values(g.chips);
      expect(stacks.every(n => Number.isSafeInteger(n) && n >= 0)).toBe(true);
      expect(stacks.reduce((a, b) => a + b) + (g.phase === 'bet' ? L.potTotal(g) : 0)).toBe(count * 250);
      if (g.phase === 'over') break;
      if (g.phase === 'showdown') {
        g = L.step(g, step, rand);
        continue;
      }
      const pid = g.turn!;
      const v = view(g, step, pid);
      const plan = holdemBrain().decide({ view: v, me: pid, left: v.left, rand, mem: {} });
      expect(plan).toBeTruthy();
      const messages = plan!.act();
      expect(messages).toHaveLength(1);
      const move = readToHost(messages[0]);
      if (!move || move.t === 'host') throw new Error('Expected a betting message');
      const next = L.act(g, pid, move.at, move, step);
      expect(next.at).toBeGreaterThan(g.at);
      g = next;
    }
    expect(g.phase).toBe('over');
    expect(g.handNum).toBeGreaterThan(1);
  });
});

it('shows fixed public and private screens for each betting street and settled phase', () => {
  for (const street of ['preflop', 'flop', 'turn', 'river']) {
    expect(demo(street, true)).toMatchObject({ phase: 'bet', street, turn: 'a' });
    expect(demo(street, true).hole).toHaveLength(2);
    expect(demo(street, false).hole).toBeUndefined();
  }
  expect(demo('watching', true).hole).toBeUndefined();
  expect(demo('full', false).players).toHaveLength(L.MAX_PLAYERS);
  expect(demo('paused', false).paused).toBe(true);
  for (const phase of ['lobby', 'showdown', 'over']) expect(demo(phase, false).phase).toBe(phase);
});
