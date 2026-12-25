<script lang="ts">
  import type { Snippet } from 'svelte';
  import { pass } from '../../lib/cards/fly';
  import PlayingCard from './PlayingCard.svelte';

  // Something handed over: it travels once from one marked place to another (lib/cards/fly.ts) and
  // is gone. Cards, face down, unless given something else. Put it in a positioned box.
  let { from, to, n = 1, what }: { from: string; to: string; n?: number; what?: Snippet } = $props();
</script>

<span class="flight" aria-hidden="true">
  {#each Array.from({ length: Math.min(n, 4) }) as _, i (i)}<span use:pass={{ from, to, i }}>{#if what}{@render what()}{:else}<PlayingCard size="sm" />{/if}</span>{/each}
</span>

<style>
  .flight { position: absolute; left: 50%; top: 50%; pointer-events: none; z-index: 3; }
  .flight > span { position: absolute; opacity: 0; }
</style>
