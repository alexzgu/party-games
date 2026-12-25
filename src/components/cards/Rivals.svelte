<script lang="ts" generics="P extends { pid: string }">
  import type { Snippet } from 'svelte';

  // The other players, along the far side of a player's own table.
  let { players, seat, label = 'The other players' }: { players: readonly P[]; seat: Snippet<[P]>; label?: string } = $props();
</script>

{#if players.length}
  <ul aria-label={label} class:many={players.length > 4}>{#each players as p (p.pid)}<li>{@render seat(p)}</li>{/each}</ul>
{/if}

<style>
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; grid-template-columns: repeat(auto-fit, minmax(74px, 1fr)); }
  .many { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  li { display: grid; min-width: 0; }
</style>
