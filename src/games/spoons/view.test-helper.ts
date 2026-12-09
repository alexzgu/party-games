import type { Game } from './state';
import { view } from './view';

/** Card IDs are numbers and overlap timer/score fields. Verify the entire serialized schema
 * before comparing the only card-bearing fields with all other hands. */
export function secrecy(g: Game, now: number) {
  if (g.phase !== 'passing' && g.phase !== 'grab') return;
  const publicKeys = ['id', 'phase', 'at', 'left', 'total', 'paused', 'round', 'rounds', 'deal',
    'beat', 'spoons', 'opener', 'reason', 'players', 'hostPid', 'spectator', 'spectators'];
  const seatKeys = ['pid', 'name', 'bot', 'away', 'out', 'watching', 'locked', 'grabbed', 'grabOrder', 'score', 'misses', 'letters'];
  for (const [pid, spectator] of [[undefined, false], [g.seats[0], true], ...g.seats.map((p) => [p, false])] as
    [string | undefined, boolean][]) {
    const raw = JSON.parse(JSON.stringify(view(g, now, pid, { spectator })));
    const { you, ...publicView } = raw;
    if (Object.keys(publicView).some((key) => !publicKeys.includes(key)) ||
        publicView.players.some((p: Record<string, unknown>) => Object.keys(p).some((key) => !seatKeys.includes(key)) ||
          Object.values(p).some((value) => value !== null && typeof value === 'object')) ||
        Object.entries(publicView).some(([key, value]) => key !== 'players' && value !== null && typeof value === 'object')) {
      throw new Error('Unexpected live view field could contain cards');
    }
    if (!pid || spectator || g.kicked.includes(pid)) {
      if (you !== undefined) throw new Error('Spectator or removed seat saw a hand');
    } else {
      const hand = g.hands[pid];
      if (!you || Object.keys(you).length !== 4 || !Array.isArray(you.hand) || you.hand.length !== hand.length ||
          !hand.every((card, i) => card === you.hand[i]) ||
          you.picked !== (Object.hasOwn(g.picks, pid) ? String(g.picks[pid]) : null) ||
          you.canOpen !== hand.every((c) => c % 13 === hand[0] % 13) ||
          you.grabbed !== g.grabs.some((c) => c.pid === pid)) throw new Error('Incorrect private view');
      const others = g.seats.filter((p) => p !== pid).flatMap((p) => g.hands[p]);
      const privateCardIds = [...you.hand, ...(you.picked === null ? [] : [Number(you.picked)])];
      if (privateCardIds.some((card) => others.includes(card))) throw new Error('Another seat’s card leaked');
    }
  }
}
