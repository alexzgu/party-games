<script lang="ts">
  import type { Snippet } from 'svelte';
  import TableView from './TableView.svelte';
  import type { TileKind } from './tiles';
  import type { View } from './view';
  import type { TableViewMode } from './viewPrefs';
  import WinBreakdown from './WinBreakdown.svelte';

  let {
    v,
    left = null,
    cutInActive = false,
    isController = true,
    tableView = 'immersive',
    selectedKind = null,
    onnext,
    onagain,
    onclose,
    local,
  }: {
    v: View;
    left?: number | null;
    cutInActive?: boolean;
    isController?: boolean;
    tableView?: TableViewMode;
    selectedKind?: TileKind | null;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    local?: Snippet;
  } = $props();
</script>

<main class="stage">
  {#if v.phase === 'discard' || v.phase === 'claim'}
    <TableView {v} {left} {cutInActive} {tableView} {selectedKind} />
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

  @media (orientation: landscape) and (max-height: 580px) {
    .stage {
      gap: 4px;
      padding-bottom: 2px;
    }
  }
</style>
