// Fixed views for inspecting Last Card screens (?demo=lobby|turn|wild|stack|result|over).
import { cardList } from '../../lib/cards/notation';
import { DEFAULT_SETTINGS, sortHandEights, type Game } from './logic';
import { view, type View } from './view';

const PLAYERS = [
  { pid: 'a', name: 'Maya' },
  { pid: 'b', name: 'Sam' },
  { pid: 'c', name: 'Jules' },
  { pid: 'd', name: 'Devon' },
];

export function demo(name: string, phone: boolean): View {
  const base: Game = {
    id: 'demo',
    code: 'LAST',
    settings: DEFAULT_SETTINGS,
    phase: 'turn',
    at: 4,
    deadline: 30_000,
    paused: null,
    frozen: null,
    quiet: null,
    players: PLAYERS,
    kicked: [],
    left: [],
    roster: ['a', 'b', 'c', 'd'],
    seats: ['a', 'b', 'c', 'd'],
    hands: {
      a: sortHandEights(cardList('3h 7h Kh 2d Jc 8s')),
      b: cardList('9s'),
      c: cardList('4c 5c 10d Qc'),
      d: cardList('6s 9d Ad Ks 2h'),
    },
    gone: {},
    totals: { a: 42, b: 68, c: 25, d: 19 },
    deal: 2,
    scored: 1,
    stock: cardList('As 4s 5s 6h 7d 9c 10s Jd Qd Kd'),
    discard: cardList('4h 9h 8c'),
    activeSuit: 'hearts',
    dir: 1,
    turn: 'a',
    pendingDraw: 0,
    drew: false,
    drawnCard: null,
    lastPlay: { by: 'd', card: cardList('8c')[0], suit: 'hearts' },
    stalePasses: 0,
    result: null,
    log: [
      { n: 1, k: 'deal', deal: 2, top: cardList('4h')[0] },
      { n: 2, k: 'play', by: 'b', card: cardList('9h')[0] },
      { n: 3, k: 'last', by: 'b' },
      { n: 4, k: 'play', by: 'd', card: cardList('8c')[0], suit: 'hearts' },
    ],
    count: 4,
  };

  const me = phone ? 'a' : undefined;
  if (name === 'lobby') return view({ ...base, phase: 'lobby', deal: 0, scored: 0, roster: [], seats: [], hands: {}, totals: {}, discard: [], stock: [], log: [] }, 0, me);
  if (name === 'stack') {
    const g: Game = {
      ...base,
      discard: cardList('4h 2h'),
      activeSuit: 'hearts',
      pendingDraw: 2,
      hands: { ...base.hands, a: sortHandEights(cardList('2d 7h Kh Jc 8s')) },
      log: [...base.log, { n: 5, k: 'play', by: 'd', card: cardList('2h')[0], stack: 2 }],
    };
    return view(g, 10_000, me);
  }
  if (name === 'result') {
    const g: Game = {
      ...base,
      phase: 'result',
      deadline: 10_000,
      turn: null,
      scored: 2,
      totals: { a: 94, b: 68, c: 25, d: 19 },
      result: {
        out: 'a',
        rows: [
          { pid: 'a', cards: 0, leftPoints: 0, points: 52 },
          { pid: 'b', cards: 1, leftPoints: 9, points: 0 },
          { pid: 'c', cards: 2, leftPoints: 18, points: 0 },
          { pid: 'd', cards: 3, leftPoints: 25, points: 0 },
        ],
      },
    };
    return view(g, 2000, me);
  }
  if (name === 'over') {
    const g: Game = {
      ...base,
      phase: 'over',
      deadline: null,
      turn: null,
      scored: 3,
      totals: { a: 118, b: 68, c: 41, d: 19 },
      result: {
        out: 'a',
        rows: [
          { pid: 'a', cards: 0, leftPoints: 0, points: 24 },
          { pid: 'b', cards: 2, leftPoints: 14, points: 0 },
          { pid: 'c', cards: 1, leftPoints: 10, points: 0 },
          { pid: 'd', cards: 0, leftPoints: 0, points: 0 },
        ],
      },
    };
    return view(g, 0, me);
  }
  return view(base, 8000, me);
}
