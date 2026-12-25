import { PhoneLink } from '../../lib/room/phone-link.svelte';
import type { HostCommand, ToHost } from './protocol';
import type { View } from './view';

/** Whether a queued message still needs to reach the host, given its newest view. */
function keep(m: ToHost, v: View): boolean {
  if (m.t === 'host') return false;
  if (m.t === 'trade') return (v.traded ?? 0) === m.n && !!(m.free ? v.swap : v.trade);
  if (m.at !== v.at) return false;
  if (m.t === 'play') return v.phase === 'answer' && (v.played?.length ?? 0) <= m.n;
  if (m.t === 'done') return v.phase === 'answer' && !!v.more;
  if (m.t === 'spot') return v.phase === 'judge' && v.spotlight !== m.i;
  if (m.t === 'pick') return v.phase === 'judge' && !v.progress?.includes(phone.me?.pid ?? '');
  return v.phase === 'vote' && !v.hasVoted;
}

/** The host turned down this phone's last play, pick, vote or trade (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

/** A play, pick or vote this phone just sent, with the answer it played (shown as Played before the host's view has it). */
export interface Played { at: number; /** Which of its answers. */ n?: number; texts?: string[] }

export const phone = new PhoneLink<ToHost, View, Played>('hand', {
  keep,
  other: (m) => { if (m.t === 'refused') refusals.count++; },
});

export function command(cmd: HostCommand, at: number) {
  if (phone.link === 'live') phone.ask({ t: 'host', cmd, at });
}
