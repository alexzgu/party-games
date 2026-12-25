<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import CardFan from '../../components/cards/CardFan.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, rankOf, rankPlural, type Card, type Rank } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { cameFrom, nameIn } from './labels';
  import Books from './Books.svelte';
  import MyTable from './MyTable.svelte';
  import Standings from './Standings.svelte';
  import { cardSfx } from '../../lib/cards/sounds';
  import type { View } from './view';

  // In-process player view for the room creator when playing Go Fish on the host device.
  let { v, pid, remaining, refusals, onask, onagain, onclose }: {
    v: View;
    pid: string;
    remaining: number | null;
    refusals: number;
    onask: (at: number, to: string, rank: Rank) => void;
    onagain: () => void;
    onclose: () => void;
  } = $props();

  let choice = $state<{ at: number; rank?: Rank; to?: string; sent?: boolean } | null>(null);
  const me = $derived(v.players.find((p) => p.pid === pid));
  const name = $derived(nameIn(v));
  const hand = $derived(v.hand ?? []);
  const myTurn = $derived(v.phase === 'turn' && v.turn === pid && !!v.hand);
  const targets = $derived(v.players.filter((p) => p.pid !== pid && !p.out && !p.watching));
  const mine = $derived.by(() => {
    if (!choice || choice.at !== v.at) return null;
    const rank = choice.rank && hand.some((c) => rankOf(c) === choice!.rank) ? choice.rank : undefined;
    const to = choice.to && targets.some((p) => p.pid === choice!.to && p.cards > 0) ? choice.to : undefined;
    return { ...choice, rank, to };
  });
  const asking = $derived(!!mine?.sent);
  const picked = $derived(mine?.rank ? hand.filter((c) => rankOf(c) === mine.rank) : []);

  $effect(() => {
    if (refusals) untrack(() => { if (choice) choice = { ...choice, sent: false }; });
  });

  let turnAt = 0;
  $effect(() => {
    if (!myTurn || v.at === turnAt) return;
    turnAt = v.at;
    untrack(() => haptic.correct());
  });

  function choose(patch: { rank?: Rank; to?: string }) {
    if (v.paused || !myTurn || asking) return;
    cardSfx.slide();
    choice = { ...(mine ?? { at: v.at }), ...patch };
  }

  const tapCard = (card: Card) => choose({ rank: rankOf(card) });

  function send() {
    if (!mine?.rank || !mine.to || asking || !myTurn) return;
    choice = { ...mine, sent: true };
    onask(v.at, mine.to, mine.rank);
  }

  const askLabel = $derived(asking ? 'Asking…' : mine?.rank && mine.to ? `Ask ${name(mine.to)} for ${rankPlural(mine.rank)}` : mine?.rank ? 'Now tap a player' : 'Tap a card first');
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}<b><Face name={me.name} />{me.name}</b>{' · '}{/if}
      {v.phase === 'over' ? 'Game over' : `Pool ${v.pool}`}
    </p>
    <Timer left={remaining} total={v.total} paused={v.paused} size={46} />
  </div>

  {#if v.phase === 'over'}
    <Standings {v} you={pid} />
    <div class="end">
      <Button size="lg" onclick={onagain}>Play again</Button>
      <Button variant="ghost" onclick={onclose}>Close room</Button>
    </div>
  {:else}
    <MyTable {v} {pid} to={mine?.to} {asking} onpick={(to) => choose({ to })} />
    {#if v.drew !== undefined}
      <p class="drew"><PlayingCard card={v.drew} size="sm" named={false} /> You drew the {cardName(v.drew)}.</p>
    {/if}
    {#if v.hand}
      {#if hand.length}
        <CardFan cards={hand} selected={picked} onpick={myTurn && !asking ? tapCard : undefined} owner={pid} origin={cameFrom(v, pid)} label="Your hand, {hand.length} cards" />
      {:else}<p class="muted">No cards in your hand. On your turn you draw one from the pool.</p>{/if}
    {/if}
    {#if myTurn}
      <MoveButton icon="ask" onclick={send} disabled={!mine?.rank || !mine.to || asking || v.paused}>{askLabel}</MoveButton>
    {/if}
    {#if me && !me.watching}<div class="books"><span>Your books</span><Books books={me.books} /></div>{/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  .drew { display: flex; align-items: center; gap: var(--s-2); font-weight: 600; }
  .books { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; color: var(--text-dim); font-weight: 600; }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-2); }
</style>
