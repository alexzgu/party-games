import { tableControl } from '../../lib/room/table-control';
import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { LatestMove } from '../../lib/room/latest';
import type { Card } from '../../lib/cards/deck';
import type { HostCmd, ToHost } from './protocol';
import type { View } from './view';

const moves = new LatestMove<Exclude<ToHost, { t: 'host' }>>();

/** The host turned down this phone's last move (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, View>('big2', {
  keep: moves.keep,
  other: (m) => {
    if (m.t !== 'refused') return;
    moves.drop();
    refusals.count++;
  },
});

/** Plays `cards` on the turn in play (`at`). */
export const playCards = (at: number, cards: readonly Card[]) => phone.send(moves.set({ t: 'play', at, cards: [...cards] }));

/** Passes on the turn in play (`at`). */
export const pass = (at: number) => phone.send(moves.set({ t: 'pass', at }));

/** Sends a host control command when this phone is the current host (oldest active player). */
export function hostCmd(cmd: HostCmd): void {
  const message = tableControl(cmd, phone.view);
  if (message) phone.send(message);
}
