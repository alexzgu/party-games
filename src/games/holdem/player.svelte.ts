import { tableControl } from '../../lib/room/table-control';
import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { LatestMove } from '../../lib/room/latest';
import type { BetMsg, HostCmd, ToHost } from './protocol';
import type { View } from './view';

const moves = new LatestMove<BetMsg>('bet');

class Refusals { count = $state(0); }
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, View>('holdem', {
  keep: moves.keep,
  other: (m) => {
    if (m.t !== 'refused') return;
    moves.drop();
    refusals.count++;
  },
});

export const sendBet = (msg: BetMsg) => phone.send(moves.set(msg));
export function hostCmd(cmd: HostCmd): void {
  const message = tableControl(cmd, phone.view);
  if (message) phone.send(message);
}
