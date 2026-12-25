<script lang="ts">
  import Felt from '../../components/cards/Felt.svelte';
  import Rivals from '../../components/cards/Rivals.svelte';
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import { rivalWay } from '../../lib/cards/table';
  import Books from './Books.svelte';
  import { shortNames } from '../../lib/room/names';
  import { nameIn } from './labels';
  import Pond from './Pond.svelte';
  import type { View } from './view';

  // The table as a player sees it: the others along the far side, tapped to ask them on this
  // player's turn, the pool in the middle, and under it whose turn it is. On a phone, and on the
  // host's screen when the host plays (LocalPlay).
  let { v, pid, to, asking, onpick }: { v: View; pid: string; to?: string; asking: boolean; onpick: (pid: string) => void } = $props();
  const name = $derived(nameIn(v));
  const short = $derived(shortNames(v.players));
  const me = $derived(v.players.find((p) => p.pid === pid));
  const myTurn = $derived(v.phase === 'turn' && v.turn === pid && !!v.hand);
  const others = $derived.by(() => {
    const at = v.players.findIndex((p) => p.pid === pid);
    return [...v.players.slice(at + 1), ...v.players.slice(0, Math.max(0, at))].filter((p) => !p.out && !p.watching);
  });
  const way = (by: string) => rivalWay(by === pid ? -1 : others.findIndex((p) => p.pid === by), others.length);
</script>

<div class="my">
  <Felt game="fish" glow={myTurn}>
    <Rivals players={others} label={myTurn ? 'Ask a player' : 'The other players'}>
      {#snippet seat(p)}
        <SeatChip name={p.name} short={short.get(p.pid)} color={v.players.indexOf(p)} cards={p.cards} turn={v.turn === p.pid} picked={to === p.pid}
          onpick={myTurn ? () => onpick(p.pid) : undefined} disabled={!p.cards || asking}>
          {#snippet extra()}{#if p.books.length}<Books books={p.books} size="sm" />{/if}{/snippet}
        </SeatChip>
      {/snippet}
    </Rivals>
    <Pond {v} {name} {way} />
    <div class="turn" role="status">
      {#if me?.watching}<p>You’re watching: you’ll be dealt in at the next deal.</p>
      {:else if myTurn}<h2 class="pop-in">Your turn!</h2><p>{asking ? 'Asking…' : 'Tap a card below, then a player.'}</p>
      {:else if v.phase === 'turn' && v.turn}<p>{name(v.turn)} is asking…</p>{/if}
    </div>
  </Felt>
</div>

<style>
  .my { display: grid; min-height: clamp(210px, 42dvh, 400px); }
  .turn { min-height: 2.6rem; display: grid; place-items: center; align-content: center; text-align: center; }
  @media (max-height: 640px) { .my { min-height: 0 !important; } .turn { min-height: 0; } h2 { font-size: 1.1rem !important; } p { font-size: 0.85rem; } }
  h2 { margin: 0; color: var(--felt-turn); font-size: 1.4rem; line-height: 1.2; }
  p { margin: 0; color: var(--felt-dim); font-weight: 700; overflow-wrap: anywhere; }
</style>
