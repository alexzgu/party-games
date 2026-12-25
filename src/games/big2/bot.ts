// Big 2's bot brain (*house*). It splits its hand into the plays that get rid of it soonest, leads
// the weakest of them, keeps its high cards and combinations for when they win a trick, and stops a
// player about to go out. It reads only its own phone's view, and remembers the cards it has seen
// played, as a player at the table could.
import { newDeck, rankOf, type Card } from '../../lib/cards/deck';
import { quick, type Brain } from '../../lib/room/bots';
import { classify, type Combo, type Kind } from './combos';
import { lowestSingle, plays, type Need } from './moves';
import { power, rankPower } from './order';
import type { ToHost } from './protocol';
import type { View } from './view';

/** What the play on turn must meet, as a phone sees it. */
export const needIn = (v: View): Need => ({ table: v.table ? classify(v.table.cards) : null, first: v.first ?? null });

/** What holding on to a play that wins its trick is worth, next to one more play to make (1). */
const KEEP = 0.7;
/** What winning the trick now is worth. */
const LEAD = 0.3;
/** What each card gone is worth: they are penalty points if someone else goes out. */
const SHED = 0.5;
/** How much more each card gone is worth as a rival runs out of cards, from `NEAR` cards down. */
const HURRY = 3, NEAR = 8;
/** What passing with a play in hand costs: worth it only to save something much better. */
const PASS = 2.2;
/** What letting a player go out costs. */
const DANGER = 3;

/** How likely one player with enough cards is to beat a five-card hand of each kind (rough). */
const FIVE_BEATEN: Partial<Record<Kind, number>> = { straight: 0.45, flush: 0.3, full: 0.15, four: 0.02, sflush: 0.01 };

type Rival = { cards: number };

/** How likely it is that none of `rivals` can beat `c`, with the cards in `unseen` spread among them and any set aside. */
function holds(c: Combo, rivals: readonly Rival[], unseen: readonly Card[]): number {
  const size = c.cards.length;
  const able = rivals.filter((r) => r.cards >= size);
  if (!able.length || !unseen.length) return 1;
  if (size === 5) return able.reduce((p, r) => p * (1 - (FIVE_BEATEN[c.kind] ?? 0) * Math.min(1, r.cards / 10)), 1);
  if (size === 1) {
    const higher = unseen.filter((u) => power(u) > c.key[0]).length;
    const held = Math.min(1, able.reduce((n, r) => n + r.cards, 0) / unseen.length);
    return (1 - held) ** higher;
  }
  // Pairs and threes: the ranks that still have enough unseen cards, each held together by one player.
  const left = new Array<number>(13).fill(0);
  for (const u of unseen) left[rankPower(rankOf(u))]++;
  const mine = rankPower(rankOf(c.cards[0]));
  let expected = 0;
  for (let r = mine; r < 13; r++) {
    if (left[r] < size) continue;
    if (r === mine && (size === 3 || c.key[0] % 4 === 3)) continue;
    const ways = size === 2 ? (left[r] * (left[r] - 1)) / 2 : left[r] === 4 ? 4 : 1;
    for (const p of able) expected += ways * Math.min(1, p.cards / unseen.length) ** size;
  }
  return Math.exp(-expected);
}

/** The bot's move on this view; `seen`, the cards played so far in this deal that it remembers. */
export function choose(v: View, seen: Iterable<Card> = []): ToHost | null {
  if (!v.hand?.length) return null;
  const hand = v.hand;
  const need = needIn(v);
  const options = plays(hand, need);
  if (!options.length) return need.table ? { t: 'pass', at: v.at } : null;
  const out = options.find((o) => o.cards.length === hand.length);
  if (out) return { t: 'play', at: v.at, cards: out.cards };

  const known = new Set<Card>([...hand, ...seen, ...(v.table?.cards ?? [])]);
  const unseen = newDeck().filter((c) => !known.has(c));
  const rivals = v.players.filter((p) => p.pid !== v.turn && !p.out && !p.watching && p.cards > 0);
  /** Those who can still answer in this trick. */
  const answering = need.table ? rivals.filter((p) => !p.passed) : rivals;

  // Every set of cards is a set of bits, one for each place in the hand.
  const bit = new Map(hand.map((c, i) => [c, 1 << i]));
  const maskOf = (cards: readonly Card[]) => cards.reduce((m, c) => m | bit.get(c)!, 0);
  const costs = new Map<Combo, number>();
  /** What a play still to be made costs: one turn, less if it is likely to win its trick. */
  const cost = (c: Combo): number => {
    let x = costs.get(c);
    if (x === undefined) costs.set(c, x = 1 - KEEP * holds(c, rivals, unseen));
    return x;
  };
  const every = need.table || need.first !== null ? plays(hand, { table: null, first: null }) : options;
  const fives = every.filter((c) => c.cards.length === 5).map((c) => ({ mask: maskOf(c.cards), cost: cost(c) }));
  /** The plays of one to three cards, by the rank they use. */
  const small = new Map<number, { mask: number; cost: number }[]>();
  for (const c of every) {
    if (c.cards.length > 3) continue;
    const r = rankOf(c.cards[0]);
    if (!small.has(r)) small.set(r, []);
    small.get(r)!.push({ mask: maskOf(c.cards), cost: cost(c) });
  }
  const ranks = [...small].map(([, list]) => ({ all: list.reduce((m, x) => m | x.mask, 0), list }));

  const rankMemo = new Map<number, number>();
  /** The cheapest way to play the cards of one rank in `mask`. */
  const rankCost = (mask: number, list: { mask: number; cost: number }[]): number => {
    if (!mask) return 0;
    let best = rankMemo.get(mask);
    if (best !== undefined) return best;
    best = Infinity;
    const low = mask & -mask;
    for (const x of list) if (x.mask & low && (x.mask & mask) === x.mask) best = Math.min(best, x.cost + rankCost(mask & ~x.mask, list));
    rankMemo.set(mask, best);
    return best;
  };
  const memo = new Map<number, number>();
  /** The cheapest way to play every card in `mask`. */
  const planCost = (mask: number, from = 0): number => {
    const key = mask * 4096 + from;
    let best = memo.get(key);
    if (best !== undefined) return best;
    best = ranks.reduce((sum, r) => sum + rankCost(mask & r.all, r.list), 0);
    for (let i = from; i < fives.length; i++) {
      const f = fives[i];
      if ((f.mask & mask) === f.mask) best = Math.min(best, f.cost + planCost(mask & ~f.mask, i + 1));
    }
    memo.set(key, best);
    return best;
  };

  const fewest = Math.min(NEAR, ...rivals.map((p) => p.cards));
  const shed = SHED * (1 + (HURRY * (NEAR - fewest)) / NEAR);
  const all = (1 << hand.length) - 1;
  /** The risk in leaving `c` on the table: someone goes out by beating it with their last cards. */
  const danger = (c: Combo) => {
    const last = answering.filter((r) => r.cards === c.cards.length);
    return last.length ? DANGER * (1 - holds(c, last, unseen)) : 0;
  };
  const worth = (c: Combo) =>
    planCost(all & ~maskOf(c.cards)) - LEAD * holds(c, answering, unseen) - shed * c.cards.length + danger(c);

  let best = options[0], score = worth(best);
  for (const o of options.slice(1)) {
    const s = worth(o);
    if (s < score - 1e-9) [best, score] = [o, s];
  }
  if (need.table && planCost(all) + PASS + danger(need.table) < score) return { t: 'pass', at: v.at };
  return { t: 'play', at: v.at, cards: best.cards };
}

/** An easy bot's move: the lowest cards that will do, one at a time when it leads, and now and then a pass it need not make. */
export function chooseEasy(v: View, rand: () => number): ToHost | null {
  if (!v.hand?.length) return null;
  const need = needIn(v);
  if (!need.table) { const card = lowestSingle(v.hand, need); return card === null ? null : { t: 'play', at: v.at, cards: [card] }; }
  const first = plays(v.hand, need)[0];
  return first && (first.cards.length === v.hand.length || rand() > 0.15) ? { t: 'play', at: v.at, cards: first.cards } : { t: 'pass', at: v.at };
}

/** Adds the cards played since the last look to the bot's memory, which starts afresh with each deal. */
function remember(v: View, mem: Record<string, unknown>): Set<Card> {
  const key = `${v.id}:${v.deal}`;
  if (mem.deal !== key) Object.assign(mem, { deal: key, seen: new Set<Card>() });
  const seen = mem.seen as Set<Card>;
  // The log can still hold the last deal's plays: only those after this deal's start count.
  const start = v.log.findLastIndex((e) => e.k === 'deal');
  for (const e of v.log.slice(start + 1)) if (e.k === 'play') for (const c of e.cards) seen.add(c);
  return seen;
}

export const big2Brain = (): Brain<View> => ({
  decide({ view: v, me, left, rand, mem, level }) {
    if (v.phase !== 'turn') return null;
    const seen = remember(v, mem);
    if (v.turn !== me || !v.hand?.length) return null;
    // Chosen only when it is time to act: the plan is asked for every second.
    return {
      key: `move:${v.at}`, wait: quick(rand, left),
      act: () => { const move = level === 'easy' ? chooseEasy(v, rand) : choose(v, seen); return move ? [move] : []; },
    };
  },
});
