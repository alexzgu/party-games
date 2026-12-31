<script lang="ts">
  import type { Snippet } from 'svelte';
  import TableView from './TableView.svelte';
  import WinBreakdown from './WinBreakdown.svelte';
  import type { View } from './view';

  let {
    v,
    left,
    onnext,
    onagain,
    onclose,
    local,
  }: {
    v: View;
    left: number | null;
    onnext?: () => void;
    onagain?: () => void;
    onclose: () => void;
    local?: Snippet;
  } = $props();
</script>

<main class="stage">
  {#if v.phase === 'discard' || v.phase === 'claim'}
    <TableView {v} {left} />
    {@render local?.()}
  {:else if v.phase === 'handOver' || v.phase === 'over'}
    <WinBreakdown {v} {left} {onnext} {onagain} {onclose} />
  {/if}
</main>

<style>
  .stage {
    flex: 1;
    display: grid;
    align-content: start;
    gap: var(--s-3);
    width: min(100%, 1040px);
    margin-inline: auto;
    padding-bottom: var(--s-3);
    min-width: 0;
  }
</style>
