<script lang="ts">
  import type { Snippet } from 'svelte';
  import Fizzwick from './Fizzwick.svelte';

  // How far Fizzwick is with what he is writing, in his own words: busy before the first one lands,
  // then how many there are, then done. `children`: a quieter line under it. Nothing to show when he
  // stopped with nothing (the screen's error says why).
  let { writing, got, noun = '', done, children }: {
    writing: boolean;
    /** How many have arrived. */
    got: number;
    /** What he is writing ("clues"), after the number. */
    noun?: string;
    /** What he says once he has finished. */
    done: string;
    children?: Snippet;
  } = $props();

  const WAITING = ['Let me think…', 'Flipping through my spell book…', 'Stirring the pot…', 'Ooh, that’s a good one…', 'Asking the owl…', 'Polishing the first few…'];
  let at = $state(0);
  $effect(() => {
    if (!writing || got) return;
    at = 0;
    const t = setInterval(() => (at = (at + 1) % WAITING.length), 2600);
    return () => clearInterval(t);
  });
</script>

{#if writing || got}
  <Fizzwick busy={writing}>
    <span class="says">
      {#if writing && !got}<span class="sr-only" role="status">Fizzwick is writing</span>{#key at}<span class="fade-in" aria-hidden="true">{WAITING[at]}</span>{/key}
      {:else if writing}{got}{noun ? ` ${noun}` : ''} so far…
      {:else}{done}{/if}
    </span>
    {@render children?.()}
  </Fizzwick>
{/if}

<style>
  .says { font-family: var(--font-display); font-weight: 800; font-size: 1.05rem; font-variant-numeric: tabular-nums; }
</style>
