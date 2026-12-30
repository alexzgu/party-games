// Last Card's Easy and Hard bot brains.
// - Easy: plays a random legal card and picks a random suit for Wild 8s.
// - Hard: saves 8s for when needed, sheds high-point cards first (especially J/Q/K/A),
//   prioritizes +2/Skip (and Q in 2P) when the next player has <= 2 cards, stacks 2s when attacked,
//   and chooses its most abundant remaining suit when playing an 8.
import { rankOf, suitOf, SUITS, type Card, type Suit } from '../../lib/cards/deck';
import { pickOne, quick, type Brain } from '../../lib/room/bots';
import { cardPoints } from './state';
import { legalPlays } from './moves';
import type { ToHost } from './protocol';
import type { View } from './view';

/** Picks the most abundant suit among remaining non-8 cards (tie-break by highest point total). */
export function bestSuit(hand: readonly Card[], excludeIndex = -1): Suit {
  const counts: Record<Suit, number> = { spades: 0, hearts: 0, diamonds: 0, clubs: 0 };
  const pts: Record<Suit, number> = { spades: 0, hearts: 0, diamonds: 0, clubs: 0 };
  for (let i = 0; i < hand.length; i++) {
    if (i === excludeIndex) continue;
    const c = hand[i];
    if (rankOf(c) === 8) continue;
    const s = suitOf(c);
    counts[s]++;
    pts[s] += cardPoints(c);
  }
  let best: Suit = SUITS[0];
  for (const s of SUITS.slice(1)) {
    if (counts[s] > counts[best] || (counts[s] === counts[best] && pts[s] > pts[best])) {
      best = s;
    }
  }
  return best;
}

/** Easy bot: picks a random legal card (and random suit for an 8), otherwise draws or passes. */
export function chooseEasy(v: View, rand: () => number = Math.random): ToHost | null {
  if (v.phase !== 'turn' || !v.hand?.length || v.top === undefined || !v.suit) return null;
  const legal = legalPlays(v.hand, v.top, v.suit, v.pendingDraw, v.specials);
  if (!legal.length) return v.drew ? { t: 'pass', at: v.at } : { t: 'draw', at: v.at };
  const card = pickOne(legal, rand);
  if (rankOf(card) === 8) return { t: 'play', at: v.at, card, suit: pickOne(SUITS, rand) };
  return { t: 'play', at: v.at, card };
}

/** Hard bot: tactical play that saves 8s, sheds high points, disrupts low-card rivals, and stacks 2s. */
export function chooseHard(v: View): ToHost | null {
  if (v.phase !== 'turn' || !v.hand?.length || v.top === undefined || !v.suit) return null;
  const hand = v.hand;
  const legal = legalPlays(hand, v.top, v.suit, v.pendingDraw, v.specials);
  if (!legal.length) return v.drew ? { t: 'pass', at: v.at } : { t: 'draw', at: v.at };

  // Winning play: empty hand immediately.
  if (hand.length === 1) {
    const c = legal[0];
    return rankOf(c) === 8 ? { t: 'play', at: v.at, card: c, suit: suitOf(c) } : { t: 'play', at: v.at, card: c };
  }

  // Remaining suit counts (excluding 8s) for suit continuity and 2-stack selection.
  const suitCounts: Record<Suit, number> = { spades: 0, hearts: 0, diamonds: 0, clubs: 0 };
  for (const c of hand) {
    if (rankOf(c) !== 8) suitCounts[suitOf(c)]++;
  }

  // Under a +2 stack: stack a 2, favoring the suit we hold the most of.
  if (v.pendingDraw > 0) {
    let best = legal[0];
    let bestScore = suitCounts[suitOf(best)];
    for (const c of legal.slice(1)) {
      const s = suitCounts[suitOf(c)];
      if (s > bestScore) {
        best = c;
        bestScore = s;
      }
    }
    return { t: 'play', at: v.at, card: best };
  }

  const activeSeats = v.players.filter((p) => !p.out && !p.watching);
  const myIdx = activeSeats.findIndex((p) => p.pid === v.turn);
  const nextSeat =
    myIdx >= 0 && activeSeats.length > 1
      ? activeSeats[(((myIdx + v.dir) % activeSeats.length) + activeSeats.length) % activeSeats.length]
      : null;
  const nextDanger = !!nextSeat && nextSeat.cards <= 2;

  const nonWilds = legal.filter((c) => rankOf(c) !== 8);
  if (nonWilds.length > 0) {
    const score = (c: Card): number => {
      const r = rankOf(c);
      let s = cardPoints(c) * 10;
      // Slight tie-breaker for face cards & aces over 10s, and for continuing a strong suit.
      if (r === 1 || r >= 11) s += 2;
      s += (suitCounts[suitOf(c)] - 1) * 3;
      if (v.specials && nextDanger) {
        if (r === 2) s += 220;
        else if (r === 11) s += 200;
        else if (r === 12 && activeSeats.length === 2) s += 200;
        else if (r === 12 && activeSeats.length >= 3) s += 70;
      }
      return s;
    };

    let best = nonWilds[0];
    let bestVal = score(best);
    for (const c of nonWilds.slice(1)) {
      const val = score(c);
      if (val > bestVal) {
        best = c;
        bestVal = val;
      }
    }
    return { t: 'play', at: v.at, card: best };
  }

  // Only Wild 8s are playable: play one and pick our most abundant remaining suit.
  const wild = legal[0];
  const idx = hand.indexOf(wild);
  return { t: 'play', at: v.at, card: wild, suit: bestSuit(hand, idx) };
}

export const choose = chooseHard;

export const eightsBrain = (): Brain<View> => ({
  decide({ view: v, me, left, rand, level }) {
    if (v.phase !== 'turn' || v.turn !== me || !v.hand?.length) return null;
    return {
      key: `move:${v.at}`,
      wait: quick(rand, left),
      act: () => {
        const move = level === 'easy' ? chooseEasy(v, rand) : chooseHard(v);
        return move ? [move] : [];
      },
    };
  },
});
