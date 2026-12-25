// Standard 5-to-7-card Texas Hold'em hand evaluator.
// Aces are high (14), with A-2-3-4-5 wheel straight supported as 5-high.
import { rankOf, suitOf, type Card } from '../../lib/cards/deck';

export type HandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface HandRank {
  category: HandCategory;
  /** Strictly ordered score: higher beats lower; equal means an exact split-pot tie. */
  score: number;
  /** Best 5 cards forming this hand. */
  cards: Card[];
  /** Human-readable name (e.g. "Full House", "Royal Flush", "Pair of Kings"). */
  label: string;
}

/** Poker rank value: 2..13 as-is, Ace (1) = 14. */
export const pokerVal = (c: Card): number => {
  const r = rankOf(c);
  return r === 1 ? 14 : r;
};

const VAL_NAME: Record<number, string> = {
  2: '2s', 3: '3s', 4: '4s', 5: '5s', 6: '6s', 7: '7s', 8: '8s',
  9: '9s', 10: '10s', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces',
};
const VAL_HIGH: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8',
  9: '9', 10: '10', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};

/** Encodes category (0..8) and up to 5 tie-breaker values (2..14) into a single integer. */
function packScore(cat: HandCategory, tie: readonly number[]): number {
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * 16 + (tie[i] ?? 0);
  return s;
}

/** Evaluates exactly 5 cards. */
export function evaluate5(five: readonly Card[]): HandRank {
  const vals = five.map(pokerVal).sort((a, b) => b - a);
  const suits = five.map(suitOf);
  const flush = suits.every((s) => s === suits[0]);

  // Straight check (unique 5 values: either consecutive or A-5-4-3-2 wheel)
  const uniq = [...new Set(vals)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq[0] === 14 && uniq[1] === 5 && uniq[4] === 2) straightHigh = 5;
  }

  // Group counts: sorted by count desc, then value desc
  const counts = new Map<number, number>();
  for (const v of vals) counts.set(v, (counts.get(v) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  const cards = [...five].sort((a, b) => pokerVal(b) - pokerVal(a));

  if (flush && straightHigh) {
    const label = straightHigh === 14 ? 'Royal Flush' : `Straight Flush, ${VAL_HIGH[straightHigh]}-high`;
    return { category: 8, score: packScore(8, [straightHigh]), cards, label };
  }
  if (groups[0][1] === 4) {
    const quad = groups[0][0], kick = groups[1][0];
    return { category: 7, score: packScore(7, [quad, kick]), cards, label: `Four of a Kind, ${VAL_NAME[quad]}` };
  }
  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const trip = groups[0][0], pair = groups[1][0];
    return { category: 6, score: packScore(6, [trip, pair]), cards, label: `Full House, ${VAL_NAME[trip]} over ${VAL_NAME[pair]}` };
  }
  if (flush) {
    return { category: 5, score: packScore(5, vals), cards, label: `Flush, ${VAL_HIGH[vals[0]]}-high` };
  }
  if (straightHigh) {
    return { category: 4, score: packScore(4, [straightHigh]), cards, label: `Straight, ${VAL_HIGH[straightHigh]}-high` };
  }
  if (groups[0][1] === 3) {
    const trip = groups[0][0];
    const kicks = groups.slice(1).map((g) => g[0]);
    return { category: 3, score: packScore(3, [trip, ...kicks]), cards, label: `Three of a Kind, ${VAL_NAME[trip]}` };
  }
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const hi = groups[0][0], lo = groups[1][0], kick = groups[2][0];
    return { category: 2, score: packScore(2, [hi, lo, kick]), cards, label: `Two Pair, ${VAL_NAME[hi]} & ${VAL_NAME[lo]}` };
  }
  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kicks = groups.slice(1).map((g) => g[0]);
    return { category: 1, score: packScore(1, [pair, ...kicks]), cards, label: `Pair of ${VAL_NAME[pair]}` };
  }
  return { category: 0, score: packScore(0, vals), cards, label: `${VAL_HIGH[vals[0]]}-high` };
}

/** Best 5-card Texas Hold'em hand from 5 to 7 cards. */
export function evaluateBest(cards: readonly Card[]): HandRank {
  if (cards.length < 5) {
    const sorted = [...cards].sort((a, b) => pokerVal(b) - pokerVal(a));
    return { category: 0, score: packScore(0, sorted.map(pokerVal)), cards: sorted, label: sorted.length ? `${VAL_HIGH[pokerVal(sorted[0])]}-high` : 'Empty' };
  }
  if (cards.length === 5) return evaluate5(cards);
  let best: HandRank | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const r = evaluate5([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || r.score > best.score) best = r;
          }
        }
      }
    }
  }
  return best!;
}

/** The highest card of the best run of five in a set of values (bit `v` for value `v`, ace also low), or 0. */
function runHigh(bits: number): number {
  const b = bits & (1 << 14) ? bits | 2 : bits;
  for (let hi = 14; hi >= 5; hi--) if (((b >> (hi - 4)) & 31) === 31) return hi;
  return 0;
}

/** `evaluateBest(cards).score` for 5 to 7 cards, without the name or the five cards: quick enough to run thousands of times a turn. */
export function bestScore(cards: readonly Card[]): number {
  const n = new Array<number>(15).fill(0);
  const suitN = [0, 0, 0, 0], suitBits = [0, 0, 0, 0];
  let bits = 0;
  for (const c of cards) {
    const v = pokerVal(c), s = Math.floor(c / 13);
    n[v]++;
    suitN[s]++;
    suitBits[s] |= 1 << v;
    bits |= 1 << v;
  }
  const fl = suitN.findIndex((k) => k >= 5);
  if (fl >= 0) {
    const run = runHigh(suitBits[fl]);
    if (run) return packScore(8, [run]);
  }
  let four = 0, trip = 0, pair = 0, pair2 = 0;
  for (let v = 14; v >= 2; v--) {
    if (n[v] === 4) four ||= v;
    else if (n[v] === 3 && !trip) trip = v;
    else if (n[v] >= 2) { if (!pair) pair = v; else pair2 ||= v; }
  }
  /** The `k` highest values in `from`, leaving out `a` and `b`. */
  const top = (from: number, k: number, a = 0, b = 0): number[] => {
    const out: number[] = [];
    for (let v = 14; v >= 2 && out.length < k; v--) if (from & (1 << v) && v !== a && v !== b) out.push(v);
    return out;
  };
  if (four) return packScore(7, [four, ...top(bits, 1, four)]);
  if (trip && pair) return packScore(6, [trip, pair]);
  if (fl >= 0) return packScore(5, top(suitBits[fl], 5));
  const run = runHigh(bits);
  if (run) return packScore(4, [run]);
  if (trip) return packScore(3, [trip, ...top(bits, 2, trip)]);
  if (pair2) return packScore(2, [pair, pair2, ...top(bits, 1, pair, pair2)]);
  if (pair) return packScore(1, [pair, ...top(bits, 3, pair)]);
  return packScore(0, top(bits, 5));
}
