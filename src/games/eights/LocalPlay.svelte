<script lang="ts">
  import { untrack } from 'svelte';
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import type { Card, Suit } from '../../lib/cards/deck';
  import { cardSfx } from '../../lib/cards/sounds';
  import { unlockAudio } from '../../lib/sound';
  import { fault, isWild } from './moves';
  import { nameIn, selectionLine, targetLabel } from './labels';
  import DealResult from './DealResult.svelte';
  import Standings from './Standings.svelte';
  import MyTable from './MyTable.svelte';
  import HandFan from './HandFan.svelte';
  import SuitPicker from './SuitPicker.svelte';
  import type { View } from './view';

  // In-process player view for the host when playing on the host device.
  let { v, pid, remaining, refusals, onplay, ondraw, onpass, onagain, onclose }: {
    v: View;
    pid: string;
    remaining: number | null;
    refusals: number;
    onplay: (at: number, card: Card, suit?: Suit) => void;
    ondraw: (at: number) => void;
    onpass: (at: number) => void;
    onagain: () => void;
    onclose: () => void;
  } = $props();

  let choice = $state<{ index: number | null; suit: Suit | null; sent?: number }>({ index: null, suit: null });

  const me = $derived(v.players.find((p) => p.pid === pid));
  const name = $derived(nameIn(v));
  const hand = $derived(v.hand ?? []);
  const myTurn = $derived(v.phase === 'turn' && v.turn === pid && !!v.hand);
  const pickedIndex = $derived(choice.index !== null && choice.index >= 0 && choice.index < hand.length ? choice.index : null);
  const pickedCard = $derived(pickedIndex !== null ? hand[pickedIndex] : null);
  const needSuit = $derived(pickedCard !== null && isWild(pickedCard) && hand.length > 1 && v.pendingDraw === 0);
  const chosenSuit = $derived(needSuit ? choice.suit ?? undefined : undefined);
  const sent = $derived(choice.sent === v.at);

  const canPlay = $derived(
    myTurn &&
      !sent &&
      !v.paused &&
      v.top !== undefined &&
      v.suit !== undefined &&
      fault(pickedCard, chosenSuit, v.top, v.suit, v.pendingDraw, v.specials, hand.length === 1) === null,
  );
  const canDraw = $derived(myTurn && !sent && !v.paused && !v.drew);
  const canPass = $derived(myTurn && !sent && !v.paused && !!v.drew);

  $effect(() => {
    if (refusals) untrack(() => { choice = { ...choice, sent: undefined }; });
  });

  // Reset selection on a new deal or after our own turn finishes.
  let dealAt = 0;
  $effect(() => {
    const deal = v.deal;
    untrack(() => {
      if (dealAt && deal && deal !== dealAt) choice = { index: null, suit: null };
      if (deal) dealAt = deal;
    });
  });

  let lastHand = '';
  $effect(() => {
    const sig = hand.join(',');
    untrack(() => {
      if (lastHand && sig !== lastHand) choice = { ...choice, index: null, suit: null };
      lastHand = sig;
    });
  });

  // When we draw a playable card, auto-highlight it so playing it is one tap away.
  let drawnAt = 0;
  $effect(() => {
    if (myTurn && v.drew && v.drawnCard !== undefined && v.at !== drawnAt) {
      drawnAt = v.at;
      const drawn = v.drawnCard;
      untrack(() => {
        const idx = hand.indexOf(drawn);
        if (idx >= 0) choice = { index: idx, suit: null };
      });
    }
  });

  function tap(index: number) {
    if (v.paused || sent) return;
    unlockAudio();
    cardSfx.slide();
    if (pickedIndex === index) {
      choice = { index: null, suit: null };
    } else {
      choice = { index, suit: null };
    }
  }

  function pickSuit(suit: Suit) {
    if (v.paused || sent) return;
    choice = { ...choice, suit };
    if (
      myTurn &&
      pickedCard !== null &&
      v.top !== undefined &&
      v.suit !== undefined &&
      fault(pickedCard, suit, v.top, v.suit, v.pendingDraw, v.specials, hand.length === 1) === null
    ) {
      unlockAudio();
      choice = { index: null, suit: null, sent: v.at };
      onplay(v.at, pickedCard, suit);
    }
  }

  function play() {
    if (!canPlay || pickedCard === null) return;
    unlockAudio();
    choice = { index: null, suit: null, sent: v.at };
    onplay(v.at, pickedCard, chosenSuit);
  }

  function draw() {
    if (!canDraw) return;
    unlockAudio();
    choice = { index: null, suit: null, sent: v.at };
    ondraw(v.at);
  }

  function pass() {
    if (!canPass) return;
    unlockAudio();
    choice = { index: null, suit: null, sent: v.at };
    onpass(v.at);
  }

  const line = $derived(selectionLine(pickedCard, chosenSuit, v, myTurn, sent));
  const secondaryLabel = $derived(v.drew ? 'Pass' : v.pendingDraw > 0 ? `Draw ${v.pendingDraw}` : 'Draw');
  const secondaryTip = $derived(
    v.drew
      ? 'Keep the card you drew and end your turn'
      : v.pendingDraw > 0
        ? `Take the +${v.pendingDraw} penalty cards and end your turn`
        : 'Draw 1 card from the stock pile',
  );
</script>

<main class="play" inert={v.paused}>
  <div class="me">
    <p>
      {#if me}<b><Face name={me.name} />{me.name}</b><span>&nbsp;·&nbsp;</span>{/if}
      <span>
        {v.phase === 'over'
          ? 'Game over'
          : `Deal ${v.deal} · ${targetLabel(v.target)}${me ? ` · ${me.points} ${me.points === 1 ? 'pt' : 'pts'}` : ''}`}
      </span>
    </p>
    <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
  </div>

  {#if v.phase === 'over'}
    <Standings {v} you={pid} />
    <div class="end">
      <Button size="lg" onclick={onagain} tip="Back to the lobby with the same players for a fresh game">Play again</Button>
      <Button variant="ghost" onclick={onclose} tip="Closes the room and sends everyone back to the start">Close room</Button>
    </div>
  {:else if v.phase === 'result'}
    <DealResult {v} {name} you={pid} />
    <p class="muted">The next deal starts in a moment.</p>
  {:else}
    <MyTable {v} {pid} />
    {#if v.hand}
      <p class="line">{line}</p>
      {#if needSuit}
        <SuitPicker value={choice.suit} disabled={sent || v.paused} autoPlay={myTurn} onpick={pickSuit} />
      {/if}
      <HandFan
        cards={hand}
        selectedIndex={pickedIndex}
        size="lg"
        onpick={sent ? undefined : tap}
        owner={pid}
        origin={(c) => (v.drawnCard === c ? 'stock' : undefined)}
        label="Your hand, {hand.length} {hand.length === 1 ? 'card' : 'cards'}"
      />
      <div class="moves">
        <MoveButton icon="cards" sub={canPlay ? line : ''} onclick={play} disabled={!canPlay} tip="Play the selected card onto the discard pile">
          Play
        </MoveButton>
        <MoveButton
          kind="quiet"
          icon={v.drew ? 'hand' : 'cards'}
          onclick={v.drew ? pass : draw}
          disabled={v.drew ? !canPass : !canDraw}
          tip={secondaryTip}
        >
          {secondaryLabel}
        </MoveButton>
      </div>
    {/if}
  {/if}
</main>

<style>
  .play { width: min(100%, 640px); margin: 0 auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-2); padding-bottom: var(--s-3); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; overflow: hidden; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .line { text-align: center; font-weight: 700; color: var(--text-dim); }
  .moves { display: grid; grid-template-columns: 2fr 1fr; gap: var(--s-3); position: sticky; bottom: 0; z-index: 2; padding: var(--s-2) 0 calc(var(--safe-bottom) + var(--s-2)); background: linear-gradient(transparent, var(--bg) var(--s-3)); }
  .end { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
