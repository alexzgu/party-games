import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import { readArt, type HostCommand, type ToHost } from './protocol';
import type { View } from './view';
import type { Drawing } from '../../lib/ink';

class Gallery {
  art = $state.raw<Record<string, Drawing>>({});
}
export const gallery = new Gallery();
export const phone = new PhoneLink<ToHost, View>('brawl', {
  keep: (m, v) => !v.spectator && m.t !== 'art?' && m.t !== 'host' && m.at === v.at &&
    (m.t === 'draw' ? !!v.draw : m.t === 'vote' ? !!v.vote : !!v.options),
  other: (raw) => {
    const a = readArt(raw);
    if (a) gallery.art = { ...gallery.art, [a.id]: a.d };
  },
});

export function joinSpectator(code: string): void {
  phone.join(code, SPECTATOR_JOIN_NAME);
}

export function sendHost(cmd: HostCommand['cmd']): void {
  const v = phone.view;
  const pid = phone.me?.pid;
  if (phone.link !== 'live' || !v?.generation || v.spectator || !pid || pid !== v.hostPid) return;
  phone.ask({ t: 'host', cmd, ...v.generation });
}
