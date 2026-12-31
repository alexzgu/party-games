<script lang="ts">
  import ClaimBar from './ClaimBar.svelte';
  import HandRack from './HandRack.svelte';
  import type { ClaimChoice } from './logic';
  import type { TileId, TileKind } from './tiles';
  import type { View } from './view';

  let {
    v,
    left,
    ondiscard,
    onclaim,
    onselfwin,
    onselfkong,
  }: {
    v: View;
    left: number | null;
    ondiscard: (tile: TileId) => void;
    onclaim: (choice: ClaimChoice) => void;
    onselfwin: () => void;
    onselfkong: (kind: TileKind) => void;
  } = $props();
</script>

{#if !v.spectator && v.mySeat !== null && (v.phase === 'discard' || v.phase === 'claim')}
  <div class="local-play">
    {#if v.phase === 'claim'}
      <ClaimBar {v} {left} {onclaim} />
    {/if}
    <HandRack {v} {ondiscard} {onselfwin} {onselfkong} />
  </div>
{/if}

<style>
  .local-play {
    display: grid;
    gap: var(--s-2);
    min-width: 0;
  }
</style>
