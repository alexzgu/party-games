// Simple Texas Hold'em bot for solo practice or filling a table.
import { quick, type Brain } from '../../lib/room/bots';
import { evaluateBest, pokerVal } from './eval';
import type { BetMsg } from './protocol';
import type { View } from './view';

export function choose(v: View, pid: string, rand: () => number = Math.random): BetMsg | null {
  if (v.phase !== 'bet' || v.paused || v.turn !== pid || !v.hole) return null;
  const me = v.players.find((p) => p.pid === pid);
  if (!me || me.chips <= 0) return null;

  const toCall = Math.max(0, v.currentBet - me.bet);
  const maxTo = me.bet + me.chips;
  const minTo = Math.min(maxTo, v.currentBet + v.minRaise);

  // Estimate hand strength 0..1
  let strength = 0.35;
  if (v.board.length >= 3) {
    const rank = evaluateBest([...v.hole, ...v.board]);
    strength = Math.min(1, 0.25 + rank.category * 0.16);
  } else {
    const a = pokerVal(v.hole[0]), b = pokerVal(v.hole[1]);
    if (a === b) strength = 0.65 + (a / 14) * 0.3;
    else strength = 0.25 + ((a + b) / 28) * 0.45;
  }

  // Strong hand: raise sometimes if allowed
  if (!v.raiseLocked && strength >= 0.72 && maxTo > v.currentBet && rand() < 0.55) {
    const want = Math.min(maxTo, Math.max(minTo, v.currentBet + v.blind * 4));
    return { t: 'raise', at: v.at, to: want };
  }
  if (toCall === 0) return { t: 'check', at: v.at };
  // Reasonable call relative to pot and stack
  if (strength >= 0.45 || toCall <= v.blind * 2 || (toCall <= me.chips * 0.15 && rand() < 0.6)) {
    return { t: 'call', at: v.at };
  }
  return { t: 'fold', at: v.at };
}

export const holdemBrain = (): Brain<View> => ({
  decide({ view: v, me, left, rand }) {
    if (v.phase !== 'bet' || v.turn !== me) return null;
    const move = choose(v, me, rand);
    return move ? { key: `bet:${v.at}`, wait: quick(rand, left), act: () => [move] } : null;
  },
});
