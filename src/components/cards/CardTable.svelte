<script lang="ts" generics="P extends { pid: string }">
  import type { Snippet } from 'svelte';
  import { seatSpot } from '../../lib/cards/table';
  import Felt from './Felt.svelte';

  // The table on the big screen: everyone seated around an oval, the play in the middle. On a narrow
  // screen the seats stand in rows above it instead.
  let { game, players, seat, middle }: { game: 'big2' | 'fish' | 'holdem' | 'spoons' | 'eights'; players: readonly P[]; seat: Snippet<[P, number]>; middle: Snippet } = $props();
  let width = $state(0);
  const round = $derived(width >= 760);
</script>

<div class="table" class:round bind:clientWidth={width}>
  {#if round}
    <div class="cloth"><Felt {game} oval /></div>
    <div class="middle">{@render middle()}</div>
    <ul aria-label="The table">
      {#each players as p, i (p.pid)}
        {@const at = seatSpot(i, players.length)}
        <li style:left="{at.x}%" style:top="{at.y}%">{@render seat(p, i)}</li>
      {/each}
    </ul>
  {:else}
    <Felt {game}>
      <ul aria-label="The table">{#each players as p, i (p.pid)}<li>{@render seat(p, i)}</li>{/each}</ul>
      <div class="middle">{@render middle()}</div>
    </Felt>
  {/if}
</div>

<style>
  .table { width: 100%; }
  ul { list-style: none; margin: 0; padding: 0; }
  .round { position: relative; height: clamp(350px, calc(100dvh - 310px), 760px); margin-block: 12px 26px; }
  .cloth { position: absolute; inset: 7% 7%; display: grid; }
  .round li { position: absolute; transform: translate(-50%, -50%); width: max-content; max-width: 210px; z-index: 1; }
  .round .middle { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 50%; }
  .middle { display: grid; justify-items: center; gap: var(--s-2); min-width: 0; color: var(--felt-text); }
  .table:not(.round) ul { display: grid; grid-template-columns: repeat(auto-fit, minmax(108px, 1fr)); gap: 6px; }
  .table:not(.round) .middle { padding: var(--s-3) 0; min-height: 200px; align-content: center; }
</style>
