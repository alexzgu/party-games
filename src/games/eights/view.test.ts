import { describe, expect, it } from 'vitest';
import { cardOf, rankOf } from '../../lib/cards/deck';
import { cardList } from '../../lib/cards/notation';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { view } from './view';

const seats = [
  { pid: 'a', name: 'Maya' },
  { pid: 'b', name: 'Sam' },
  { pid: 'c', name: 'Jules' },
];

describe('Last Card view redaction & public state', () => {
  it('shows each player only their own hand and hides all hands from spectators and table views', () => {
    const g = L.start(
      { ...L.newGame('v1', 'VIEW', L.DEFAULT_SETTINGS), players: seats },
      1000,
      seeded(17),
    );

    const online = new Set(['a', 'b', 'c']);
    const tableV = view(g, 1000, undefined, { spectators: 2, online });
    expect(tableV.hand).toBeUndefined();
    expect(tableV.drawnCard).toBeUndefined();
    expect(tableV.spectators).toBe(2);
    expect(tableV.hostPid).toBe('a');
    expect(tableV.top).toBe(g.discard[0]);
    expect(tableV.stock).toBe(g.stock.length);
    expect(tableV.players.map((p) => p.cards)).toEqual([7, 7, 7]);

    const specV = view(g, 1000, 'a', { spectator: true, spectators: 2, online });
    expect(specV.spectator).toBe(true);
    expect(specV.hand).toBeUndefined();
    expect(specV.drawnCard).toBeUndefined();

    const va = view(g, 1000, 'a', { online });
    const vb = view(g, 1000, 'b', { online });
    expect(va.hand).toHaveLength(7);
    expect(vb.hand).toHaveLength(7);
    expect(new Set(va.hand)).toEqual(new Set(g.hands.a));
    expect(new Set(vb.hand)).toEqual(new Set(g.hands.b));
    // Hands are completely disjoint in a 1-deck game
    for (const c of va.hand!) expect(vb.hand).not.toContain(c);

    // Stock card values are never exposed anywhere in the serialized view
    const raw = JSON.stringify(tableV);
    expect(raw).not.toContain('"hands"');
    expect(raw).not.toContain('"discard"');
  });

  it('exposes drawnCard only to the active player who drew it, never to others or spectators', () => {
    let g = L.start(
      { ...L.newGame('v2', 'DRAW', L.DEFAULT_SETTINGS), players: seats },
      1000,
      seeded(19),
    );
    g = {
      ...g,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      stock: cardList('9h 4c'),
      hands: { a: cardList('3c 4d'), b: cardList('6s 7s'), c: cardList('8c 9c') },
    };

    g = L.draw(g, 'a', g.at, 2000, seeded(1));
    expect(g.drew).toBe(true);
    expect(g.drawnCard).toBe(cardOf(9, 'hearts'));

    const va = view(g, 2000, 'a');
    const vb = view(g, 2000, 'b');
    const spec = view(g, 2000, undefined, { spectator: true });

    expect(va.drew).toBe(true);
    expect(va.drawnCard).toBe(cardOf(9, 'hearts'));
    expect(vb.drew).toBe(true);
    expect(vb.drawnCard).toBeUndefined();
    expect(spec.drawnCard).toBeUndefined();
  });

  it('sorts the player hand with Wild 8s grouped at the right end and caps pile depth at 3', () => {
    let g = L.start(
      { ...L.newGame('v3', 'SORT', L.DEFAULT_SETTINGS), players: seats },
      1000,
      seeded(21),
    );
    g = {
      ...g,
      discard: cardList('3h 4h 5h 6h 7h'),
      activeSuit: 'hearts',
      hands: { ...g.hands, a: cardList('8h 9c 2s 8s 4h') },
    };

    const va = view(g, 1000, 'a');
    expect(va.pile).toHaveLength(3);
    expect(va.pile).toEqual(cardList('5h 6h 7h'));
    expect(va.hand!.slice(-2).map(rankOf)).toEqual([8, 8]);
  });
});
