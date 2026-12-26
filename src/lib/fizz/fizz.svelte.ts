// Fizzwick around the app (components/fizz/): where he is, whether his panel or "What's this?" is
// open, and the pack request he carries to a make page.
import { untrack } from 'svelte';
import type { PackGameId } from '../../app.config';

export const fizz = $state<{ open: boolean; pointing: boolean; live: number; wish: Wish | null }>({ open: false, pointing: false, live: 0, wish: null });

/** A pack someone asked him for: WizardForm on that game's make page fills itself in with it. */
export interface Wish { game: PackGameId; about: string; count: number | null }

/** A pack was just asked for: the make page opens on his tab. */
export const wished = (): boolean => fizz.wish !== null;

/** The wish for this game's form, once. */
export function takeWish(game: string): Wish | null {
  const w = fizz.wish;
  if (w?.game !== game) return null;
  fizz.wish = null;
  return w;
}

/** While an arcade game runs, the bubble steps aside: a thumb would hit it. Call it in an effect; it ends itself. */
export function stepAside(): () => void {
  untrack(() => fizz.live++); // counting must not make the caller's effect run again
  return () => { fizz.live--; };
}

/** Screens he never floats over: the phone is on a forehead there, or being tilted. */
export const awayFrom = (path: string): boolean => /^\/forehead\/(play|calibrate|lab)(\/|$)/.test(path);

/** Leaving this page may end something (a game, a room, a pack being written): he asks first. */
export const asksToLeave = (path: string): boolean => path.split('/').filter(Boolean).length > 1;
