// What a round of Spoons sounds like.
import type { Cue } from '../../lib/cards/sounds';
import type { View } from './view';

export function cues(before: View, now: View, me?: string): Cue[] {
  const mine = now.players.find((p) => p.pid === me);
  if (now.phase === 'over' && before.phase !== 'over') return [{ s: me === undefined || mine?.score === Math.max(...now.players.map((p) => p.score)) ? 'win' : 'lose' }];
  const out: Cue[] = [];
  if (now.phase === 'passing' && (before.phase !== 'passing' || before.deal !== now.deal)) out.push({ s: 'shuffle' });
  // Everyone's card goes round at once.
  else if (now.phase === 'passing' && before.beat !== now.beat) out.push({ s: 'draw' });
  if (now.phase === 'grab' && before.phase !== 'grab') out.push({ s: 'alarm' });
  for (const p of now.players) {
    if (p.grabbed && !before.players.find((x) => x.pid === p.pid)?.grabbed) out.push({ s: 'spoon', by: p.pid });
  }
  if (now.phase === 'result' && before.phase !== 'result' && me !== undefined && now.lastRound?.losers.includes(me)) out.push({ s: 'lose' });
  return out;
}
