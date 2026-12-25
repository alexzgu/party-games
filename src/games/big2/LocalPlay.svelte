<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import CardFan from '../../components/cards/CardFan.svelte';
  import type { Card } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { needIn } from './bot';
  import { fault } from './moves';
  import { nameIn, selectionLine } from './labels';
  import DealResult from './DealResult.svelte';
  import Standings from './Standings.svelte';
  import MyTable from './MyTable.svelte';
  import { cardSfx } from '../../lib/cards/sounds';
  import type { View } from './view';

  // In-process player view for the room creator when they are playing on the host device.
  let { v, pid, remaining, refusals, onplay, onpass, onagain, onclose }: {
    v: View;
    pid: string;
    remaining: number | null;
    refusals: number;
    onplay: (at: number, cards: readonly Card[]) => void;
    onpass: (at: number) => void;
    onagain: () => void;
    onclose: () => void;
  } = $props();

  let choice = $state<{ cards: Card[]; sent?: number }>({ cards: [] });
  const me = $derived(v.players.find((p) => p.pid === pid));
  const name = $derived(nameIn(v));
  const hand = $derived(v.hand ?? []);
  const myTurn = $derived(v.phase === 'turn' && v.turn === pid && !!v.hand);
  const picked = $derived(choice.cards.filter((c) => hand.includes(c)));
  const sent = $derived(choice.sent === v.at);
  const need = $derived(needIn(v));
  const canPlay = $derived(myTurn && !sent && !v.paused && fault(picked, need) === null);
  const canPass = $derived(myTurn && !sent && !v.paused && !!v.table);

  $effect(() => {
    if (refusals) untrack(() => { choice = { ...choice, sent: undefined }; });
  });

  let dealAt = 0;
  $effect(() => {
    const deal = v.deal;
    untrack(() => {
      if (dealAt && deal && deal !== dealAt) choice = { cards: [] };
      if (deal) dealAt = deal;
    });
  });

  let turnAt = 0;
  $effect(() => {
    if (!myTurn || v.at === turnAt) return;
    turnAt = v.at;
    untrack(() => haptic.correct());
  });

  function tap(card: Card) {
    if (v.paused || sent) return;
    cardSfx.slide();
    choice = { cards: picked.includes(card) ? picked.filter((c) => c !== card) : [...picked, card] };
  }

  function play() {
    if (!canPlay) return;
    choice = { cards: picked, sent: v.at };
    onplay(v.at, picked);
  }

  function pass() {
    if (!canPass) return;
    choice = { cards: [], sent: v.at };
    onpass(v.at);
  }

  const line = $derived(sent ? 'Sent…' : myTurn ? selectionLine(picked, need) : picked.length ? selectionLine(picked, { table: null, first: null }) : 'Tap cards to pick them ahead');
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}<b><Face name={me.name} />{me.name}</b><span>&nbsp;·&nbsp;</span>{/if}
      <span>{v.phase === 'over' ? 'Game over' : `Deal ${v.deal} of ${v.deals}${me ? ` · ${me.points} ${me.points === 1 ? 'pt' : 'pts'}` : ''}`}</span>
    </p>
    <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
  </div>

  {#if v.phase === 'over'}
    <Standings {v} you={pid} />
    <div class="end">
      <Button size="lg" onclick={onagain}>Play again</Button>
      <Button variant="ghost" onclick={onclose}>Close room</Button>
    </div>
  {:else if v.phase === 'result'}
    <DealResult {v} {name} you={pid} />
    <p class="muted">The next deal starts in a moment.</p>
  {:else}
    <MyTable {v} {pid} />
    {#if v.hand}
      <p class="line">{canPlay ? 'Good to go!' : line}</p>
      <CardFan cards={hand} selected={picked} size="lg" onpick={sent ? undefined : tap} owner={pid} label="Your hand, {hand.length} cards" />
      <div class="moves">
        <MoveButton icon="cards" sub={canPlay ? line : ''} onclick={play} disabled={!canPlay}>Play</MoveButton>
        <MoveButton kind="quiet" icon="hand" onclick={pass} disabled={!canPass} tip={v.table ? 'Sits you out until this trick ends' : 'The player leading a trick cannot pass'}>Pass</MoveButton>
      </div>
    {/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-2); padding-bottom: var(--s-3); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .line { text-align: center; font-weight: 700; color: var(--text-dim); }
  .moves { display: grid; grid-template-columns: 2fr 1fr; gap: var(--s-3); position: sticky; bottom: 0; z-index: 2; padding: var(--s-2) 0 calc(var(--safe-bottom) + var(--s-2)); background: linear-gradient(transparent, var(--bg) var(--s-3)); }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
