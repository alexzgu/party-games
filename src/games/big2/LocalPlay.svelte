<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardFan from '../../components/cards/CardFan.svelte';
  import type { Card } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { sfx } from '../../lib/sound';
  import { needIn } from './bot';
  import { fault } from './moves';
  import { nameIn, selectionLine } from './labels';
  import DealResult from './DealResult.svelte';
  import Standings from './Standings.svelte';
  import TablePlay from './TablePlay.svelte';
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
  const firstName = (n: string) => n.split(' ').find((w) => /[\p{L}\p{N}]/u.test(w)) ?? n;
  const others = $derived(v.players.filter((p) => p.pid !== pid && !p.out && !p.watching));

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
    untrack(() => { haptic.correct(); sfx.go(); });
  });

  function tap(card: Card) {
    if (v.paused || sent) return;
    sfx.tap();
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
      {#if me}<b><Face name={me.name} />{me.name}</b>{#if v.hostPid === pid}<span class="badge">Host</span>{/if}<span>&nbsp;·&nbsp;</span>{/if}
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
    <div class="status" role="status">
      {#if me?.watching}<p class="muted">You’re watching: you’ll be dealt in at the next {me.watching}.</p>{/if}
      {#if myTurn}<h2 class="you">Your turn!</h2>
      {:else if v.turn}<p class="said">{name(v.turn)} is playing…</p>{/if}
    </div>
    {#if others.length}
      <p class="others">{#each others as p, i (p.pid)}{i ? ' · ' : ''}<span title={p.name}>{firstName(p.name)} {p.cards}{p.passed ? ' (passed)' : ''}</span>{/each}</p>
    {/if}
    <TablePlay {v} {name} size="md" />
    {#if v.hand}
      <p class="line" class:ok={canPlay}>{line}</p>
      <CardFan cards={hand} selected={picked} size="lg" onpick={sent ? undefined : tap} label="Your hand, {hand.length} cards" />
      <div class="moves">
        <Button size="lg" onclick={play} disabled={!canPlay}>Play</Button>
        <Button size="lg" variant="secondary" onclick={pass} disabled={!canPass} tip={v.table ? 'Sits you out until this trick ends' : 'The player leading a trick cannot pass'}>Pass</Button>
      </div>
    {/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-2); padding-bottom: var(--s-3); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .badge { font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 2px 6px; border-radius: var(--r-pill); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); color: var(--accent); }
  .status { display: grid; gap: var(--s-1); }
  .you { color: var(--accent); }
  .said { font: 700 1.05rem / 1.3 var(--font-display); overflow-wrap: anywhere; }
  .others { color: var(--text-dim); font-size: 0.88rem; overflow-wrap: anywhere; }
  .line { text-align: center; font-weight: 700; color: var(--text-dim); }
  .line.ok { color: var(--accent); }
  .moves { display: grid; grid-template-columns: 2fr 1fr; gap: var(--s-2); margin-top: var(--s-2); }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
