<script lang="ts">
  import type { Snippet } from 'svelte';
  import TableView from './TableView.svelte';
  import WinBreakdown from './WinBreakdown.svelte';
  import type { View } from './view';

  let {
    v,
    left = null,
    cutInActive = false,
    isController = true,
    onnext,
    onagain,
    onclose,
    local,
  }: {
    v: View;
    left?: number | null;
    cutInActive?: boolean;
    isController?: boolean;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    local?: Snippet;
  } = $props();
</script>

<main class="stage">
  {#if v.phase === 'discard' || v.phase === 'claim'}
    <TableView {v} {left} {cutInActive} />
    {@render local?.()}
  {:else if v.phase === 'handOver' || v.phase === 'over'}
    <WinBreakdown
      {v}
      {left}
      onnext={isController ? onnext : undefined}
      onagain={isController ? onagain : undefined}
      onclose={isController ? onclose : undefined}
    />
  {/if}
</main>

<style>
  .stage {
    flex: 1;
    display: grid;
    align-content: start;
    gap: var(--s-2);
    width: min(100%, 1040px);
    margin-inline: auto;
    padding-bottom: var(--s-2);
    min-width: 0;
  }
</style>
