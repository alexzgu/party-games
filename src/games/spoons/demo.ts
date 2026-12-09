// Fixed host/phone previews: lobby, passing, picked, paused, grab, result, over and full.
import { cardList } from '../../lib/cards/notation';
import * as L from './logic';
import { view, type PlayerView } from './view';

export function demo(key: string, phone: boolean): PlayerView {
  const names = ['Jules', 'Cam', 'Rae', 'Sage', 'Quinn', 'Robin', 'Frankie', 'Ari'];
  const players = names.slice(0, key === 'full' ? 8 : 4).map((name, i) => ({ pid: String(i + 1), name }));
  const lobby = { ...L.newGame('demo', 'SPOON'), players };
  const pid = players[0].pid;
  let g = key === 'lobby' || key === 'wait' ? lobby : L.start(lobby, 0, () => 0.27);
  if (key === 'picked') g = L.pass(g, pid, { t: 'pass', deal: g.deal, beat: 0, card: String(g.hands[pid][0]) }, 100).game;
  if (key === 'paused') g = L.pause(g, 1200);
  if (key === 'grab' || key === 'result' || key === 'over' || key === 'open') {
    const four = cardList('7s 7h 7d 7c');
    const remaining = [...Object.values(g.hands).flat(), ...g.stock].filter((card) => !four.includes(card));
    const hands = Object.fromEntries(g.seats.map((seat) => [seat, seat === pid ? four : remaining.splice(0, 4)]));
    g = { ...g, hands, stock: remaining };
    if (key !== 'open') g = L.grab(g, pid, { t: 'grab', deal: g.deal, open: true }, 1200).game;
    if (key === 'result' || key === 'over') {
      if (key === 'over') g = { ...g, round: g.settings.rounds };
      g = L.grab(g, players[1].pid, { t: 'grab', deal: g.deal, open: false }, 1600).game;
      g = L.grab(g, players[2].pid, { t: 'grab', deal: g.deal, open: false }, 1800).game;
      if (key === 'over') g = L.step(g, 1800);
    }
  }
  return view(g, 2000, phone ? pid : undefined);
}
