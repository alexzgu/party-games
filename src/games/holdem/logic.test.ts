import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';

function setup(n = 3, settings: Partial<L.Settings> = {}) {
  let g = L.newGame('g', 'HOLD', { ...L.DEFAULT_SETTINGS, ...settings });
  for (let i = 0; i < n; i++) g = (L.join(g, `p${i}`, `P${i}`, new Set()) as { game: L.Game }).game;
  return L.start(g, 100, seeded(7));
}

describe('Texas Holdem logic', () => {
  it('posts blinds, deals 2 hole cards each, and preserves total chips across a full hand', () => {
    let g = setup(3, { chips: 1000, blind: 10 });
    expect(g.phase).toBe('bet');
    expect(g.street).toBe('preflop');
    expect(g.seats).toEqual(['p0', 'p1', 'p2']);
    expect(g.holes.p0).toHaveLength(2);
    expect(g.bets.p1).toBe(10); // SB
    expect(g.bets.p2).toBe(20); // BB
    expect(g.turn).toBe('p0'); // UTG acts first pre-flop

    // p0 calls, p1 calls, p2 checks -> Flop (3 board cards)
    g = L.act(g, 'p0', g.at, { t: 'call' }, 200);
    g = L.act(g, 'p1', g.at, { t: 'call' }, 300);
    g = L.act(g, 'p2', g.at, { t: 'check' }, 400);
    expect(g.street).toBe('flop');
    expect(g.board).toHaveLength(3);
    expect(g.turn).toBe('p1'); // SB acts first post-flop

    // Check down flop, turn, river to showdown
    for (let i = 0; i < 9; i++) {
      g = L.act(g, g.turn!, g.at, { t: 'check' }, 500 + i * 10);
    }
    expect(g.phase).toBe('showdown');
    expect(g.board).toHaveLength(5);
    expect(g.showdown?.byFold).toBe(false);
    expect(g.showdown?.pot).toBe(60);
    const totalChips = Object.values(g.chips).reduce((a, b) => a + b, 0);
    expect(totalChips).toBe(3000);
  });

  it('wins immediately without revealing cards when everyone else folds', () => {
    let g = setup(3);
    g = L.act(g, 'p0', g.at, { t: 'fold' }, 200);
    g = L.act(g, 'p1', g.at, { t: 'fold' }, 300);
    expect(g.phase).toBe('showdown');
    expect(g.showdown?.byFold).toBe(true);
    expect(g.showdown?.rows).toEqual([{ pid: 'p2', won: 30, label: 'Won by fold' }]);
    expect(g.showdown?.rows[0].cards).toBeUndefined();
  });

  it('handles all-in side pots and conserves total chips', () => {
    let g = setup(3, { chips: 100, blind: 10 });
    // Give p0 a shorter stack before raising
    g = { ...g, chips: { p0: 50, p1: 200, p2: 200 } };
    const startTotal = 50 + 200 + 200 + L.potTotal(g);
    // p0 shoves all-in for 50, p1 raises to 120, p2 calls 120 -> runout to showdown
    g = L.act(g, 'p0', g.at, { t: 'raise', to: 50 }, 200);
    g = L.act(g, 'p1', g.at, { t: 'raise', to: 120 }, 300);
    g = L.act(g, 'p2', g.at, { t: 'call' }, 400);
    // Check down flop, turn, river between p1 and p2
    while (g.phase === 'bet') {
      g = L.act(g, g.turn!, g.at, { t: 'check' }, 500);
    }
    expect(g.phase).toBe('showdown');
    expect(g.board).toHaveLength(5);
    const endTotal = Object.values(g.chips).reduce((a, b) => a + b, 0);
    expect(endTotal).toBe(startTotal);
  });

  it('uses heads-up blind and turn order with 2 players', () => {
    let g = setup(2, { chips: 500, blind: 10 });
    expect(g.bets.p0).toBe(10); // Dealer posts SB
    expect(g.bets.p1).toBe(20); // Non-dealer posts BB
    expect(g.turn).toBe('p0'); // Dealer acts first pre-flop
    g = L.act(g, 'p0', g.at, { t: 'call' }, 200);
    g = L.act(g, 'p1', g.at, { t: 'check' }, 300);
    expect(g.street).toBe('flop');
    expect(g.turn).toBe('p1'); // Non-dealer acts first post-flop
  });
});
