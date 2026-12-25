<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import CardFan from '../../components/cards/CardFan.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, rankOf, rankPlural, type Card, type Rank } from '../../lib/cards/deck';
  import { haptic } from '../../lib/haptics';
  import { sfx } from '../../lib/sound';
  import { nameIn, nextLine, said } from './labels';
  import Books from './Books.svelte';
  import Standings from './Standings.svelte';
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
    untrack(() => { haptic.correct(); sfx.go(); });
  });

  function choose(patch: { rank?: Rank; to?: string }) {
    if (v.paused || !myTurn || asking) return;
    sfx.tap();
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
      {#if me}<b><Face name={me.name} />{me.name}</b>{#if v.hostPid === pid}<span class="badge">Host</span>{/if}{' · '}{/if}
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
    <div class="status" role="status">
      {#if me?.watching}<p class="muted">You’re watching: you’ll be dealt in at the next deal.</p>{/if}
      {#if v.phase === 'show' && v.shown}
        {#each v.shown as e (e.n)}<p class="said">{said(e, name)}</p>{/each}
        {#if nextLine(v, name)}<p class="muted">{nextLine(v, name)}</p>{/if}
      {:else if myTurn}
        <h2 class="you">Your turn!</h2>
        <p class="muted">{asking ? 'Asking…' : 'Tap a card to ask for its rank, then a player.'}</p>
      {:else if v.turn}
        <h2>{name(v.turn)} is asking…</h2>
      {/if}
    </div>
    {#if v.drew !== undefined}
      <p class="drew"><PlayingCard card={v.drew} size="sm" named={false} /> You drew the {cardName(v.drew)}.</p>
    {/if}
    {#if v.hand}
      {#if hand.length}
        <CardFan cards={hand} selected={picked} onpick={myTurn && !asking ? tapCard : undefined} label="Your hand, {hand.length} cards" />
      {:else}<p class="muted">No cards in your hand. On your turn you draw one from the pool.</p>{/if}
    {/if}
    {#if myTurn}
      <div class="targets" role="group" aria-label="Ask a player">
        {#each targets as p (p.pid)}
          <button aria-pressed={mine?.to === p.pid} disabled={!p.cards || asking} onclick={() => choose({ to: p.pid })}>
            <b><Face name={p.name} />{p.name}</b><span>{p.cards ? `${p.cards} ${p.cards === 1 ? 'card' : 'cards'}` : 'No cards'}</span>
          </button>
        {/each}
      </div>
      <Button size="lg" onclick={send} disabled={!mine?.rank || !mine.to || asking || v.paused}>{askLabel}</Button>
    {/if}
    {#if me && !me.watching}<div class="books"><span>Your books</span><Books books={me.books} /></div>{/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  .badge { font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; padding: 2px 6px; border-radius: var(--r-pill); background: color-mix(in srgb, var(--accent) 22%, var(--surface)); color: var(--accent); }
  h2 { overflow-wrap: anywhere; }
  .status { display: grid; gap: var(--s-1); }
  .you { color: var(--accent); }
  .said { font: 700 1.1rem / 1.3 var(--font-display); overflow-wrap: anywhere; }
  .drew { display: flex; align-items: center; gap: var(--s-2); font-weight: 600; }
  .targets { display: grid; gap: var(--s-2); grid-template-columns: repeat(auto-fill, minmax(min(100%, 140px), 1fr)); }
  .targets button { display: grid; gap: 2px; min-height: var(--tap-min); padding: var(--s-2) var(--s-3); text-align: left; border: 2px solid var(--line-strong); border-radius: var(--r-md); background: var(--surface); color: var(--text); }
  .targets button b { overflow-wrap: anywhere; line-height: 1.2; }
  .targets button span { color: var(--text-dim); font-size: 0.85rem; }
  .targets button[aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .targets button:disabled { opacity: 0.45; }
  .books { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; color: var(--text-dim); font-weight: 600; }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-2); }
</style>
