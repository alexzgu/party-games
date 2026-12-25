// What Go Fish sounds like: the events a view brings that the one before it did not have.
import { fresh, type Cue } from '../../lib/cards/sounds';
import type { View } from './view';

export function cues(before: View, now: View, me?: string): Cue[] {
  if (now.phase === 'over' && before.phase !== 'over') {
    const most = Math.max(...now.players.map((p) => p.books.length));
    return [{ s: me === undefined || now.players.some((p) => p.pid === me && p.books.length === most) ? 'win' : 'lose' }];
  }
  const out: Cue[] = [];
  if (before.phase === 'lobby' && now.phase !== 'lobby') out.push({ s: 'shuffle' });
  for (const e of fresh(before, now)) {
    if (e.k === 'asked') out.push(e.got ? { s: 'slap', n: e.got, by: e.by } : { s: 'plop', by: e.by });
    else if (e.k === 'drew') out.push({ s: 'draw', by: e.by });
    else if (e.k === 'book') out.push({ s: 'flourish', by: e.by });
  }
  if (me !== undefined && now.phase === 'turn' && now.turn === me && !(before.phase === 'turn' && before.at === now.at)) out.push({ s: 'turn' });
  return out;
}
