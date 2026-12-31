<script lang="ts">
  import { untrack } from 'svelte';
  import Face from '../../components/Face.svelte';
  import Moments from '../../components/room/Moments.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import MoveButton from '../../components/cards/MoveButton.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import type { Suit } from '../../lib/cards/deck';
  import { back, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { hearTable } from '../../lib/cards/hear.svelte';
  import { cardSfx } from '../../lib/cards/sounds';
  import { unlockAudio } from '../../lib/sound';
  import { demo } from './demo';
  import { fault, isWild } from './moves';
  import { MIN_PLAYERS, NAME_MAX } from './logic';
  import { drawCard, hostCmd, passTurn, phone, playCard, refusals } from './player.svelte';
  import { nameIn, selectionLine, targetLabel } from './labels';
  import { lingering } from './linger.svelte';
  import { cues } from './cues';
  import DealResult from './DealResult.svelte';
  import HostStage from './HostStage.svelte';
  import Rules from './Rules.svelte';
  import Standings from './Standings.svelte';
  import MyTable from './MyTable.svelte';
  import HandFan from './HandFan.svelte';
  import SuitPicker from './SuitPicker.svelte';

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const linger = lingering();
  const v = $derived(fixed ? (fixed === 'join' ? null : demo(fixed, true)) : linger(phone.view, phone.me?.pid));
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  const pid = $derived(fixed ? 'a' : phone.me?.pid ?? '');
  const seat = $derived(fixed ? 'demo' : phone.me?.code && phone.me.joined && !phone.stopped ? `${phone.me.code}/${phone.me.pid}` : '');

  // svelte-ignore state_referenced_locally
  let choice = $state<{ seat: string; index: number | null; suit: Suit | null; sent?: number }>({ seat: fixed ? 'demo' : '', index: null, suit: null });

  const me = $derived(v?.players.find((p) => p.pid === pid));
  const isHost = $derived(!fixed && phone.link === 'live' && !!v && !v.spectator && !!pid && v.hostPid === pid);
  const name = $derived(v ? nameIn(v) : () => '');
  const hand = $derived(v?.hand ?? []);
  const myTurn = $derived(!!v && v.phase === 'turn' && v.turn === pid && !!v.hand);
  const pickedIndex = $derived(
    choice.seat === seat && choice.index !== null && choice.index >= 0 && choice.index < hand.length ? choice.index : null,
  );
  const pickedCard = $derived(pickedIndex !== null ? hand[pickedIndex] : null);
  const needSuit = $derived(pickedCard !== null && isWild(pickedCard) && hand.length > 1 && (v?.pendingDraw ?? 0) === 0);
  const chosenSuit = $derived(needSuit ? choice.suit ?? undefined : undefined);
  const sent = $derived(choice.seat === seat && !!v && choice.sent === v.at);

  const canPlay = $derived(
    myTurn &&
      !sent &&
      !v?.paused &&
      v?.top !== undefined &&
      v?.suit !== undefined &&
      fault(pickedCard, chosenSuit, v.top, v.suit, v.pendingDraw, v.specials, hand.length === 1) === null,
  );
  const canDraw = $derived(myTurn && !sent && !v?.paused && !v?.drew);
  const canPass = $derived(myTurn && !sent && !v?.paused && !!v?.drew);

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

  $effect(() => {
    if (refusals.count) untrack(() => { choice = { ...choice, sent: undefined }; });
  });

  $effect(() => {
    const cur = seat;
    untrack(() => { if (choice.seat !== cur) choice = { seat: cur, index: null, suit: null }; });
  });

  let dealAt = 0;
  $effect(() => {
    const deal = v?.deal ?? 0;
    untrack(() => {
      if (!fixed && dealAt && deal && deal !== dealAt) choice = { seat: choice.seat, index: null, suit: null };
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

  let drawnAt = 0;
  $effect(() => {
    if (myTurn && v?.drew && v.drawnCard !== undefined && v.at !== drawnAt) {
      drawnAt = v.at;
      const drawn = v.drawnCard;
      untrack(() => {
        const idx = hand.indexOf(drawn);
        if (idx >= 0) choice = { seat, index: idx, suit: null };
      });
    }
  });

  hearTable(() => (fixed ? null : v), cues, () => (v?.spectator ? undefined : pid), true);

  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  function tap(index: number) {
    if (!v || v.paused || sent) return;
    unlockAudio();
    cardSfx.slide();
    if (pickedIndex === index) {
      choice = { seat, index: null, suit: null };
    } else {
      choice = { seat, index, suit: null };
    }
  }

  function pickSuit(suit: Suit) {
    if (!v || v.paused || sent) return;
    choice = { ...choice, seat, suit };
    if (
      myTurn &&
      pickedCard !== null &&
      v.top !== undefined &&
      v.suit !== undefined &&
      fault(pickedCard, suit, v.top, v.suit, v.pendingDraw, v.specials, hand.length === 1) === null
    ) {
      unlockAudio();
      choice = { seat, index: null, suit: null, sent: v.at };
      if (!fixed) playCard(v.at, pickedCard, suit);
    }
  }

  function play() {
    if (!v || !canPlay || pickedCard === null) return;
    unlockAudio();
    choice = { seat, index: null, suit: null, sent: v.at };
    if (!fixed) playCard(v.at, pickedCard, chosenSuit);
  }

  function draw() {
    if (!v || !canDraw) return;
    unlockAudio();
    choice = { seat, index: null, suit: null, sent: v.at };
    if (!fixed) drawCard(v.at);
  }

  function pass() {
    if (!v || !canPass) return;
    unlockAudio();
    choice = { seat, index: null, suit: null, sent: v.at };
    if (!fixed) passTurn(v.at);
  }

  const line = $derived(v ? selectionLine(pickedCard, chosenSuit, v, myTurn, sent) : '');
  const secondaryLabel = $derived(v?.drew ? 'Pass' : (v?.pendingDraw ?? 0) > 0 ? `Draw ${v!.pendingDraw}` : 'Draw');
  const secondaryTip = $derived(
    v?.drew
      ? 'Keep the card you drew and end your turn'
      : (v?.pendingDraw ?? 0) > 0
        ? `Take the +${v!.pendingDraw} penalty cards and end your turn`
        : 'Draw 1 card from the stock pile',
  );
</script>

{#snippet moveBar()}
  <div class="moves">
    <MoveButton icon="cards" sub={canPlay ? line : ''} onclick={play} disabled={!canPlay} tip="Play the selected card onto the discard pile">
      Play
    </MoveButton>
    <MoveButton
      kind="quiet"
      icon={v?.drew ? 'hand' : 'cards'}
      onclick={v?.drew ? pass : draw}
      disabled={v?.drew ? !canPass : !canDraw}
      tip={secondaryTip}
    >
      {secondaryLabel}
    </MoveButton>
  </div>
{/snippet}

{#if !fixed}<SeatWait link={phone} />{/if}
{#if !fixed}
  <Moments mine={v && me && !v.spectator ? { seat, step: v.at, need: myTurn, score: me.points } : null} />
{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="eights" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else if v.spectator}
  <Screen title={gameName('eights')} onback={() => (fixed ? back('/eights') : (leaving = true))}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="spec-bar">
      <span>👀 Spectating · Room {phone.me?.code ?? ''}</span>
      <Button size="sm" variant="ghost" onclick={() => (leaving = true)} tip="Stop spectating and leave this room">Leave</Button>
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
  <Screen title={gameName('eights')} onback={() => (fixed ? back('/eights') : (leaving = true))} actions={v.phase === 'turn' && v.hand ? moveBar : undefined}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      <div class="me">
        <p>
          {#if me}<b><Face name={me.name} />{me.name}</b><span>&nbsp;·&nbsp;</span>{/if}
          <span>
            {v.phase === 'lobby'
              ? `Room ${fixed ? 'LAST' : phone.me?.code ?? ''}`
              : v.phase === 'over'
                ? 'Game over'
                : `Deal ${v.deal} · ${targetLabel(v.target)}${me ? ` · ${me.points} ${me.points === 1 ? 'pt' : 'pts'}` : ''}`}
          </span>
        </p>
        {#if isHost && (v.phase === 'turn' || v.phase === 'result')}
          <HostTools folds>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')} tip={v.paused ? 'Starts the clock again on every phone' : 'Stops the clock on every phone'}>
              {v.paused ? 'Resume' : 'Pause'}
            </Button>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')} tip={v.phase === 'turn' ? 'Takes a turn for the player whose turn it is' : 'Deals the next hand right away'}>
              {v.phase === 'turn' ? 'Play for them' : 'Next deal'}
            </Button>
          </HostTools>
        {/if}
        <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
      </div>

      {#if v.phase === 'lobby'}
        <h2>You’re in!</h2>
        <p class="muted">{isHost ? 'You’re the host — deal when everyone is ready.' : 'Waiting for the host to deal. Keep this screen open.'}</p>
        <LobbySeats players={v.players} />
        {#if isHost}
          <Button size="lg" disabled={v.players.length < MIN_PLAYERS} onclick={() => hostCmd('start')} tip="Starts the game and deals cards to everyone">
            {v.players.length < MIN_PLAYERS ? `Need ${MIN_PLAYERS - v.players.length} more` : `Deal for ${v.players.length} players`}
          </Button>
        {/if}
      {:else if v.phase === 'over'}
        <Standings {v} you={pid} />
        {#if isHost}
          <Button size="lg" onclick={() => hostCmd('rematch')} tip="Returns everyone to the lobby for a new game">Play again</Button>
        {/if}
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
        {/if}
      {/if}

      {#if !(v.phase === 'turn' && v.hand)}
        <Button variant="ghost" size="sm" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>
      {/if}
    </div>
    {#if v.paused}
      <PausedCard onresume={isHost ? () => hostCmd('pause') : undefined} />
    {/if}
  </Screen>
{/if}

{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>
      {v && v.phase !== 'lobby' && v.phase !== 'over'
        ? 'Your cards are set aside and still score for whoever wins this deal. You can rejoin with the same code and keep your points.'
        : 'You can rejoin with the same code.'}
    </p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/eights'); }} tip="Confirm leaving this room">Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)} tip="Stay in the room">Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-2); padding-bottom: var(--s-2); }
  .me { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { flex: 1; display: flex; align-items: center; gap: 4px; min-width: 0; white-space: nowrap; overflow: hidden; }
  .me b { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--accent); font-family: var(--font-display); }
  .spec-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; color: var(--text-dim); font-weight: 700; }
  h2 { overflow-wrap: anywhere; }
  .line { text-align: center; font-weight: 700; color: var(--text-dim); }
  .moves { display: grid; grid-template-columns: 2fr 1fr; gap: var(--s-3); }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
</style>
