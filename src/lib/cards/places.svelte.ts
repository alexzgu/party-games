import { untrack } from 'svelte';
import { forget, note } from './fly';

/** Notes where everything on the table is right before `view` changes the screen (lib/cards/fly.ts). Call while the table's component starts. */
export function keepPlaces(view: () => unknown): void {
  let first = true;
  $effect.pre(() => {
    view();
    untrack(() => { if (first) first = false; else note(); });
  });
  $effect(() => forget);
}
