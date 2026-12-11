import { PhoneLink } from '../../lib/room/phone-link.svelte';
import type { HostCmd, ToHost } from './protocol';
import type { Choice } from './state';
import type { View } from './view';

/** This phone's tap message: worth (re)sending until the host has it, as the first tap is final. */
let latest: ToHost | null = null;

/** Whether a queued tap still needs to reach the host, given its newest view. */
const keep = (m: ToHost, v: View): boolean => m.t === 'answer' && !v.spectator && m === latest && v.phase === 'answer' && m.at === v.at && v.mine === undefined;

/** The host turned down this phone's last tap (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

export const phone = new PhoneLink<ToHost, View>('trivia', {
  keep,
  other: (m) => { if (m.t === 'refused') refusals.count++; },
});

/** Sends a tap on an answer to question `n`, asked in phase `at`. */
export function answer(at: number, n: number, choice: Choice): void {
  if (phone.view?.spectator) return;
  latest = { t: 'answer', at, n, choice };
  phone.send(latest);
}

/** Leader controls are live only, never queued for replay after a handoff. */
export function hostCmd(cmd: HostCmd): void {
  const v = phone.view;
  if (phone.link === 'live' && v && !v.spectator && v.hostPid === phone.me?.pid) {
    phone.ask({ t: 'host', cmd, at: v.at });
  }
}
