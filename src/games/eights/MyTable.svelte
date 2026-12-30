<script lang="ts">
  import Felt from '../../components/cards/Felt.svelte';
  import Rivals from '../../components/cards/Rivals.svelte';
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import { shortNames } from '../../lib/room/names';
  import { nameIn } from './labels';
  import TablePlay from './TablePlay.svelte';
  import type { View } from './view';

  // The table as a seated player sees it: rivals along the top, stock + discard + active suit in
  // the middle, and turn / penalty prompt below.
  let { v, pid }: { v: View; pid: string } = $props();
  keepPlaces(() => v);
  const name = $derived(nameIn(v));
  const short = $derived(shortNames(v.players));
  const me = $derived(v.players.find((p) => p.pid === pid));
  const myTurn = $derived(v.phase === 'turn' && v.turn === pid && !!v.hand);
  const others = $derived.by(() => {
    const at = v.players.findIndex((p) => p.pid === pid);
    return [...v.players.slice(at + 1), ...v.players.slice(0, Math.max(0, at))].filter((p) => !p.out && !p.watching);
  });
</script>

<div class="my">
  <Felt game="eights" glow={myTurn}>
    <Rivals players={others}>
      {#snippet seat(p)}
        <SeatChip
          pid={p.pid}
          name={p.name}
          short={short.get(p.pid)}
          color={v.players.indexOf(p)}
          cards={p.cards}
          turn={v.turn === p.pid}
          note={v.turn === p.pid ? (v.pendingDraw > 0 ? `+${v.pendingDraw}!` : 'Playing…') : ''}
        >
          {#snippet extra()}
            {#if p.cards === 1}<span class="last-badge">Last card!</span>{/if}
          {/snippet}
        </SeatChip>
      {/snippet}
    </Rivals>

    <TablePlay {v} {name} you={pid} />

    <div class="turn" role="status">
      {#if me?.watching}
        <p>You’re watching: you’ll be dealt in at the next {me.watching}.</p>
      {:else if myTurn && v.pendingDraw > 0}
        <h2 class="pop-in">Stack a 2 or draw {v.pendingDraw}!</h2>
      {:else if myTurn && v.drew}
        <h2 class="pop-in">Play your draw or pass!</h2>
      {:else if myTurn}
        <h2 class="pop-in">Your turn!{#if me?.cards === 1} <span class="last-badge">Last card!</span>{/if}</h2>
      {:else if v.turn}
        <p>{name(v.turn)} is playing…</p>
      {/if}
    </div>
  </Felt>
</div>

<style>
  .my { display: grid; min-height: clamp(220px, 42dvh, 410px); }
  .turn { min-height: 2rem; display: grid; place-items: center; text-align: center; }
  @media (max-height: 640px) { .my { min-height: 0 !important; } .turn { min-height: 0; } h2 { font-size: 1.1rem !important; } p { font-size: 0.85rem; } }
  h2 { margin: 0; color: var(--felt-turn); font-size: 1.35rem; line-height: 1.2; display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center; }
  p { margin: 0; color: var(--felt-dim); font-weight: 700; overflow-wrap: anywhere; }
  .last-badge {
    display: inline-block;
    padding: 1px 7px;
    border-radius: var(--r-pill);
    background: var(--felt-turn);
    color: var(--card-black);
    font: 800 max(min(var(--text-floor), calc(0.74rem / var(--text-scale))), 0.74rem)/1.25 var(--font-display);
    white-space: nowrap;
  }
</style>
