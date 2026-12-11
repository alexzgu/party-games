import { PhoneLink } from '../../lib/room/phone-link.svelte';
import type { HostCmd } from '../../lib/room/table-session.svelte';
import type { ToHost } from './protocol';
import type { View } from './view';

/** This phone's latest tap message: only it is worth (re)sending, as the last tap counts. */
let latest: ToHost | null = null;

/** Whether a queued tap still needs to reach the host, given its newest view. */
const keep = (m: ToHost, v: View): boolean =>
  m.t === 'vote' && m === latest && v.phase === 'vote' && m.at === v.at && v.mine !== m.to && v.players.some((p) => p.pid === m.to);

/** The host turned down this phone's last tap (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, View>('likely', {
  keep,
  other: (m) => { if (m.t === 'refused') refusals.count++; },
});

export const hostCmd = (cmd: HostCmd) => phone.ask({ t: 'host', cmd });

/** Sends a tap on player `to` for prompt `n`, asked in phase `at`. */
export function vote(at: number, n: number, to: string): void {
  latest = { t: 'vote', at, n, to };
  phone.send(latest);
}
