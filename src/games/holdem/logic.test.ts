import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { HostSession } from './host.svelte';
import { tableControl } from '../../lib/room/table-control';
import { view } from './view';

function setup(n = 3, settings: Partial<L.Settings> = {}) {
  let g = L.newGame('g', 'HOLD', { ...L.DEFAULT_SETTINGS, ...settings });
  for (let i = 0; i < n; i++) g = (L.join(g, `p${i}`, `P${i}`, new Set()) as { game: L.Game }).game;
  return L.start(g, 100, seeded(7));
}

describe('Texas Holdem logic', () => {
  it('a delayed leader skip cannot fold the next player after a call', () => {
    const session = new HostSession();
    const g = setup(3);
    session.game = g;
    session.link.online = new Set(g.seats);
    const send = session.link['hooks'].message;
    const skip = tableControl('skip', view(g, 100, 'p0'));
    expect(skip).toMatchObject({ cmd: 'skip', id: 'g', phase: 'bet', at: g.at });
    send('p0', { t: 'call', at: g.at });
    expect(session.game.turn).toBe('p1');
    const afterCall = session.game;
    send('p0', skip);
    expect(session.game).toBe(afterCall);
    expect(session.game.folded).toEqual([]);
    send('p0', tableControl('skip', view(afterCall, 200, 'p0')));
    expect(session.game.folded).toEqual(['p1']);
    expect(session.game.turn).toBe('p2');
  });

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

  it('keeps the hand alive when one remaining contender is already all-in', () => {
    let g = setup();
    g = { ...g, chips: { ...g.chips, p1: 15 } };
    const total = Object.values(g.chips).reduce((a, b) => a + b, L.potTotal(g));
    g = L.act(g, 'p0', g.at, { t: 'call' }, 200);
    g = L.act(g, 'p1', g.at, { t: 'raise', to: 25 }, 300);
    g = L.leave(g, 'p0', 400);
    expect(g.phase).toBe('bet');
    expect(g.turn).toBe('p2');
    g = L.act(g, 'p2', g.at, { t: 'call' }, 500);
    expect(g.phase).toBe('showdown');
    expect(Object.values(g.chips).reduce((a, b) => a + b, 0)).toBe(total);
  });

  it('refunds uncalled slices to a contributor who leaves before showdown', () => {
    let g = setup();
    g = { ...g, chips: { ...g.chips, p1: 50, p2: 20 } };
    const total = Object.values(g.chips).reduce((a, b) => a + b, L.potTotal(g));
    g = L.act(g, 'p0', g.at, { t: 'raise', to: 100 }, 200);
    g = L.act(g, 'p1', g.at, { t: 'call' }, 300);
    g = L.kick(g, 'p0', 400);
    g = L.act(g, 'p2', g.at, { t: 'call' }, 500);
    expect(g.phase).toBe('showdown');
    expect(g.chips.p0).toBe(940);
    expect(g.showdown?.rows.reduce((sum, row) => sum + row.won, 0)).toBe(160);
    expect(Object.values(g.chips).reduce((a, b) => a + b, 0)).toBe(total);
  });

  it('does not reopen raises after a short all-in until a full raise or a new street', () => {
    let g = setup(4);
    g = { ...g, chips: { ...g.chips, p1: 15 } };
    g = L.act(g, 'p3', g.at, { t: 'call' }, 200);
    g = L.act(g, 'p0', g.at, { t: 'call' }, 300);
    g = L.act(g, 'p1', g.at, { t: 'raise', to: 25 }, 400);

    const full = L.act(g, 'p2', g.at, { t: 'raise', to: 45 }, 500);
    expect(full.turn).toBe('p3');
    expect(L.act(full, 'p3', full.at, { t: 'raise', to: 65 }, 600).currentBet).toBe(65);

    g = L.act(g, 'p2', g.at, { t: 'call' }, 500);
    g = L.afterReload(g, 550);
    expect(g.turn).toBe('p3');
    expect(L.act(g, 'p3', g.at, { t: 'raise', to: 45 }, 600)).toBe(g);
    g = L.act(g, 'p3', g.at, { t: 'call' }, 700);
    g = L.act(g, 'p0', g.at, { t: 'call' }, 800);
    expect(g.street).toBe('flop');
    expect(g.turn).toBe('p2');
    expect(L.act(g, 'p2', g.at, { t: 'raise', to: 20 }, 900).currentBet).toBe(20);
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

  it('preserves kicked players across rematch while letting leavers rejoin', () => {
    let g = setup(4);
    g = L.kick(g, 'p3', 200);
    g = L.leave(g, 'p2', 300);
    const next = L.rematch(g, 'g2', g.settings);
    expect(next.phase).toBe('lobby');
    expect(next.players.map((p) => p.pid)).toEqual(['p0', 'p1']);
    expect(next.kicked).toEqual(['p3']);
    expect(L.join(next, 'p3', 'P3', new Set())).toEqual({ error: 'The host removed you from this room.' });
    const rejoined = L.join(next, 'p2', 'P2', new Set());
    expect('game' in rejoined && rejoined.game.players.map((p) => p.pid)).toEqual(['p0', 'p1', 'p2']);
  });
});

it('doubles the blinds every few hands, unless they are set to stay', () => {
  const s = { ...L.DEFAULT_SETTINGS, blind: 10, rise: 5 };
  expect([1, 5, 6, 10, 11, 21].map((h) => L.blindAt(s, h))).toEqual([10, 10, 20, 20, 40, 160]);
  expect(L.blindAt({ ...s, rise: 0 }, 50)).toBe(10);
  const g = L.newGame('g', 'HOLD', s);
  expect(L.blindAt({ chips: 1000, blind: 25, seconds: 30 }, 30)).toBe(25); // a game saved before blinds rose
  expect(g.minRaise).toBe(20);
});
