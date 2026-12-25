import { untrack } from 'svelte';
import { sfx } from '../sound';
import { cuesFor, type Moment } from './hostCues';

/** Plays a room game's cues on the host screen. Call while the component sets up; `look` gives null for no game (or a demo). */
export function hostCues(look: () => Moment | null): void {
  let before: Moment | null = null;
  $effect(() => {
    const now = look();
    untrack(() => {
      if (now) for (const c of cuesFor(before, now)) c.play === 'arrive' ? sfx.arrive(c.n) : sfx[c.play]();
      before = now;
    });
  });
}
