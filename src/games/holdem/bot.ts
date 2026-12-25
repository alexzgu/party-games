// Texas Hold'em's bot brain (*house*). It plays out the rest of the hand many times with cards it
// cannot see dealt at random, which gives its share of the pot; then it calls when that share is
// worth more than the price, bets and raises when it is well ahead, and now and then bluffs. It
// reads only its own phone's view, so it knows no more than a player in its seat.
import { newDeck, type Card } from '../../lib/cards/deck';
import { quick, seeded, type Brain } from '../../lib/room/bots';
import { bestScore, pokerVal } from './eval';
import type { BetMsg } from './protocol';
import type { Seat, View } from './view';

/** Hands played out per decision. */
const DEALS = 400;

/** How good two cards are before the flop, for telling a likely raising hand from a poor one. */
function startScore(a: Card, b: Card): number {
  const hi = Math.max(pokerVal(a), pokerVal(b)), lo = Math.min(pokerVal(a), pokerVal(b));
  if (hi === lo) return 20 + hi * 2;
  return hi + lo * 0.7 + (Math.floor(a / 13) === Math.floor(b / 13) ? 2 : 0) + (hi - lo <= 2 ? 1 : 0);
}

const isLive = (p: Seat) => !p.folded && !p.out && !p.watching;

/**
 * The bot's average share of the pot at showdown, 0 to 1, against `rivals`: true for one who has
 * bet, who is dealt the better of two random hands because players seldom bet with nothing.
 */
export function potShare(hole: readonly Card[], board: readonly Card[], rivals: readonly boolean[], rand: () => number, deals = DEALS): number {
  const known = new Set([...hole, ...board]);
  const deck = newDeck().filter((c) => !known.has(c));
  let sum = 0;
  for (let i = 0; i < deals; i++) {
    let used = 0;
    const draw = (): Card => {
      const j = used + Math.floor(rand() * (deck.length - used));
      [deck[used], deck[j]] = [deck[j], deck[used]];
      return deck[used++];
    };
    const strength = (h: readonly Card[]) => (board.length ? bestScore([...h, ...board]) : startScore(h[0], h[1]));
    const hands = rivals.map((bettor) => {
      const a = [draw(), draw()];
      if (!bettor) return a;
      const b = [draw(), draw()];
      return strength(b) > strength(a) ? b : a;
    });
    const full = [...board];
    while (full.length < 5) full.push(draw());
    const mine = bestScore([...hole, ...full]);
    let ties = 1;
    for (const h of hands) {
      const s = bestScore([...h, ...full]);
      if (s > mine) { ties = 0; break; }
      if (s === mine) ties++;
    }
    if (ties) sum += 1 / ties;
  }
  return sum / deals;
}

const canMove = (v: View, me: Seat | undefined): me is Seat =>
  !!me && v.phase === 'bet' && !v.paused && v.turn === me.pid && !!v.hole && me.chips > 0;

export function choose(v: View, pid: string, rand: () => number = Math.random): BetMsg | null {
  const me = v.players.find((p) => p.pid === pid);
  if (!canMove(v, me)) return null;

  const toCall = Math.max(0, v.currentBet - me.bet);
  const price = Math.min(toCall, me.chips);
  const maxTo = me.bet + me.chips;
  const minTo = Math.min(maxTo, v.currentBet + v.minRaise);
  const preflop = v.board.length === 0;
  const rivals = v.players.filter((p) => p.pid !== pid && isLive(p));
  const raised = toCall > 0 && (!preflop || v.currentBet > v.blind * 2);

  // The same turn always plays out the same deals, so looking twice never changes the bot's mind.
  const seed = [...v.hole!, ...v.board, v.at].reduce((h, n) => Math.imul(h ^ n, 16777619), 2166136261);
  const share = potShare(v.hole!, v.board, rivals.map((p) => raised && p.bet >= v.currentBet), seeded(seed));

  /** How far ahead of an even share the bot is: 0 even, 1 or more certain to win; a small lead counts for more against many. */
  const even = 1 / (rivals.length + 1);
  const ahead = ((share - even) / (1 - even)) * Math.sqrt(rivals.length);

  // Rivals' chips beyond what the bot can match are not its to win.
  const pot = v.pot - rivals.reduce((sum, p) => sum + Math.max(0, p.bet - me.bet - price), 0);
  const canRaise = !v.raiseLocked && maxTo > v.currentBet && rivals.some((p) => !p.allin);

  if (canRaise) {
    const size = v.currentBet + Math.max(v.blind * 2, Math.round((pot + price) * (0.35 + rand() * 0.45)));
    let to = Math.min(maxTo, Math.max(minTo, size));
    // With most of its chips going in anyway, it puts in the rest.
    if (to - me.bet > me.chips * 0.6) to = maxTo;
    const stake = (to - me.bet) / me.chips;
    const bar = (raised ? 0.42 : preflop ? 0.14 : 0.24) + (stake > 0.4 ? 0.12 : 0);
    if (ahead >= bar && rand() < 0.85) return { t: 'raise', at: v.at, to };
    // A bluff, small and rare, where few are left to call it.
    if (toCall === 0 && !preflop && rivals.length <= 2 && stake < 0.3 && rand() > 0.9) return { t: 'raise', at: v.at, to };
  }
  if (toCall === 0) return { t: 'check', at: v.at };
  // Folding every poor hand makes a dull table: it sometimes pays the blind just to see the flop.
  if (preflop && !raised && price <= v.blind * 2 && rand() < 0.3) return { t: 'call', at: v.at };
  // Early on, some of that share is lost to later bets; a call has to be a little better than fair.
  const care = v.board.length === 5 || price === me.chips ? 0 : 0.03;
  return { t: ahead >= 0.42 || share >= price / (pot + price) + care ? 'call' : 'fold', at: v.at };
}

/** An easy bot's move: it likes to see the next card, so it calls far too much, and raises only with a hand it can hardly lose with. It never bluffs. */
export function chooseEasy(v: View, pid: string, rand: () => number = Math.random): BetMsg | null {
  const me = v.players.find((p) => p.pid === pid);
  if (!canMove(v, me)) return null;
  const price = Math.min(Math.max(0, v.currentBet - me.bet), me.chips), maxTo = me.bet + me.chips;
  const rivals = v.players.filter((p) => p.pid !== pid && isLive(p));
  // It reckons everybody holds any two cards, however much they bet.
  const share = potShare(v.hole!, v.board, rivals.map(() => false), rand, 60);
  if (!v.raiseLocked && maxTo > v.currentBet && rivals.some((p) => !p.allin) && share > 0.8 && rand() < 0.5) return { t: 'raise', at: v.at, to: Math.min(maxTo, v.currentBet + v.minRaise) };
  if (!price) return { t: 'check', at: v.at };
  return { t: rand() < 0.1 || share < (price / (v.pot + price)) * 0.6 ? 'fold' : 'call', at: v.at };
}

export const holdemBrain = (): Brain<View> => ({
  decide({ view: v, me, left, rand, level }) {
    if (!canMove(v, v.players.find((p) => p.pid === me))) return null;
    // Chosen only when it is time to act: the plan is asked for every second.
    return {
      key: `bet:${v.at}`, wait: quick(rand, left),
      act: () => { const move = (level === 'easy' ? chooseEasy : choose)(v, me, rand); return move ? [move] : []; },
    };
  },
});
