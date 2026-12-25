// What a hand of Hold'em sounds like: the events a view brings that the one before it did not have.
import { fresh, type Cue } from '../../lib/cards/sounds';
import type { View } from './view';

export function cues(before: View, now: View, me?: string): Cue[] {
  if (now.phase === 'over' && before.phase !== 'over') return [{ s: me === undefined || now.players[0]?.pid === me ? 'win' : 'lose' }];
  const out: Cue[] = [];
  for (const e of fresh(before, now)) {
    if (e.k === 'hand') out.push({ s: 'shuffle' });
    else if (e.k === 'fold') out.push({ s: 'sweep', by: e.by });
    else if (e.k === 'check') out.push({ s: 'knock', by: e.by });
    else if (e.k === 'call') out.push({ s: 'chips', n: 3, by: e.by });
    else if (e.k === 'raise') out.push({ s: 'chips', n: e.allin ? 7 : 5, by: e.by });
    else if (e.k === 'street') out.push({ s: 'slap', n: Math.max(1, now.board.length - before.board.length) });
    else if (e.k === 'win') out.push({ s: 'chips', n: 7 }, ...(me === undefined || e.winners.some((w) => w.pid === me && w.amount > 0) ? [{ s: 'flourish' as const }] : []));
  }
  if (me !== undefined && now.phase === 'bet' && now.turn === me && !(before.phase === 'bet' && before.at === now.at)) out.push({ s: 'turn' });
  return out;
}
