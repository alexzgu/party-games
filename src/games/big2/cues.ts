// What a deal of Big 2 sounds like: the events a view brings that the one before it did not have.
import { fresh, type Cue } from '../../lib/cards/sounds';
import type { View } from './view';

export function cues(before: View, now: View, me?: string): Cue[] {
  const out: Cue[] = [];
  for (const e of fresh(before, now)) {
    if (e.k === 'play') out.push({ s: 'slap', n: e.cards.length, by: e.by }, ...(e.cards.length === 5 ? [{ s: 'flourish' as const, by: e.by }] : []));
    else if (e.k === 'pass') out.push({ s: 'knock', by: e.by });
    else if (e.k === 'lead' && before.table) out.push({ s: 'sweep' });
    else if (e.k === 'deal') out.push({ s: 'shuffle' });
  }
  if (now.phase !== before.phase && (now.phase === 'result' || now.phase === 'over')) {
    const best = Math.max(...now.players.map((p) => p.points));
    const won = now.phase === 'over' ? me === undefined || now.players.some((p) => p.pid === me && p.points === best) : me === undefined || now.result?.out === me;
    return [{ s: won ? 'win' : 'lose' }];
  }
  if (me !== undefined && now.phase === 'turn' && now.turn === me && (before.turn !== me || before.phase !== 'turn')) out.push({ s: 'turn' });
  return out;
}
