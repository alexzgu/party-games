// Klondike. Pure: every move returns a new Game, or null when it is not allowed. In a pile the last
// card is the top one.
import { cardOf, isCard, isRed, rankOf, shuffledDeck, SUITS, type Card } from '../../lib/cards/deck';

export type Draw = 1 | 3;
export interface Column { down: Card[]; up: Card[] }
export interface Game {
  draw: Draw;
  stock: Card[];
  waste: Card[];
  /** The top rank home, per suit in SUITS' order; 0 none. */
  home: number[];
  columns: Column[];
  moves: number;
}
/** A column's number, or home. */
export type Place = number | 'home';
export type Rand = () => number;

export const suitIndex = (c: Card): number => Math.floor(c / 13);
const top = <T>(list: readonly T[]): T | undefined => list[list.length - 1];

export function newGame(draw: Draw, rand?: Rand): Game {
  const deck = shuffledDeck(rand);
  const columns = Array.from({ length: 7 }, (_, i) => ({ down: deck.splice(0, i), up: deck.splice(0, 1) }));
  return { draw, stock: deck, waste: [], home: SUITS.map(() => 0), columns, moves: 0 };
}

/** Turns the next one or three cards, or the waste back over when the stock is empty. */
export function turnStock(g: Game): Game | null {
  if (!g.stock.length && !g.waste.length) return null;
  const moves = g.moves + 1;
  if (!g.stock.length) return { ...g, stock: [...g.waste].reverse(), waste: [], moves };
  const n = Math.min(g.draw, g.stock.length);
  return { ...g, stock: g.stock.slice(0, -n), waste: [...g.waste, ...g.stock.slice(-n).reverse()], moves };
}

/** Where a face-up card that can be picked up is, and what comes with it. */
function lift(g: Game, card: Card): { from: 'waste' | 'home' | number; cards: Card[] } | null {
  if (top(g.waste) === card) return { from: 'waste', cards: [card] };
  if (g.home[suitIndex(card)] === rankOf(card)) return { from: 'home', cards: [card] };
  for (const [i, c] of g.columns.entries()) {
    const at = c.up.indexOf(card);
    if (at >= 0) return { from: i, cards: c.up.slice(at) };
  }
  return null;
}
export const lifted = (g: Game, card: Card): Card[] => lift(g, card)?.cards ?? [];

const fits = (card: Card, c: Column): boolean => {
  const on = top(c.up);
  return on === undefined ? rankOf(card) === 13 : rankOf(on) === rankOf(card) + 1 && isRed(on) !== isRed(card);
};
const goesHome = (g: Game, card: Card): boolean => g.home[suitIndex(card)] === rankOf(card) - 1;

/** Moves `card`, and any lying on it, to `to`; a face-down card left on top turns over. */
export function move(g: Game, card: Card, to: Place): Game | null {
  const what = lift(g, card);
  if (!what || what.from === to) return null;
  const { from, cards } = what;
  if (to === 'home' ? cards.length > 1 || !goesHome(g, card) : !fits(card, g.columns[to])) return null;
  const home = [...g.home];
  if (from === 'home') home[suitIndex(card)]--;
  if (to === 'home') home[suitIndex(card)]++;
  const columns = g.columns.map((c, i): Column => {
    if (i === to) return { ...c, up: [...c.up, ...cards] };
    if (i !== from) return c;
    const up = c.up.slice(0, -cards.length);
    return up.length || !c.down.length ? { ...c, up } : { down: c.down.slice(0, -1), up: c.down.slice(-1) };
  });
  return { ...g, home, columns, waste: from === 'waste' ? g.waste.slice(0, -1) : g.waste, moves: g.moves + 1 };
}

/** Where a tap sends a card: home, else onto a card, else an empty column, unless that gains nothing. */
export function best(g: Game, card: Card): Place | null {
  const what = lift(g, card);
  if (!what || what.from === 'home') return null;
  if (what.cards.length === 1 && goesHome(g, card)) return 'home';
  const { from } = what;
  const open = g.columns.flatMap((c, i) => (i !== from && fits(card, c) ? [i] : []));
  const on = open.find((i) => g.columns[i].up.length);
  if (on !== undefined) return on;
  const alone = typeof from === 'number' && !g.columns[from].down.length && g.columns[from].up[0] === card;
  return alone ? null : open[0] ?? null;
}

/** Every card the stock can bring to the top of the waste without another move, soonest first. */
function coming(g: Game): Card[] {
  const out: Card[] = [];
  let s: Game | null = g;
  for (let turns = 0, over = 0; s && turns < 60; turns++) {
    s = turnStock(s);
    if (!s) break;
    if (!s.waste.length && ++over > 1) break;
    const t = top(s.waste);
    if (t !== undefined) out.push(t);
  }
  return out;
}

/** A move worth making: the card to move and where to, 'stock' to turn it, or null when nothing gets anywhere. */
export function hint(g: Game): { card: Card; to: Place } | 'stock' | null {
  const w = top(g.waste);
  const tops = [...g.columns.flatMap((c) => c.up.slice(-1)), ...(w === undefined ? [] : [w])];
  for (const card of tops) if (goesHome(g, card)) return { card, to: 'home' };
  // A whole face-up run moves when that turns a card over or frees the column.
  for (const c of g.columns) {
    if (!c.up.length || (!c.down.length && rankOf(c.up[0]) === 13)) continue;
    const to = best(g, c.up[0]);
    if (to !== null && to !== 'home') return { card: c.up[0], to };
  }
  if (w !== undefined) { const to = best(g, w); if (to !== null) return { card: w, to }; }
  // Part of a run moves when the card under it can then go home.
  for (const c of g.columns) for (let i = 1; i < c.up.length; i++) {
    if (!goesHome(g, c.up[i - 1])) continue;
    const to = g.columns.findIndex((x) => x !== c && fits(c.up[i], x));
    if (to >= 0) return { card: c.up[i], to };
  }
  return coming(g).some((card) => goesHome(g, card) || g.columns.some((c) => fits(card, c))) ? 'stock' : null;
}

export const won = (g: Game): boolean => g.home.every((n) => n === 13);
/** Nothing face down and the stock in reach: the rest plays itself. */
export const canFinish = (g: Game): boolean => !won(g) && g.columns.every((c) => !c.down.length) && (g.draw === 1 || g.stock.length + g.waste.length === 0);
/** One step of finishing. */
export function finishStep(g: Game): Game | null {
  for (const card of [...g.columns.flatMap((c) => c.up.slice(-1)), ...g.waste.slice(-1)]) if (goesHome(g, card)) return move(g, card, 'home');
  return turnStock(g);
}

/** A saved game, if it really is one: all 52 cards, once each. */
export function valid(x: unknown): Game | null {
  const g = x as Game | null;
  const cards = (l: unknown): l is Card[] => Array.isArray(l) && l.every(isCard);
  if (!g || typeof g !== 'object' || (g.draw !== 1 && g.draw !== 3) || !Number.isInteger(g.moves) || g.moves < 0) return null;
  if (!cards(g.stock) || !cards(g.waste) || !Array.isArray(g.home) || g.home.length !== 4 || !g.home.every((n) => Number.isInteger(n) && n >= 0 && n <= 13)) return null;
  if (!Array.isArray(g.columns) || g.columns.length !== 7 || !g.columns.every((c) => c && cards(c.down) && cards(c.up) && (c.up.length > 0 || !c.down.length))) return null;
  const all = [...g.stock, ...g.waste, ...g.columns.flatMap((c) => [...c.down, ...c.up]), ...g.home.flatMap((n, s) => Array.from({ length: n }, (_, r) => cardOf(r + 1, SUITS[s])))];
  return all.length === 52 && new Set(all).size === 52 ? g : null;
}
