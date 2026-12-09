import { DECK_SIZE, isCard, newDeck } from '../../lib/cards/deck';
import { cardList } from '../../lib/cards/notation';
import * as L from './logic';

export function conservation(g: L.Game) {
  const cards = [...g.stock, ...g.discard, ...Object.values(g.hands).flat()];
  if (cards.length !== DECK_SIZE || new Set(cards).size !== DECK_SIZE || !cards.every(isCard)) {
    throw new Error('Deck conservation failed');
  }
  if (Object.keys(g.hands).length !== g.seats.length || g.seats.some((pid) => g.hands[pid]?.length !== 4)) {
    throw new Error('Expected one four-card hand per seat');
  }
}

export function table(n = 4, settings = L.DEFAULT_SETTINGS) {
  const players = 'abcdefgh'.slice(0, n).split('').map((pid) => ({ pid, name: pid.toUpperCase() }));
  return L.start({ ...L.newGame('test', 'ROOM', settings), players }, 0, () => 0.123);
}

export function withFour(g = table(), pid = 'a'): L.Game {
  const four = cardList('7s 7h 7d 7c');
  const rest = newDeck().filter((card) => !four.includes(card));
  const hands = Object.fromEntries(g.seats.map((p) => [p, p === pid ? four : rest.splice(0, 4)]));
  return { ...g, hands, stock: rest, discard: [] };
}

