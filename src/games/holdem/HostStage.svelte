<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardTable from '../../components/cards/CardTable.svelte';
  import BoardView from './BoardView.svelte';
  import PokerSeat from './PokerSeat.svelte';
  import type { View } from './view';

  // Read-only table / spectator view for Texas Hold'em (zero private hole cards).
  let { v, onnext, onagain, onclose, isController = false }: {
    v: View;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    isController?: boolean;
  } = $props();
</script>

<main class="stage">
  <div class="top">
    <p class="status">{v.phase === 'over' ? 'Game over' : v.phase === 'showdown' ? 'Showdown' : v.turn ? `${v.players.find((p) => p.pid === v.turn)?.name ?? 'Player'}'s turn` : ''}</p>
    <Timer left={v.left} total={v.total} paused={v.paused} size={64} />
  </div>

  {#if v.phase === 'over'}
    <section class="standings">
      <h2>Final stacks</h2>
      <ol>
        {#each v.players as p, i (p.pid)}
          <li><span>{i + 1}. <Face name={p.name} />{p.name}</span><b>{p.chips}</b></li>
        {/each}
      </ol>
      {#if isController && onagain}
        <div class="end">
          <Button size="lg" onclick={onagain}>Play again</Button>
          {#if onclose}<Button variant="ghost" onclick={onclose}>Close room</Button>{/if}
        </div>
      {/if}
    </section>
  {:else}
    <CardTable game="holdem" players={v.players}>
      {#snippet seat(p)}<PokerSeat {v} {p} size="lg" />{/snippet}
      {#snippet middle()}<BoardView {v} size="lg" />{/snippet}
    </CardTable>
    {#if isController && v.phase === 'showdown' && onnext}
      <Button size="lg" onclick={onnext}>Deal next hand</Button>
    {/if}
  {/if}
</main>

<style>
  .stage { width: min(100%, 1400px); margin: 0 auto; display: grid; gap: var(--s-3); }
  .standings { width: min(100%, 700px); margin-inline: auto; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .status { margin: 0; font-family: var(--font-display); font-weight: 800; font-size: clamp(1.3rem, calc(2.6vw * var(--text-scale)), 2.4rem); line-height: 1.15; overflow-wrap: anywhere; }
  .standings { display: grid; gap: var(--s-3); }
  .standings ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
  .standings li { display: flex; justify-content: space-between; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 700; }
  .end { display: flex; flex-direction: column; gap: var(--s-2); }
</style>
