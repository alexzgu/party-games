// What a Last Card table sounds like: events a view brings that the one before it did not have.
import { fresh, type Cue } from '../../lib/cards/sounds';
import type { View } from './view';

export function cues(before: View, now: View, me?: string): Cue[] {
  const out: Cue[] = [];
  for (const e of fresh(before, now)) {
    if (e.k === 'play') {
      out.push({ s: 'slap', n: 1, by: e.by });
      if (e.suit !== undefined || e.stack || e.skipped || e.reversed) {
        out.push({ s: 'flourish', by: e.by });
      }
    } else if (e.k === 'draw') {
      out.push({ s: 'draw', n: e.count, by: e.by });
    } else if (e.k === 'pass') {
      out.push({ s: 'knock', by: e.by });
    } else if (e.k === 'deal' || e.k === 'reshuffle') {
      out.push({ s: 'shuffle' });
    } else if (e.k === 'last') {
      out.push({ s: 'flourish', by: e.by });
    }
  }

  if (now.phase !== before.phase && (now.phase === 'result' || now.phase === 'over')) {
    const best = Math.max(0, ...now.players.map((p) => p.points));
    const won =
      now.phase === 'over'
        ? me === undefined || now.players.some((p) => p.pid === me && p.points === best)
        : me === undefined || now.result?.out === me;
    return [{ s: won ? 'win' : 'lose' }];
  }

  if (me !== undefined && now.phase === 'turn' && now.turn === me && (before.turn !== me || before.phase !== 'turn')) {
    out.push({ s: 'turn' });
  }
  return out;
}
