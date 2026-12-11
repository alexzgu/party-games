// Fixed room-free host and phone screens. The demo phone belongs to Jules (a).
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { view, type View } from './view';

const names = ['Jules', 'Cam', 'Rae', 'Sage'];
const longNames = ['Christopher Halloway', 'Jacqueline Westbrook', 'Kensington Blackwood', 'Bartholomew Winthrop',
  'Alexandria Fairbanks', 'Dominique Ashborough', 'Francesca Montgomery', 'Nathaniel Wellington'];

export function demo(key: string, phone: boolean): View {
  let g = L.newGame('demo', 'HOLD', L.DEFAULT_SETTINGS);
  g.players = (key === 'full' ? longNames : names).map((name, i) => ({ pid: String.fromCharCode(97 + i), name }));
  const pid = phone ? 'a' : undefined;
  if (key === 'lobby' || key === 'wait') return view(g, 0, pid);

  const rand = seeded(3);
  g = L.start(g, 0, rand);
  const finish = key === 'showdown' || key === 'over';
  const street = ['preflop', 'turn', 'river'].includes(key) ? key : 'flop';
  while (g.phase === 'bet' && (finish || g.street !== street || g.turn !== 'a')) {
    const actor = g.turn!;
    const bet = g.bets[actor] ?? 0;
    const move: L.Move = finish && g.currentBet < g.settings.chips
      ? { t: 'raise', to: g.settings.chips }
      : { t: bet < g.currentBet ? 'call' : 'check' };
    g = L.act(g, actor, g.at, move, 0);
  }
  if (key === 'over') g = L.step(g, 0, rand);
  if (key === 'paused') g = L.pause(g, 5000);
  return view(g, 5000, pid, { spectator: phone && key === 'watching' });
}
