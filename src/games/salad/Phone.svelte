<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { onMount } from 'svelte';
  import Avatar from '../../components/room/Avatar.svelte';
  import Button from '../../components/Button.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { route, back } from '../../lib/router.svelte';
  import { cleanCode, newPid } from '../../lib/room/code';
  import { holdAwake } from '../../lib/wakelock';
  import { phone } from './player.svelte';
  import { demoPhone } from './demo';
  import { awayWords } from './view';
  import type { Command, ToHost } from './protocol';
  import Rules from './Rules.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import { NAME_MAX } from './protocol';
  import PhoneGuess from './PhoneGuess.svelte';
  import PhoneCompose from './PhoneCompose.svelte';
  import PhonePick from './PhonePick.svelte';
  import Guesses from './Guesses.svelte';
  import Clues from './Clues.svelte';
  import Reveal from './Reveal.svelte';
  import Standings from './Standings.svelte';
  import type { Hosted } from '../../lib/room/hosted';

  /** On the device that opened the room: the host's buttons take the place of the phone leader's. */
  let { hosted }: { hosted?: Hosted } = $props();

  const demo = route.params.get('demo');
  const fixed = demo !== null ? demoPhone(demo) : null;
  const routeCode = $derived(cleanCode(route.params.get('code') ?? ''));
  const view = $derived(fixed ? fixed.view : phone.view);
  // The room this phone is in or was just turned away from (a refusal forgets the code but keeps its reason).
  const differentRoom = $derived(!fixed && !!routeCode && routeCode !== (phone.me?.code || phone.room));
  const link = $derived(fixed ? fixed.link : differentRoom ? 'idle' : phone.link);
  const isHost = $derived(!fixed && phone.link === 'live' && !!view && !view.spectator && view.you === view.hostPid);
  function command(cmd: Command) {
    if (isHost && view) phone.ask({ t: 'host', cmd, serial: view.serial });
  }
  const player = $derived(view?.players.find((p) => p.pid === view?.you));
  const presenter = $derived(view?.players.find((p) => p.pid === view?.presenter));
  let now = $state(Date.now());
  const left = $derived(fixed ? view?.left ?? null : phone.left(now));
  const turn = $derived(view ? `${view.code}/${view.you}/${view.serial}` : '');
  let leaving = $state(false);

  onMount(() => {
    if (fixed) return;
    if (phone.link === 'idle' && phone.me?.joined && !differentRoom) phone.rejoin();
    const clock = setInterval(() => (now = Date.now()), 250);
    return () => clearInterval(clock);
  });

  const awake = $derived(!fixed && (link === 'live' || link === 'lost' || link === 'joining'));
  $effect(() => {
    if (awake) return holdAwake();
  });
  const send = (m: ToHost) => { if (!fixed) phone.send(m); };
  const leave = () => { if (!fixed) phone.leave(); };

</script>

{#if !fixed}<Moments mine={view && player && !view.spectator ? { seat: `${view.code}/${view.you}`, step: `${view.phase}:${view.serial}`, need: (view.phase === 'pick' && !view.ready && view.offers.length > 0) || (view.phase === 'prepare' && !view.ready) || (view.phase === 'present' && view.presenter === view.you), done: (view.phase === 'pick' || view.phase === 'prepare') && view.ready, score: player.score } : null} />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if link === 'idle' || link === 'stopped' || !view}
  {#key routeCode}
    <JoinRoom game="salad" {phone} nameMax={NAME_MAX} rules={Rules} code={routeCode || (fixed ? 'BCDF' : phone.me?.code ?? '')} fixed={!!fixed} apart={differentRoom} allowSpectate />
  {/key}
{:else}
  <div class="phone">
    <header class="bar">
      {#if hosted}<Button size="sm" variant="ghost" label="Back (the room stays open)" onclick={hosted.back}>←</Button>{/if}
      {#if view.spectator}<b>Spectator · Room {view.code}</b>{:else if player}
        <Avatar name={player.name} color={player.seat} />
        <div class="who"><b>{player.name}</b><small>{player.score.toLocaleString()} pts · {view.round ? `Round ${view.round} of 2` : `Room ${view.code}`}</small></div>
      {/if}
      <Timer {left} total={view.span} paused={view.paused} size={52} />
      <HowTo><Rules /></HowTo>
    </header>
    {#if link === 'lost'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}

    {#if hosted}{@render hosted.tools()}
    {:else if isHost}
      <nav aria-label="Host controls">
        {#if view.phase === 'lobby'}
          <Button disabled={!view.canStart} onclick={() => command('start')}>Start game</Button>
        {:else if view.phase === 'over'}
          <Button onclick={() => command('rematch')}>Lobby</Button>
        {:else}
          <HostTools onresume={view.hostPaused ? () => command('resume') : undefined}>
          <Button size="sm" variant="secondary" onclick={() => command(view.hostPaused ? 'resume' : 'pause')}>{view.hostPaused ? 'Resume' : 'Pause'}</Button>
          <Button size="sm" variant="secondary" disabled={view.hostPaused} onclick={() => command('next')}>
            {view.phase === 'pick' ? 'End picking' : view.phase === 'prepare' ? 'End preparation' : view.phase === 'present' ? 'Skip turn' : 'Next'}
          </Button>
          </HostTools>
        {/if}
      </nav>
    {/if}
    <main inert={view.paused && !view.spectator}>
      {#if view.phase === 'lobby'}
        <h2>Room {view.code}</h2>
        <p class="muted">The host will start the game.</p>
        <ul class="players" aria-label="Players in the room">
          {#each view.players.filter((p) => !p.kicked) as p (p.pid)}
            <li><Avatar name={p.name} color={p.seat} /><b>{p.name}</b></li>
          {/each}
        </ul>
      {:else if view.phase === 'reveal' && view.result}
        <Reveal result={view.result} players={view.players} presenter={view.presenter} />
      {:else if view.phase === 'scores' || view.phase === 'over'}
        <h2>{view.phase === 'over' ? 'Final standings' : `Round ${view.round} scores`}</h2>
        {#if view.phase === 'over'}<p class="muted">The room solved {view.solved} of {view.total} secrets</p>{/if}
        <Standings players={view.players} final={view.phase === 'over'} you={view.you} />
      {:else if view.spectator}
        {#if view.phase === 'pick' || view.phase === 'prepare'}
          <h2>{view.phase === 'pick' ? 'Picking secrets' : 'Preparing opening clues'}</h2>
          <p>{view.progress.length} of {view.roundSize} ready</p>
        {:else if view.phase === 'present'}
          <h2>{presenter?.name ?? 'Player'} is presenting</h2>
          <Clues sentences={view.sentences} />
          <Guesses guesses={view.guesses} players={view.players} />
        {/if}
      {:else if view.phase === 'pick' && !view.ready && view.offers.length}
        <h2>Pick a secret</h2>
        {#key `${turn}:${view.reshuffled}`}
          <PhonePick offers={view.offers} selected={view.selected} reshuffled={view.reshuffled} serial={view.serial} {send} />
        {/key}
        <Button variant="secondary" disabled={view.reshuffled} onclick={() => send({ serial: view.serial, t: 'reshuffle' })} tip={view.reshuffled ? 'You already got new secrets this round' : 'Swaps these secrets for new ones, once per round'}>
          {view.reshuffled ? 'Reshuffle used' : 'Reshuffle'}
        </Button>
      {:else if view.phase === 'prepare' && !view.ready && view.draft}
        <p class="secret">Your secret <strong>{view.secret?.answer}</strong></p>
        <h2>Build your opening clue</h2>
        {#key `${turn}:${view.draft.index}`}
          <PhoneCompose draft={view.draft} guesses={view.guesses} players={view.players} prepare {send} serial={view.serial} />
        {/key}
      {:else if view.phase === 'pick' || view.phase === 'prepare'}
        <h2>{view.ready ? 'You’re ready' : 'You’ll present next round'}</h2>
        {#if view.secret}<p class="secret">Your secret <strong>{view.secret.answer}</strong></p>{/if}
        <p class="muted">
          {view.ready ? (view.phase === 'pick' ? 'Waiting for the other picks.' : 'Waiting for the other opening clues.')
            : 'You can guess as soon as the first turn starts.'}
        </p>
      {:else if view.phase === 'present'}
        {#if view.draft}
          <p class="secret">Your secret <strong>{view.secret?.answer}</strong></p>
          <h2>Give another clue</h2>
          {#key `${turn}:${view.draft.index}`}
            <PhoneCompose draft={view.draft} guesses={view.guesses} players={view.players} prepare={false} {send} serial={view.serial} />
          {/key}
          <!-- The presenter reads the guesses to steer the next clue, so they come first. -->
          <Guesses guesses={view.guesses} players={view.players} />
          <Clues sentences={view.sentences} />
        {:else}
          <h2>{presenter?.name ?? 'Player'} is presenting</h2>
          {#key turn}
            <PhoneGuess draftKey={turn} persist={!fixed}
              onsend={(text) => send({ serial: view.serial, t: 'guess', text, id: newPid() })} />
          {/key}
          <Clues sentences={view.sentences} />
          <Guesses guesses={view.guesses} players={view.players} />
        {/if}
      {/if}
    </main>
    {#if view.spectators}<small>Spectators watching · {view.spectators}</small>{/if}
    {#if !hosted}<Button variant="ghost" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>{/if}
    {#if view.held}
      <div class="paused" role="status"><div><h2>Waiting for {presenter?.name ?? 'the presenter'}</h2><p>Their phone dropped. The clock is stopped until they’re back (up to {awayWords(view.awayMs)}).</p></div></div>
    {:else if view.paused && !hosted}<div class="paused" role="status"><div><h2>Paused</h2><p>Waiting for the host to resume.</p></div></div>{/if}
  </div>
{/if}

{#if leaving}
  <Popup title="Leave room?" onclose={() => (leaving = false)}>
    <p>{view && !view.spectator && view.phase !== 'lobby' && view.phase !== 'over' ? 'You won’t get any more turns. You can rejoin with the same code.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { leave(); back('/salad'); }}>Leave room</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .phone {
    min-height: 100dvh; display: flex; flex-direction: column; max-width: 640px; margin: 0 auto;
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4))
      calc(var(--safe-bottom) + var(--s-4)) calc(var(--safe-left) + var(--s-4));
  }
  .bar { display: flex; align-items: center; gap: var(--s-2); min-height: var(--tap); }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.2; }
  .who b { font-family: var(--font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .who small { color: var(--text-dim); }
  main { flex: 1; display: flex; flex-direction: column; gap: var(--s-3); padding: var(--s-3) 0 var(--s-4); }
  h2, .secret { overflow-wrap: anywhere; }
  .secret { line-height: 1.25; color: var(--text-dim); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--bg-sunk); }
  .secret strong { display: block; color: var(--accent); font: 800 1.35rem / 1.15 var(--font-display); }
  .players { display: grid; gap: var(--s-2); padding: 0; margin: 0; list-style: none; }
  .players li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-lg); }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
  .paused { order: -1; display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 85%, transparent); padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left)); }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
</style>
