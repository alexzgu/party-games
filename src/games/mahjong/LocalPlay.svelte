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

  let highlightKinds = $state<number[]>([]);

  $effect(() => {
    if (v.phase !== 'claim') highlightKinds = [];
  });
</script>

{#if !v.spectator && v.mySeat !== null && (v.phase === 'discard' || v.phase === 'claim')}
  <div class="local-play">
    {#if v.phase === 'claim'}
      <ClaimBar
        {v}
        {left}
        {onclaim}
        onhighlight={(kinds) => (highlightKinds = kinds)}
      />
    {/if}
    <HandRack {v} {highlightKinds} {ondiscard} {onselfwin} {onselfkong} />
  </div>
{/if}

<style>
  .local-play {
    position: relative;
    display: grid;
    gap: 0;
    min-width: 0;
  }
</style>
