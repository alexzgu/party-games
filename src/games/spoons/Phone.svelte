<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import { back, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { MIN_PLAYERS, NAME_MAX } from './logic';
  import { hostCmd, phone, refusals, sendGrab, sendPass } from './player.svelte';
  import HostStage from './HostStage.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived(fixed ? (fixed === 'join' ? null : demo(fixed, true)) : phone.view);
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  const pid = $derived(fixed ? '1' : phone.me?.pid ?? '');
  const isHost = $derived(!fixed && phone.link === 'live' && !!v && !v.spectator && !!pid && v.hostPid === pid);
  const playing = $derived(!!v && (v.phase === 'passing' || v.phase === 'grab' || v.phase === 'result'));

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

  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  const skipLabel = $derived(v?.phase === 'passing' ? 'Force pass' : v?.phase === 'grab' ? 'End grab' : 'Next round');
</script>

{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="spoons" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else if v.spectator}
  <Screen title={gameName('spoons')} onback={() => (fixed ? back('/spoons') : (leaving = true))}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="spec-bar">
      <span>👀 Spectating · Room {phone.me?.code ?? ''}</span>
      <Button size="sm" variant="ghost" onclick={() => (leaving = true)}>Leave</Button>
    </div>
    {#if v.phase === 'lobby'}
      <h2>Waiting for the deal</h2>
      <p class="muted">You’re watching as a spectator. Spoons and grabs will appear here once the game starts.</p>
      <LobbySeats players={v.players} />
    {:else}
      <HostStage {v} isController={false} />
    {/if}
  </Screen>
{:else}
  <Screen title={gameName('spoons')} onback={() => (fixed ? back('/spoons') : (leaving = true))}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
    {#if isHost && playing}
      <div class="host-bar">
        <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')}>{v.paused ? 'Resume' : 'Pause'}</Button>
        <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')}>{skipLabel}</Button>
      </div>
    {/if}
    {#if v.phase === 'lobby'}
      <h2>You’re in!</h2>
      <p class="muted">{isHost ? 'You’re the host — deal when everyone is ready.' : 'Waiting for the host to deal. Keep this screen open.'}</p>
      <LobbySeats players={v.players} />
      {#if isHost}
        <Button size="lg" disabled={v.players.length < MIN_PLAYERS} onclick={() => hostCmd('start')}>
          {v.players.length < MIN_PLAYERS ? `Need ${MIN_PLAYERS - v.players.length} more` : `Deal for ${v.players.length} players`}
        </Button>
      {/if}
      <Button variant="ghost" size="sm" onclick={() => (leaving = true)}>Leave room</Button>
    {:else}
      <LocalPlay
        {v}
        {pid}
        {remaining}
        refusals={refusals.count}
        onpass={(card) => { if (!fixed) sendPass(v.at, v.deal, v.beat, card); }}
        ongrab={(open, dt) => { if (!fixed) sendGrab(v.at, v.deal, open, dt); }}
        onnext={isHost ? () => hostCmd('skip') : undefined}
        onagain={isHost ? () => hostCmd('rematch') : undefined}
        showHostEnd={isHost}
      />
      {#if v.phase !== 'passing' && v.phase !== 'grab'}
        <Button variant="ghost" size="sm" onclick={() => (leaving = true)}>Leave room</Button>
      {/if}
    {/if}
    {#if v.paused}
      <div class="paused" role="status"><div>
        <h2>Paused</h2>
        {#if isHost}
          <p>Game paused.</p>
          <Button size="lg" onclick={() => hostCmd('pause')}>Resume</Button>
        {:else}
          <p>Waiting for the host to resume.</p>
        {/if}
      </div></div>
    {/if}
  </Screen>
{/if}

{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && v.phase !== 'lobby' && v.phase !== 'over' ? 'Your cards return to the discard pile and you sit out this round. You can rejoin with the same code.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/spoons'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .spec-bar, .host-bar { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .spec-bar { color: var(--text-dim); font-weight: 700; }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
  .paused { position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 85%, transparent); padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left)); }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
</style>
