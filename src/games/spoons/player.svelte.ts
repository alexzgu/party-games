import { tableControl } from '../../lib/room/table-control';
import type { Card } from '../../lib/cards/deck';
import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { LatestMove } from '../../lib/room/latest';
import type { HostCmd, Move, ToHost } from './protocol';
import type { PlayerView } from './view';

type Tracked = { at: number; msg: Move };
const moves = new LatestMove<Tracked>(['passing', 'grab']);
let latest: Tracked | null = null;

/** The host turned down this phone's last move (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, PlayerView>('spoons', {
  keep: (m, v) => {
    if (!latest || m !== latest.msg || !moves.keep(latest, v)) return false;
    if (m.t === 'pass') return m.deal === v.deal && m.beat === v.beat && v.phase === 'passing' && v.you?.picked === null;
    if (m.t === 'grab') {
      if (m.deal !== v.deal || v.you?.grabbed) return false;
      return m.open ? v.phase === 'passing' && !!v.you?.canOpen : v.phase === 'grab';
    }
    return true;
  },
  other: (m) => {
    if (m.t !== 'refused') return;
    const kind = (m as { t: string; m?: unknown }).m;
    if (!kind || latest?.msg.t === kind) {
      moves.drop();
      latest = null;
      refusals.count++;
    }
  },
});

export const sendPass = (at: number, deal: number, beat: number, card: Card | string) => {
  const msg: Move = { t: 'pass', deal, beat, card: String(card) };
  latest = moves.set({ at, msg });
  phone.send(msg);
};

export const sendGrab = (at: number, deal: number, open: boolean, dt?: number) => {
  const msg: Move = dt === undefined ? { t: 'grab', deal, open } : { t: 'grab', deal, open, dt };
  latest = moves.set({ at, msg });
  phone.send(msg);
};

export function hostCmd(cmd: HostCmd): void {
  const message = tableControl(cmd, phone.view);
  if (message) phone.send(message);
}
