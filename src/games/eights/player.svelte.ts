import { tableControl } from '../../lib/room/table-control';
import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { LatestMove } from '../../lib/room/latest';
import type { Card, Suit } from '../../lib/cards/deck';
import type { HostCmd, ToHost } from './protocol';
import type { View } from './view';

const moves = new LatestMove<Exclude<ToHost, { t: 'host' }>>();

/** The host turned down this phone's last move (counted, so each refusal is observed). */
class Refusals {
  count = $state(0);
}
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, View>('eights', {
  keep: moves.keep,
  other: (m) => {
    if (m.t !== 'refused') return;
    moves.drop();
    refusals.count++;
  },
});

/** Plays `card` (and `suit` when playing a Wild 8) on the turn in play (`at`). */
export const playCard = (at: number, card: Card, suit?: Suit) =>
  phone.send(moves.set(suit !== undefined ? { t: 'play', at, card, suit } : { t: 'play', at, card }));

/** Draws from the stock (1 card, or the stacked +N penalty) on the turn in play (`at`). */
export const drawCard = (at: number) => phone.send(moves.set({ t: 'draw', at }));

/** Passes after drawing a playable card on the turn in play (`at`). */
export const passTurn = (at: number) => phone.send(moves.set({ t: 'pass', at }));

/** Sends a host control command when this phone is the current host (oldest active player). */
export function hostCmd(cmd: HostCmd): void {
  const message = tableControl(cmd, phone.view);
  if (message) phone.send(message);
}
