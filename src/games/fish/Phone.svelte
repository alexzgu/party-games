<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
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
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, rankOf, rankPlural, type Card, type Rank } from '../../lib/cards/deck';
  import { back, route } from '../../lib/router.svelte';
  import { haptic } from '../../lib/haptics';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoPick } from './demo';
  import { ask, hostCmd, phone, refusals } from './player.svelte';
  import { cameFrom, nameIn } from './labels';
  import Books from './Books.svelte';
  import HostStage from './HostStage.svelte';
  import { cues } from './cues';
  import { hearTable } from '../../lib/cards/hear.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import { MIN_PLAYERS, NAME_MAX } from './logic';
  import Rules from './Rules.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import MyTable from './MyTable.svelte';
  import Standings from './Standings.svelte';
  import { cardSfx } from '../../lib/cards/sounds';

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived(fixed ? fixed === 'join' ? null : demo(fixed, true) : phone.view);
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  const pid = $derived(fixed ? 'a' : phone.me?.pid ?? '');
  /** The room and player this phone is seated as ('' when it is not seated in a room). */
  const seat = $derived(fixed ? 'demo' : phone.me?.code && phone.me.joined && !phone.stopped ? `${phone.me.code}/${phone.me.pid}` : '');
  /**
   * The rank and player tapped on this turn (`at`) of this seat's room, and whether Ask was sent:
   * shown at once, before the host answers. A turn counter starts again in a new room, so the
   * choice belongs to its seat.
   */
  // svelte-ignore state_referenced_locally
  let choice = $state<{ seat: string; at: number; rank?: Rank; to?: string; sent?: boolean } | null>(demoPick(fixed) && v ? { seat: 'demo', at: v.at, ...demoPick(fixed) } : null);
  const me = $derived(v?.players.find((p) => p.pid === pid));
  const isHost = $derived(!fixed && phone.link === 'live' && !!v && !v.spectator && !!pid && v.hostPid === pid);
  const name = $derived(v ? nameIn(v) : () => '');
  const hand = $derived(v?.hand ?? []);
  const myTurn = $derived(!!v && v.phase === 'turn' && v.turn === pid && !!v.hand);
  const targets = $derived(v ? v.players.filter((p) => p.pid !== pid && !p.out && !p.watching) : []);
  /** This turn's choice as the table stands now: a rank no longer held, or a player no longer askable (removed, out of cards), is not picked. */
  const mine = $derived.by(() => {
    if (!v || !seat || choice?.seat !== seat || choice.at !== v.at) return null;
    const rank = choice.rank && hand.some((c) => rankOf(c) === choice!.rank) ? choice.rank : undefined;
    const to = choice.to && targets.some((p) => p.pid === choice!.to && p.cards > 0) ? choice.to : undefined;
    return { ...choice, rank, to };
  });
  const asking = $derived(!!mine?.sent);
  const picked = $derived(mine?.rank ? hand.filter((c) => rankOf(c) === mine.rank) : []);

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
  // An ask the host turned down (the turn had moved on, say): pick again.
  $effect(() => {
    if (refusals.count) untrack(() => { if (choice) choice = { ...choice, sent: false }; });
  });
  // Not seated in that room any more (left, removed, the room closed, another room joined): the choice goes.
  $effect(() => {
    const now = seat;
    untrack(() => { if (choice && choice.seat !== now) choice = null; });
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

  function choose(patch: { rank?: Rank; to?: string }) {
    if (!v || v.paused || !myTurn || asking) return;
    cardSfx.slide();
    choice = { ...(mine ?? { seat, at: v.at }), ...patch };
  }
  const tapCard = (card: Card) => choose({ rank: rankOf(card) });

  function send() {
    if (!v || !mine?.rank || !mine.to || asking || !myTurn) return;
    choice = { ...mine, sent: true };
    if (!fixed) ask(v.at, mine.to, mine.rank);
  }
  const askLabel = $derived(asking ? 'Asking…' : mine?.rank && mine.to ? `Ask ${name(mine.to)} for ${rankPlural(mine.rank)}` : mine?.rank ? 'Now tap a player' : 'Tap a card first');
</script>

{#snippet askBar()}
  <MoveButton icon="ask" onclick={send} disabled={!mine?.rank || !mine.to || asking || v?.paused}>{askLabel}</MoveButton>
{/snippet}

{#if !fixed}<Moments mine={v && me ? { seat, step: v.at, need: myTurn, score: me.books.length } : null} />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="fish" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else if v.spectator}
  <Screen title={gameName('fish')} onback={() => fixed ? back('/fish') : (leaving = true)}>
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
  <Screen title={gameName('fish')} onback={() => fixed ? back('/fish') : (leaving = true)} actions={myTurn ? askBar : undefined}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      <div class="me">
        <p>{#if me}<b><Face name={me.name} />{me.name}</b>{' · '}{/if}{v.phase === 'lobby' ? `Room ${fixed ? 'GFSH' : phone.me?.code ?? ''}` : v.phase === 'over' ? 'Game over' : `Pool ${v.pool}`}</p>
        {#if isHost && (v.phase === 'turn' || v.phase === 'show')}
          <HostTools folds>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')}>{v.paused ? 'Resume' : 'Pause'}</Button>
            <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')}>{v.phase === 'turn' ? 'Ask for them' : 'Next'}</Button>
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
        {#if me && !me.watching}<div class="books"><span>Your books</span><Books books={me.books} /></div>{/if}
      {/if}
      <Button variant="ghost" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>
    </div>
    {#if v.paused}
      <PausedCard onresume={isHost ? () => hostCmd('pause') : undefined} />
    {/if}
  </Screen>
{/if}
{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && v.phase !== 'lobby' && v.phase !== 'over' ? 'Your cards go back into the pool. You can rejoin with the same code and keep your books.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/fish'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { flex: 1; display: flex; align-items: center; gap: 4px; flex-wrap: wrap; overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  .spec-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .spec-bar { color: var(--text-dim); font-weight: 700; }
  h2 { overflow-wrap: anywhere; }
  .drew { display: flex; align-items: center; gap: var(--s-2); font-weight: 600; }
  .books { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; color: var(--text-dim); font-weight: 600; }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
</style>
