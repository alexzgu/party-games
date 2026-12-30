import { describe, expect, it } from 'vitest';
import { cardOf, rankOf } from '../../lib/cards/deck';
import { cardList } from '../../lib/cards/notation';
import { seeded } from '../../lib/room/bots';
import { bestSuit, chooseEasy, chooseHard } from './bot';
import * as L from './logic';
import { view } from './view';

const mkPlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ pid: String.fromCharCode(97 + i), name: `Bot ${i + 1}` }));

function baseGame(n = 3, specials = true): L.Game {
  const g = L.start(
    { ...L.newGame('b1', 'BOTS', { ...L.DEFAULT_SETTINGS, specials }), players: mkPlayers(n) },
    1000,
    seeded(42),
  );
  return { ...g, turn: 'a', dir: 1, pendingDraw: 0, drew: false, drawnCard: null };
}

describe('Last Card bots: Easy & Hard strategy', () => {
  it('Hard bot saves 8s when another legal card exists and sheds high-point cards first', () => {
    const g: L.Game = {
      ...baseGame(3, true),
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: {
        a: cardList('3h Kh 8s 9c'),
        b: cardList('4s 5s 6s 7s'),
        c: cardList('4c 5c 6c 7c'),
      },
    };
    const m = chooseHard(view(g, 1000, 'a'));
    expect(m).toEqual({ t: 'play', at: g.at, card: cardOf(13, 'hearts') });
  });

  it('Hard bot picks its most abundant remaining suit when forced to play an 8', () => {
    const g: L.Game = {
      ...baseGame(3, true),
      discard: [cardOf(5, 'spades')],
      activeSuit: 'spades',
      hands: {
        a: cardList('8c 3d 7d Kd 4h'),
        b: cardList('4s 5s 6s 7s'),
        c: cardList('4c 5c 6c 7c'),
      },
    };
    expect(bestSuit(g.hands.a, 0)).toBe('diamonds');
    const m = chooseHard(view(g, 1000, 'a'));
    expect(m).toEqual({ t: 'play', at: g.at, card: cardOf(8, 'clubs'), suit: 'diamonds' });
  });

  it('Hard bot prioritizes +2 or Skip when the next player has <= 2 cards', () => {
    const g: L.Game = {
      ...baseGame(3, true),
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: {
        a: cardList('2h Kh 9h 8s'),
        b: cardList('4s 6s'), // next player has 2 cards!
        c: cardList('4c 5c 6c 7c'),
      },
    };
    const m = chooseHard(view(g, 1000, 'a'));
    expect(m).toEqual({ t: 'play', at: g.at, card: cardOf(2, 'hearts') });

    const gSkip: L.Game = {
      ...g,
      hands: { ...g.hands, a: cardList('Jh Kh 9h 8s'), b: cardList('4s') }, // next player has 1 card!
    };
    const mSkip = chooseHard(view(gSkip, 1000, 'a'));
    expect(mSkip).toEqual({ t: 'play', at: gSkip.at, card: cardOf(11, 'hearts') });
  });

  it('Hard bot stacks a 2 when attacked under a +2 penalty', () => {
    const g: L.Game = {
      ...baseGame(3, true),
      discard: [cardOf(2, 'hearts')],
      activeSuit: 'hearts',
      pendingDraw: 2,
      hands: {
        a: cardList('2c 2d 5d 9d Kd'),
        b: cardList('4s 6s 7s'),
        c: cardList('4c 5c 6c'),
      },
    };
    const m = chooseHard(view(g, 1000, 'a'));
    // Stacks 2d over 2c because it holds three other diamonds!
    expect(m).toEqual({ t: 'play', at: g.at, card: cardOf(2, 'diamonds') });
  });

  it('Easy bot always produces legal moves (or draws/passes when stuck)', () => {
    const rand = seeded(99);
    const g: L.Game = {
      ...baseGame(3, true),
      discard: [cardOf(5, 'hearts')],
      activeSuit: 'hearts',
      hands: {
        a: cardList('3h 5c 8s 9d'),
        b: cardList('4s 6s 7s'),
        c: cardList('4c 5c 6c'),
      },
    };
    const v = view(g, 1000, 'a');
    for (let i = 0; i < 30; i++) {
      const m = chooseEasy(v, rand);
      expect(m?.t).toBe('play');
      if (m?.t === 'play') {
        expect(L.fault(m.card, m.suit, g.discard[0], g.activeSuit, g.pendingDraw, g.settings.specials)).toBeNull();
        if (rankOf(m.card) === 8) expect(m.suit).toBeDefined();
      }
    }

    const stuck: L.Game = { ...g, hands: { ...g.hands, a: cardList('3c 4d 9s') } };
    expect(chooseEasy(view(stuck, 1000, 'a'), rand)).toEqual({ t: 'draw', at: stuck.at });
  });
});

describe('Last Card: full simulated games terminate cleanly', () => {
  const configs: { players: number; target: number; specials: boolean; mode: 'easy' | 'hard'; seed: number }[] = [
    { players: 2, target: 0, specials: true, mode: 'hard', seed: 11 },
    { players: 3, target: 100, specials: true, mode: 'hard', seed: 22 },
    { players: 4, target: 100, specials: false, mode: 'easy', seed: 33 },
    { players: 6, target: 50, specials: true, mode: 'hard', seed: 44 },
    { players: 8, target: 50, specials: true, mode: 'easy', seed: 55 },
  ];

  for (const cfg of configs) {
    it(`finishes cleanly: ${cfg.players}P, target=${cfg.target}, specials=${cfg.specials}, ${cfg.mode}`, () => {
      const rand = seeded(cfg.seed);
      let g = L.start(
        {
          ...L.newGame('sim', 'SIMS', { target: cfg.target, specials: cfg.specials, seconds: 30 }),
          players: mkPlayers(cfg.players),
        },
        1000,
        rand,
      );

      let steps = 0;
      const MAX_STEPS = 4000;
      while (g.phase !== 'over' && steps < MAX_STEPS) {
        steps++;
        const now = 1000 + steps * 500;
        if (g.phase === 'result') {
          g = L.step(g, now, rand);
          continue;
        }
        const pid = g.turn!;
        const v = view(g, now, pid);
        const move = cfg.mode === 'easy' ? chooseEasy(v, rand) : chooseHard(v);
        expect(move).not.toBeNull();
        let next = g;
        if (move!.t === 'play') next = L.play(g, pid, move!.at, move!.card, move!.suit, now);
        else if (move!.t === 'draw') next = L.draw(g, pid, move!.at, now, rand);
        else if (move!.t === 'pass') next = L.pass(g, pid, move!.at, now);
        expect(next).not.toBe(g);
        g = next;
      }

      expect(g.phase).toBe('over');
      expect(g.scored).toBeGreaterThanOrEqual(1);
      const board = L.standings(g);
      expect(board).toHaveLength(cfg.players);
      if (cfg.target > 0) {
        expect(L.total(g, board[0].pid)).toBeGreaterThanOrEqual(cfg.target);
      }
    });
  }
});
