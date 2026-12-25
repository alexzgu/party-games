<script lang="ts">
  import Face from '../../components/Face.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import CardFan from '../../components/cards/CardFan.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import type { Card } from '../../lib/cards/deck';
  import { back, route } from '../../lib/router.svelte';
  import { haptic } from '../../lib/haptics';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoPick } from './demo';
  import { needIn } from './bot';
  import { fault } from './moves';
  import { MIN_PLAYERS, NAME_MAX } from './logic';
  import { hostCmd, pass, phone, playCards, refusals } from './player.svelte';
  import { nameIn, selectionLine } from './labels';
  import DealResult from './DealResult.svelte';
  import HostStage from './HostStage.svelte';
  import Rules from './Rules.svelte';
  import Standings from './Standings.svelte';
  import MyTable from './MyTable.svelte';
  import { lingering } from './linger.svelte';
  import { cues } from './cues';
  import { hearTable } from '../../lib/cards/hear.svelte';
  import { cardSfx } from '../../lib/cards/sounds';
  import HostTools from '../../components/room/HostTools.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const linger = lingering();
  const v = $derived(fixed ? fixed === 'join' ? null : demo(fixed, true) : linger(phone.view));
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  const pid = $derived(fixed ? 'a' : phone.me?.pid ?? '');
  /** The room and player this phone is seated as ('' when it is not seated in a room). */
  const seat = $derived(fixed ? 'demo' : phone.me?.code && phone.me.joined && !phone.stopped ? `${phone.me.code}/${phone.me.pid}` : '');
  /**
   * The cards tapped in this seat's hand (any time, to plan ahead), and the turn (`at`) a play or
   * pass was sent on: shown at once, before the host answers. They belong to the seat, since a
   * turn counter starts again in a new room.
   */
  // svelte-ignore state_referenced_locally
  let choice = $state<{ seat: string; cards: Card[]; sent?: number }>({ seat: fixed ? 'demo' : '', cards: demoPick(fixed) });
  const me = $derived(v?.players.find((p) => p.pid === pid));
  const isHost = $derived(!fixed && phone.link === 'live' && !!v && !v.spectator && !!pid && v.hostPid === pid);
  const name = $derived(v ? nameIn(v) : () => '');
  const hand = $derived(v?.hand ?? []);
  const myTurn = $derived(!!v && v.phase === 'turn' && v.turn === pid && !!v.hand);
  /** The tapped cards still in the hand. */
  const picked = $derived(choice.seat === seat ? choice.cards.filter((c) => hand.includes(c)) : []);
  const sent = $derived(choice.seat === seat && !!v && choice.sent === v.at);
  const need = $derived(v ? needIn(v) : { table: null, first: null });
  const canPlay = $derived(myTurn && !sent && !v?.paused && fault(picked, need) === null);
  const canPass = $derived(myTurn && !sent && !v?.paused && !!v?.table);

  $effect(() => {
    if (fixed) return;
    const requested = code;
    untrack(() => {
      if (requested && phone.me?.code !== requested) phone.leave();
      if (phone.me?.joined) phone.rejoin();
    });
  });
  $effect(() => {
    if (fixed) return;
    const interval = setInterval(() => { now = Date.now(); }, 250);
    return () => clearInterval(interval);
  });
  // A move the host turned down (the turn had moved on, say): choose again.
  $effect(() => {
    if (refusals.count) untrack(() => { choice = { ...choice, sent: undefined }; });
  });
  // Not seated in that room any more (left, removed, the room closed, another room joined): the tapped cards go.
  $effect(() => {
    const now = seat;
    untrack(() => { if (choice.seat !== now) choice = { seat: now, cards: [] }; });
  });
  // A new deal: the cards tapped in the last one go, even one dealt again.
  let dealAt = 0;
  $effect(() => {
    const deal = v?.deal ?? 0;
    untrack(() => {
      if (!fixed && dealAt && deal && deal !== dealAt) choice = { seat: choice.seat, cards: [] };
      if (deal) dealAt = deal;
    });
  });
  hearTable(() => (fixed ? null : v), cues, () => (v?.spectator ? undefined : pid), true);
  // A buzz when this phone's turn starts.
  let turnAt = 0;
  $effect(() => {
    if (fixed || !v || !myTurn || v.at === turnAt) return;
    turnAt = v.at;
    untrack(() => haptic.correct());
  });
  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  function tap(card: Card) {
    if (!v || v.paused || sent) return;
    cardSfx.slide();
    choice = { seat, cards: picked.includes(card) ? picked.filter((c) => c !== card) : [...picked, card] };
  }
  function play() {
    if (!v || !canPlay) return;
    choice = { seat, cards: picked, sent: v.at };
    if (!fixed) playCards(v.at, picked);
  }
  function skip() {
    if (!v || !canPass) return;
    choice = { seat, cards: [], sent: v.at };
    if (!fixed) pass(v.at);
  }
  const line = $derived(sent ? 'Sent…' : myTurn ? selectionLine(picked, need) : picked.length ? selectionLine(picked, { table: null, first: null }) : 'Tap cards to pick them ahead');
</script>

{#snippet moveBar()}
  <div class="moves">
    <MoveButton icon="cards" sub={canPlay ? line : ''} onclick={play} disabled={!canPlay}>Play</MoveButton>
    <MoveButton kind="quiet" icon="hand" onclick={skip} disabled={!canPass} tip={v?.table ? 'Sits you out until this trick ends' : 'The player leading a trick cannot pass'}>Pass</MoveButton>
  </div>
{/snippet}

{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="big2" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else if v.spectator}
  <Screen title={gameName('big2')} onback={() => fixed ? back('/big2') : (leaving = true)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="spec-bar">
      <span>👀 Spectating · Room {phone.me?.code ?? ''}</span>
      <Button size="sm" variant="ghost" onclick={() => (leaving = true)}>Leave</Button>
    </div>
    {#if v.phase === 'lobby'}
      <h2>Waiting for the deal</h2>
      <p class="muted">You’re watching as a spectator. Cards will appear on this table screen once the game starts.</p>
      <LobbySeats players={v.players} />
    {:else}
      <HostStage {v} isController={false} />
    {/if}
  </Screen>
{:else}
  <Screen title={gameName('big2')} onback={() => fixed ? back('/big2') : (leaving = true)} actions={v.phase === 'turn' && v.hand ? moveBar : undefined}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      <div class="me">
        <p>{#if me}<b><Face name={me.name} />{me.name}</b><span>&nbsp;·&nbsp;</span>{/if}<span>{v.phase === 'lobby' ? `Room ${fixed ? 'BGTW' : phone.me?.code ?? ''}` : v.phase === 'over' ? 'Game over' : `Deal ${v.deal} of ${v.deals}${me ? ` · ${me.points} ${me.points === 1 ? 'pt' : 'pts'}` : ''}`}</span></p>
        {#if isHost && (v.phase === 'turn' || v.phase === 'result')}
          <HostTools folds>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')}>{v.paused ? 'Resume' : 'Pause'}</Button>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')}>{v.phase === 'turn' ? 'Play for them' : 'Next deal'}</Button>
          </HostTools>
        {/if}
        <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
      </div>
      {#if v.phase === 'lobby'}
        <h2>You’re in!</h2>
        <p class="muted">{isHost ? 'You’re the host — deal when everyone is ready.' : 'Waiting for the host to deal. Keep this screen open.'}</p>
        <LobbySeats players={v.players} />
        {#if isHost}
          <Button size="lg" disabled={v.players.length < MIN_PLAYERS} onclick={() => hostCmd('start')}>
            {v.players.length < MIN_PLAYERS ? `Need ${MIN_PLAYERS - v.players.length} more` : `Deal for ${v.players.length} players`}
          </Button>
        {/if}
      {:else if v.phase === 'over'}
        <Standings {v} you={pid} />
        {#if isHost}<Button size="lg" onclick={() => hostCmd('rematch')}>Play again</Button>{/if}
      {:else if v.phase === 'result'}
        <DealResult {v} {name} you={pid} />
        <p class="muted">The next deal starts in a moment.</p>
      {:else}
        <MyTable {v} {pid} />
        {#if v.hand}
          <p class="line">{canPlay ? 'Good to go!' : line}</p>
          <CardFan cards={hand} selected={picked} size="lg" onpick={sent ? undefined : tap} owner={pid} label="Your hand, {hand.length} cards" />
        {/if}
      {/if}
      <!-- While holding cards in play the back arrow leaves (after asking), so the hand stays in view. -->
      {#if !(v.phase === 'turn' && v.hand)}<Button variant="ghost" size="sm" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>{/if}
    </div>
    {#if v.paused}
      <PausedCard onresume={isHost ? () => hostCmd('pause') : undefined} />
    {/if}
  </Screen>
{/if}
{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && v.phase !== 'lobby' && v.phase !== 'over' ? 'Your cards are set aside and still pay whoever wins this deal. You can rejoin with the same code and keep your points.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/big2'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-2); padding-bottom: var(--s-2); }
  .me { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { flex: 1; display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .spec-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .spec-bar { color: var(--text-dim); font-weight: 700; }
  h2 { overflow-wrap: anywhere; }
  .line { text-align: center; font-weight: 700; color: var(--text-dim); }
  .moves { display: grid; grid-template-columns: 2fr 1fr; gap: var(--s-3); }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
</style>
