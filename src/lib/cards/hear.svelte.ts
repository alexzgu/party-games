import { untrack } from 'svelte';
import { sound, type Cue } from './sounds';

/** Makes a table's sounds as its view changes. Call while a component starts. `cues`: what two views in a row sound like. */
export function hearTable<V extends { id: string }>(view: () => V | null, cues: (before: V, now: V, me?: string) => Cue[], me: () => string | undefined, quiet = false): void {
  let before: V | null = null;
  $effect(() => {
    const now = view();
    untrack(() => {
      if (before && now && before !== now && before.id === now.id) sound(cues(before, now, me()), me(), quiet);
      before = now;
    });
  });
}
