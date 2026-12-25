// The two ends of a hand-over (handover.ts) on the page: this phone becomes the room's host, or this
// host becomes one of its players.
import { go } from '../router.svelte';
import { save } from '../storage';
import type { HostLink } from './host-link.svelte';

/** Set on the device that has just been given a room, until its player has read it. */
export const crown = $state<{ on: boolean }>({ on: false });

/** The room's spare is saved here: opens it. */
export function openPassed(game: string): void {
  crown.on = true;
  go(`/${game}/host`);
}

type Host = { game: { phase: string } | null } & ({ close(): void } | { end(): void });
const hosts = import.meta.glob<{ host: Host }>('../../games/*/host.svelte.ts');

const hostOf = async (game: string): Promise<Host> => (await hosts[`../../games/${game}/host.svelte.ts`]()).host;
const shut = (host: Host): void => { if ('close' in host) host.close(); else host.end(); };

/** Puts away a room of this game left open here with nobody playing in it, so the one passed on can open. */
export async function makeWay(game: string): Promise<void> {
  const host = await hostOf(game);
  if (host.game && (host.game.phase === 'lobby' || host.game.phase === 'over')) shut(host);
}

/** The room is on another device now: closes it here without a word to anyone, and joins it there as a player. */
export async function stepDown(link: HostLink): Promise<void> {
  const { game, mine, at } = link;
  shut(await hostOf(game));
  if (mine) save(`${game}:me`, { ...mine, code: at, of: at, joined: true });
  location.hash = `/${game}/join?code=${at}`;
  location.reload(); // a clean start: nothing of the room's old life stays running here
}
