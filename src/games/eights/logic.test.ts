import { describe, expect, it } from 'vitest';
import { cardOf, DECK_SIZE, rankOf, suitOf } from '../../lib/cards/deck';
import { cardList } from '../../lib/cards/notation';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { readToHost } from './protocol';
import { cues } from './cues';
import { view } from './view';

const mkPlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ pid: String.fromCharCode(97 + i), name: `Player ${i + 1}` }));

function started(n: number, settings: Partial<L.Settings> = {}, seed = 1): L.Game {
  const g: L.Game = {
    ...L.newGame('g1', 'LAST', { ...L.DEFAULT_SETTINGS, ...settings }),
    players: mkPlayers(n),
  };
  return L.start(g, 1000, seeded(seed));
}

describe('Last Card: deck, deal & scoring helpers', () => {
  it('deals 1 deck (7 cards each) for 2–5 players and 2 decks (5 cards each) for 6–8 players', () => {
    for (const n of [2, 3, 4, 5]) {
      const g = started(n, {}, n + 10);
      expect(L.decksFor(n)).toBe(1);
      expect(L.handSizeFor(n)).toBe(7);
      const totalCards = g.seats.reduce((sum, p) => sum + g.hands[p].length, 0) + g.stock.length + g.discard.length;
      expect(totalCards).toBe(DECK_SIZE);
      for (const p of g.seats) expect(g.hands[p]).toHaveLength(7);
      expect(g.discard).toHaveLength(1);
      expect(g.activeSuit).toBe(suitOf(g.discard[0]));
      expect(g.pendingDraw).toBe(0);
    }

    for (const n of [6, 7, 8]) {
      const g = started(n, {}, n + 20);
      expect(L.decksFor(n)).toBe(2);
      expect(L.handSizeFor(n)).toBe(5);
      const totalCards = g.seats.reduce((sum, p) => sum + g.hands[p].length, 0) + g.stock.length + g.discard.length;
      expect(totalCards).toBe(DECK_SIZE * 2);
      for (const p of g.seats) expect(g.hands[p]).toHaveLength(5);
      expect(g.discard).toHaveLength(1);
      expect(g.pendingDraw).toBe(0);
    }
  });

  it('scores 8 = 50, A/J/Q/K = 10, and 2–10 = face value', () => {
    expect(L.cardPoints(cardOf(8, 'spades'))).toBe(50);
    expect(L.cardPoints(cardOf(1, 'hearts'))).toBe(10);
    expect(L.cardPoints(cardOf(11, 'diamonds'))).toBe(10);
    expect(L.cardPoints(cardOf(12, 'clubs'))).toBe(10);
    expect(L.cardPoints(cardOf(13, 'spades'))).toBe(10);
    expect(L.cardPoints(cardOf(2, 'hearts'))).toBe(2);
    expect(L.cardPoints(cardOf(7, 'clubs'))).toBe(7);
    expect(L.cardPoints(cardOf(10, 'diamonds'))).toBe(10);
    expect(L.handPoints(cardList('8s Ah 5d Jc'))).toBe(50 + 10 + 5 + 10);
  });

  it('has no opening penalty even when the opening discard is an 8, 2, J, or Q', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const g = started(3, { specials: true }, seed);
      expect(g.pendingDraw).toBe(0);
      expect(g.dir).toBe(1);
      expect(g.turn).toBe('a');
      expect(g.activeSuit).toBe(suitOf(g.discard[0]));
    }
  });
});

describe('Last Card: legal plays & Wild 8 suit switching', () => {
  it('allows matching suit, matching rank, or Wild 8 with chosen suit, and rejects mismatches', () => {
    let g = started(3, { specials: true });
    const top = cardOf(7, 'hearts');
    g = {
      ...g,
      turn: 'a',
      discard: [top],
      activeSuit: 'hearts',
      hands: {
        a: cardList('Kh 7s 8c 3d 9c'),
        b: cardList('4h 6h 2d'),
        c: cardList('5s 9s'),
      },
    };

    // Non-matching card rejected
    expect(L.play(g, 'a', g.at, cardOf(3, 'diamonds'), undefined, 2000)).toBe(g);
    // Wrong turn rejected
    expect(L.play(g, 'b', g.at, cardOf(4, 'hearts'), undefined, 2000)).toBe(g);
    // Stale `at` rejected
    expect(L.play(g, 'a', g.at - 1, cardOf(13, 'hearts'), undefined, 2000)).toBe(g);
    // Wild 8 without suit rejected
    expect(L.play(g, 'a', g.at, cardOf(8, 'clubs'), undefined, 2000)).toBe(g);

    // Match suit
    const bySuit = L.play(g, 'a', g.at, cardOf(13, 'hearts'), undefined, 2000);
    expect(bySuit.turn).toBe('b');
    expect(bySuit.activeSuit).toBe('hearts');
    expect(L.topDiscard(bySuit)).toBe(cardOf(13, 'hearts'));

    // Match rank
    const byRank = L.play(g, 'a', g.at, cardOf(7, 'spades'), undefined, 2000);
    expect(byRank.turn).toBe('b');
    expect(byRank.activeSuit).toBe('spades');

    // Wild 8 switches suit to diamonds
    const byWild = L.play(g, 'a', g.at, cardOf(8, 'clubs'), 'diamonds', 2000);
    expect(byWild.turn).toBe('b');
    expect(L.topDiscard(byWild)).toBe(cardOf(8, 'clubs'));
    expect(byWild.activeSuit).toBe('diamonds');
    // Next player must match diamonds (not clubs) or play an 8
    expect(L.play(byWild, 'b', byWild.at, cardOf(4, 'hearts'), undefined, 3000)).toBe(byWild);
    const follow = L.play(byWild, 'b', byWild.at, cardOf(2, 'diamonds'), undefined, 3000);
    expect(follow.turn).toBe('c');
  });

  it('removes only one copy when playing a duplicate card in a 2-deck game', () => {
    let g = started(6, { specials: true });
    const dup = cardOf(5, 'hearts');
    g = {
      ...g,
      turn: 'a',
      discard: [cardOf(9, 'hearts')],
      activeSuit: 'hearts',
      hands: { ...g.hands, a: [dup, dup, cardOf(3, 'clubs')] },
    };
    const next = L.play(g, 'a', g.at, dup, undefined, 2000);
    expect(next.hands.a).toEqual([dup, cardOf(3, 'clubs')]);
  });
});

describe('Last Card: action cards (+2 stacking, Skip J, Reverse Q)', () => {
  it('stacks 2s (+2 -> +4), blocks non-2s during stack, and makes player draw the full penalty', () => {
    let g = started(3, { specials: true });
    g = {
      ...g,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      stock: cardList('3s 4s 6s 7s 9s 10s'),
      hands: {
        a: cardList('2h 9c'),
        b: cardList('2d 8s 4h'),
        c: cardList('Kh 8c 3c'),
      },
    };

    // Player a plays 2h -> +2 pending on b
    g = L.play(g, 'a', g.at, cardOf(2, 'hearts'), undefined, 2000);
    expect(g.pendingDraw).toBe(2);
    expect(g.turn).toBe('b');

    // Player b cannot play 4h or 8s under +2 stack
    expect(L.play(g, 'b', g.at, cardOf(4, 'hearts'), undefined, 3000)).toBe(g);
    expect(L.play(g, 'b', g.at, cardOf(8, 'spades'), 'clubs', 3000)).toBe(g);

    // Player b stacks 2d -> +4 pending on c
    g = L.play(g, 'b', g.at, cardOf(2, 'diamonds'), undefined, 3000);
    expect(g.pendingDraw).toBe(4);
    expect(g.activeSuit).toBe('diamonds');
    expect(g.turn).toBe('c');

    // Player c has no 2 -> draws 4 penalty cards and turn advances to a
    const beforeLen = g.hands.c.length;
    g = L.draw(g, 'c', g.at, 4000, seeded(5));
    expect(g.hands.c).toHaveLength(beforeLen + 4);
    expect(g.pendingDraw).toBe(0);
    expect(g.turn).toBe('a');
    expect(g.drew).toBe(false);
  });

  it('skips the next player on Jack (J) in 3P and returns turn to self in 2P', () => {
    let g3 = started(3, { specials: true });
    g3 = {
      ...g3,
      turn: 'a',
      discard: [cardOf(4, 'spades')],
      activeSuit: 'spades',
      hands: { a: cardList('Js 9c'), b: cardList('3s 4c'), c: cardList('5s 6c') },
    };
    g3 = L.play(g3, 'a', g3.at, cardOf(11, 'spades'), undefined, 2000);
    expect(g3.turn).toBe('c'); // b was skipped!

    let g2 = started(2, { specials: true });
    g2 = {
      ...g2,
      turn: 'a',
      discard: [cardOf(4, 'spades')],
      activeSuit: 'spades',
      hands: { a: cardList('Js 9c'), b: cardList('3s 4c') },
    };
    g2 = L.play(g2, 'a', g2.at, cardOf(11, 'spades'), undefined, 2000);
    expect(g2.turn).toBe('a'); // b skipped -> back to a!
  });

  it('reverses direction on Queen (Q) in 3+P, and acts as Skip in 2P', () => {
    let g3 = started(3, { specials: true });
    g3 = {
      ...g3,
      turn: 'a',
      dir: 1,
      discard: [cardOf(4, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('Qh 9c'), b: cardList('3h 4c'), c: cardList('5h 6c') },
    };
    g3 = L.play(g3, 'a', g3.at, cardOf(12, 'hearts'), undefined, 2000);
    expect(g3.dir).toBe(-1);
    expect(g3.turn).toBe('c'); // reversed from a goes to c!

    let g2 = started(2, { specials: true });
    g2 = {
      ...g2,
      turn: 'a',
      dir: 1,
      discard: [cardOf(4, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('Qh 9c'), b: cardList('3h 4c') },
    };
    g2 = L.play(g2, 'a', g2.at, cardOf(12, 'hearts'), undefined, 2000);
    expect(g2.dir).toBe(-1);
    expect(g2.turn).toBe('a'); // 2P Reverse acts as Skip!
  });

  it('treats 2, J, and Q as ordinary cards when specials is off', () => {
    let g = started(3, { specials: false });
    g = {
      ...g,
      turn: 'a',
      dir: 1,
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('2h 9c'), b: cardList('Jh 4c'), c: cardList('Qh 6c') },
    };
    g = L.play(g, 'a', g.at, cardOf(2, 'hearts'), undefined, 2000);
    expect(g.pendingDraw).toBe(0);
    expect(g.turn).toBe('b');

    g = L.play(g, 'b', g.at, cardOf(11, 'hearts'), undefined, 3000);
    expect(g.turn).toBe('c'); // not skipped

    g = L.play(g, 'c', g.at, cardOf(12, 'hearts'), undefined, 4000);
    expect(g.dir).toBe(1); // not reversed
    expect(g.turn).toBe('a');
  });
});

describe('Last Card: draw, pass, reshuffle & scoring', () => {
  it('advances immediately on unplayable draw, or allows play/pass on playable draw', () => {
    let g = started(2, { specials: true });
    g = {
      ...g,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      stock: cardList('9c 6h 4s'),
      hands: { a: cardList('3c 4c'), b: cardList('7d 9d') },
    };

    // Draws 9c (unplayable on 5h) -> turn advances to b immediately
    const g1 = L.draw(g, 'a', g.at, 2000, seeded(1));
    expect(g1.turn).toBe('b');
    expect(g1.drew).toBe(false);
    expect(g1.hands.a).toContain(cardOf(9, 'clubs'));

    // Next, b draws 6h (playable on 5h) -> stays on b with drew = true
    const g2 = L.draw(g1, 'b', g1.at, 3000, seeded(1));
    expect(g2.turn).toBe('b');
    expect(g2.drew).toBe(true);
    expect(g2.drawnCard).toBe(cardOf(6, 'hearts'));
    // Cannot draw a second time
    expect(L.draw(g2, 'b', g2.at, 3500, seeded(1))).toBe(g2);

    // Can play the drawn card immediately
    const played = L.play(g2, 'b', g2.at, cardOf(6, 'hearts'), undefined, 4000);
    expect(played.turn).toBe('a');
    expect(played.drew).toBe(false);

    // Or can pass instead
    const passed = L.pass(g2, 'b', g2.at, 4000);
    expect(passed.turn).toBe('a');
    expect(passed.drew).toBe(false);
  });

  it('automatically reshuffles discard beneath top card when stock runs empty', () => {
    let g = started(2, { specials: true });
    const top = cardOf(5, 'hearts');
    g = {
      ...g,
      turn: 'a',
      stock: [],
      discard: [...cardList('3c 4d 6s'), top],
      activeSuit: 'hearts',
      hands: { a: cardList('9c 10c'), b: cardList('7d 9d') },
    };

    const next = L.draw(g, 'a', g.at, 2000, seeded(7));
    expect(next.discard).toEqual([top]);
    expect(next.stock).toHaveLength(2);
    expect(next.hands.a).toHaveLength(3);
    expect(next.log.some((e) => e.k === 'reshuffle')).toBe(true);
  });

  it('emits Last Card event at 1 card, and handles single-hand vs multi-deal scoring', () => {
    // Single hand (target: 0) -> phase 'over' immediately after 1 deal
    let gSingle = started(2, { target: 0 });
    gSingle = {
      ...gSingle,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('7h 9h'), b: cardList('8s Kd 4c') }, // b has 50 + 10 + 4 = 64 pts
    };
    gSingle = L.play(gSingle, 'a', gSingle.at, cardOf(7, 'hearts'), undefined, 2000);
    expect(gSingle.log.some((e) => e.k === 'last' && e.by === 'a')).toBe(true);

    // b draws an unplayable card to hand turn back to a
    gSingle = { ...gSingle, stock: cardList('3c') };
    gSingle = L.draw(gSingle, 'b', gSingle.at, 3000, seeded(1));
    // b now holds 8s (50) + Kd (10) + 4c (4) + 3c (3) = 67 pts
    gSingle = L.play(gSingle, 'a', gSingle.at, cardOf(9, 'hearts'), undefined, 4000);
    expect(gSingle.phase).toBe('over');
    expect(gSingle.totals.a).toBe(67);
    expect(gSingle.totals.b).toBe(0);
    expect(gSingle.result?.out).toBe('a');

    // Multi-deal (target: 100) -> 67 pts goes to 'result', then next deal, then >=100 goes to 'over'
    let gMulti = started(2, { target: 100 });
    gMulti = {
      ...gMulti,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('7h'), b: cardList('8s 4c') }, // 54 pts (< 100)
    };
    gMulti = L.play(gMulti, 'a', gMulti.at, cardOf(7, 'hearts'), undefined, 2000);
    expect(gMulti.phase).toBe('result');
    expect(gMulti.totals.a).toBe(54);
    expect(gMulti.scored).toBe(1);

    // Step to Deal 2
    gMulti = L.step(gMulti, 15_000, seeded(9));
    expect(gMulti.phase).toBe('turn');
    expect(gMulti.deal).toBe(2);

    // Win Deal 2 with >= 46 pts -> reaches 100 -> 'over'
    gMulti = {
      ...gMulti,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: { a: cardList('7h'), b: cardList('8d') }, // +50 -> 104 >= 100
    };
    gMulti = L.play(gMulti, 'a', gMulti.at, cardOf(7, 'hearts'), undefined, 16_000);
    expect(gMulti.phase).toBe('over');
    expect(gMulti.totals.a).toBe(104);
    expect(gMulti.scored).toBe(2);
  });

  it('validates protocol messages and generates sound cues cleanly', () => {
    expect(readToHost({ t: 'play', at: 1, card: 7, suit: 'hearts' })).toEqual({ t: 'play', at: 1, card: 7, suit: 'hearts' });
    expect(readToHost({ t: 'play', at: 1, card: 99 })).toBeNull();
    expect(readToHost({ t: 'play', at: 1, card: 7, suit: 'stars' })).toBeNull();
    expect(readToHost({ t: 'draw', at: 2 })).toEqual({ t: 'draw', at: 2 });
    expect(readToHost({ t: 'pass', at: 2 })).toEqual({ t: 'pass', at: 2 });
    expect(readToHost({ t: 'pass', at: 0 })).toBeNull();

    const lobby = { ...L.newGame('g', 'LAST', L.DEFAULT_SETTINGS), players: mkPlayers(3) };
    const startedGame = L.start(lobby, 1000, seeded(3));
    expect(cues(view(lobby, 1000), view(startedGame, 1000)).map((c) => c.s)).toEqual(['shuffle']);
    expect(cues(view(startedGame, 1000), view(startedGame, 1001))).toEqual([]);
    expect(rankOf(startedGame.discard[0])).toBeGreaterThanOrEqual(1);
  });

  it('wins immediately when playing a Wild 8 as the very last card without needing a suit', () => {
    let g = started(2, { target: 0 });
    g = {
      ...g,
      turn: 'a',
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      pendingDraw: 0,
      hands: { a: cardList('8s'), b: cardList('Kc 4d') },
    };
    expect(L.fault(cardOf(8, 'spades'), undefined, cardOf(5, 'hearts'), 'hearts', 0, true, true)).toBeNull();
    expect(L.fault(cardOf(8, 'spades'), undefined, cardOf(5, 'hearts'), 'hearts', 0, true, false)).toBe('pick suit');
    const done = L.play(g, 'a', g.at, cardOf(8, 'spades'), undefined, 2000);
    expect(done.phase).toBe('over');
    expect(done.result?.out).toBe('a');
    expect(done.totals.a).toBe(14);
  });
});
