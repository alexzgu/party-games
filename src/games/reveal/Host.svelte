<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Connection from '../../components/room/Connection.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import NewPhone from '../../components/room/NewPhone.svelte';
  import SeatAsk from '../../components/room/SeatAsk.svelte';
  import { albums } from '../../lib/pictures/albums.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import Rules from './Rules.svelte';
  import { GUESS_MAX } from './state';
  import { hostView, type HostView } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived<HostView | null>(
    fixed ? (demo(fixed, false) as HostView) : game ? hostView(game, host.now, host.online, host.localPid) : null,
  );
  const code = $derived(fixed ? 'DEMO' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');

  const local = $derived(fixed ? null : host.localView);
  let guess = $state('');

  $effect(() => {
    void host.localPid;
    void local?.round;
    void local?.phase;
    guess = '';
  });

  function submitGuess(event: SubmitEvent) {
    event.preventDefault();
    if (local?.phase !== 'reveal' || local.paused || local.you.solved || local.you.isAuthor) return;
    const text = guess.trim();
    guess = '';
    if (text) host.guessLocal(text, local.round);
  }

  let confirm = $state(false);
  let connection = $state(false);
  let showPlayers = $state(false);
  let brokerChanged = $state(0);
  let kickingPid = $state<string | null>(null);
  const kicking = $derived(v?.players.find((p) => p.pid === kickingPid));

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  function askKick(pid: string) {
    if (v?.players.some((p) => p.pid === pid)) kickingPid = pid;
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void albums.load();
      void host.open();
    });
    return holdAwake();
  });

  const KIND: Partial<Record<string, StepKind>> = { draw: 'work', reveal: 'vote', roundEnd: 'reveal', over: 'over' };
  hostCues(() => (!v || fixed ? null : { step: `${v.phase}:${v.round}`, kind: KIND[v.phase] ?? 'quiet', got: v.phase === 'draw' ? v.drawnPids.length : v.phase === 'reveal' ? v.solvedPids.length : 0, left: v.left, paused: v.paused }));

  function shortcuts(e: KeyboardEvent) {
    if (fixed || e.code !== 'Space' || e.repeat || e.target !== document.body || confirm || connection || kicking || showPlayers || !playing) return;
    e.preventDefault();
    host.pause();
  }
</script>

<svelte:window onkeydown={shortcuts} />
<div class="host">
  <header class="bar">
    <div class="where">
      <Button size="sm" variant="ghost" label="Back to {gameName('reveal')} (the room stays open)" onclick={() => back('/reveal')}>←</Button>
      <b>{gameName('reveal')}</b>
      {#if v && v.phase !== 'lobby'}
        <span>Room {code}{v.round ? ` · Round ${v.round} of ${v.rounds}` : ''}</span>
      {/if}
    </div>
    <div class="help"><HowTo><Rules /></HowTo></div>
    <HostTools onresume={v?.paused ? () => { if (!fixed) host.pause(); } : undefined}>
      {#if playing}
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.pause(); }} tip={v?.paused ? 'Starts the clock again' : 'Stops the clock on every phone'}>
          {v?.paused ? 'Resume' : 'Pause'}
        </Button>
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.skip(); }} tip="Moves to the next stage or round">
          {v?.phase === 'reveal' ? 'Sharpen' : 'Next'}
        </Button>
        <Button size="sm" variant="ghost" onclick={() => (showPlayers = true)} tip="Remove a player from the room">Players</Button>
      {/if}
      {#if !fixed && host.localPid && v?.phase !== 'lobby'}
        <Button size="sm" variant="ghost" onclick={() => { guess = ''; host.leaveLocal(); }}>Step out</Button>
      {/if}
      {#if !fixed && v}<NewPhone link={host.link} players={v.players} />{/if}
      {#if v}
        <Button size="sm" variant="ghost" onclick={() => (confirm = true)} tip={playing ? 'Ends the game and closes the room' : 'Closes the room'}>Close</Button>
      {/if}
    </HostTools>
  </header>

  {#if !fixed && host.status !== 'open'}
    <p class="connection" role="status">
      {host.trouble || (host.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
      {#if host.trouble}
        <Button size="sm" variant="secondary" onclick={() => (connection = true)} tip="See how phones connect, or use a backup server">Trouble connecting?</Button>
      {/if}
    </p>
  {/if}

  {#if v}
    {#if v.phase === 'lobby'}
      <HostLobby {v} {code} demo={!!fixed} {brokerChanged} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} onrebroker={rebroker} />
    {:else}
      {#if local?.phase === 'reveal' && !local.you.isAuthor}
        <form class="local-guess" onsubmit={submitGuess} inert={local.paused}>
          {#if !local.you.solved}
            <input type="password" aria-label="Masked TV guess" placeholder="Your guess" maxlength={GUESS_MAX}
              autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck={false} bind:value={guess} />
            <Button size="sm" type="submit" disabled={!guess.trim()}>Guess</Button>
          {/if}
          <span role="status">
            {#if local.you.solved}Correct!
            {:else if local.you.lastNote === 'close'}Close!
            {:else if local.you.lastNote === 'miss'}Try again
            {/if}
          </span>
        </form>
      {/if}
      <HostStage
        {v}
        online={fixed ? undefined : host.online}
        onsharpen={() => { if (!fixed) host.sharpen(); }}
        onreveal={() => { if (!fixed) host.revealAnswer(); }}
        onnext={() => { if (!fixed) host.skip(); }}
        onagain={() => { if (!fixed) host.rematch(); }}
        onclose={() => (confirm = true)}
      />
    {/if}
  {:else}
    <p>{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
  {/if}
</div>

{#if confirm}
  <Popup title="Close the room?" onclose={() => (confirm = false)}>
    <p>This closes room {code} and sends everyone’s phone back to the start.{playing ? ' The game ends.' : ''}</p>
    <Button variant="danger" onclick={() => { if (!fixed) host.close(); back('/reveal'); }}>Close</Button>
    <Button variant="secondary" onclick={() => (confirm = false)}>{playing ? 'Keep playing' : 'Stay'}</Button>
  </Popup>
{/if}

{#if connection}<Connection onclose={() => (connection = false)} onchange={rebroker} />{/if}

{#if showPlayers && v}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    <p>A removed player leaves the room and can’t rejoin.</p>
    {#each v.players as p (p.pid)}
      <Button size="sm" variant="secondary" onclick={() => { showPlayers = false; askKick(p.pid); }}>Remove {p.name}</Button>
    {/each}
  </Popup>
{/if}

{#if kicking}
  {@const p = kicking}
  <Popup title="Remove {p.name}?" onclose={() => (kickingPid = null)}>
    <p>Their phone leaves the game and can’t rejoin this room.</p>
    <Button variant="danger" onclick={() => { host.kick(p.pid); kickingPid = null; }}>Remove {p.name}</Button>
    <Button variant="secondary" onclick={() => (kickingPid = null)}>Cancel</Button>
  </Popup>
{/if}

{#if !fixed}<SeatAsk link={host.link} />{/if}

<style>
  .host {
    width: min(100%, 1600px); min-height: 100dvh; margin: 0 auto; display: flex; flex-direction: column; gap: var(--s-2);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + var(--s-4));
  }
  .bar, .where, .connection, .local-guess { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .local-guess { justify-content: center; }
  .local-guess input { width: min(14rem, 60%); }
  /* Above the paused picture, so the host can go on. */
  .bar { justify-content: space-between; position: relative; z-index: calc(var(--z-overlay) + 1); }
  .where span { color: var(--text-dim); }
  .connection { justify-content: space-between; padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-md); }
  .bar .where { flex: 1 1 190px; }
  .help { display: contents; }
</style>
