<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Connection from '../../components/room/Connection.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import NewPhone from '../../components/room/NewPhone.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import SeatAsk from '../../components/room/SeatAsk.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import Arena from './Arena.svelte';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import { kickablePlayers } from './logic';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import Summary from './Summary.svelte';
  import { hostView, type HostView } from './view';

  const game = $derived(host.game);
  const v = $derived<HostView | null>(game ? hostView(game, host.now, host.online, host.spectatorCount) : null);
  const code = $derived(game?.code ?? '');
  const playing = $derived(!!v && v.phase === 'battle');
  const playingHere = $derived(!!host.seat.pid && !!phone.view && !!v && v.phase !== 'lobby');

  let confirmClose = $state(false);
  let leavingSeat = $state(false);
  let showConn = $state(false);
  let showPlayers = $state(false);
  let brokerChanged = $state(0);
  let kickingPid = $state<string | null>(null);
  const kicking = $derived(v?.players.find((p) => p.pid === kickingPid) ?? null);
  const others = $derived(game ? kickablePlayers(game, host.seat.pid) : []);

  function rebroker() {
    brokerChanged++;
    host.rebroker();
  }

  function askKick(pid: string) {
    if (pid === host.seat.pid) return;
    if (v?.players.some((p) => p.pid === pid)) kickingPid = pid;
  }

  $effect(() => {
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  // Keep Fizzwick clear of combat buttons during active boss fights.
  $effect(() => {
    if (playing && !v?.paused) return stepAside();
  });

  // Host room sound cues via shared hostCues.
  const callKind = (kind?: string): StepKind =>
    kind === 'charge' || kind === 'blast'
      ? 'vote'
      : kind === 'weakspot' || kind === 'stunned'
        ? 'reveal'
        : 'quiet';

  hostCues(() => {
    if (!v) return null;
    if (v.phase === 'over') {
      return { step: `over:${v.outcome}`, kind: 'over', left: null, paused: false };
    }
    if (v.phase === 'battle' && v.callout) {
      return {
        step: `battle:${v.boss?.phase ?? 1}:${v.callout.id}:${v.callout.kind}`,
        kind: callKind(v.callout.kind),
        got: v.callout.kind === 'charge' ? v.players.filter((p) => p.shielded).length : 0,
        left: v.left,
        paused: v.paused,
      };
    }
    return { step: 'lobby', kind: 'quiet', left: null, paused: false };
  });

  function shortcuts(e: KeyboardEvent) {
    if (
      e.code !== 'Space' ||
      e.repeat ||
      e.target !== document.body ||
      confirmClose ||
      showConn ||
      kicking ||
      showPlayers ||
      leavingSeat ||
      !playing
    ) {
      return;
    }
    e.preventDefault();
    host.pause();
  }
</script>

<svelte:window onkeydown={shortcuts} />

{#snippet strip()}
  <HostTools folds onresume={v?.paused ? () => host.pause() : undefined}>
    {#if playing}
      <Button
        size="sm"
        variant="secondary"
        onclick={() => host.pause()}
        tip={v?.paused ? 'Resumes the boss fight on every phone' : 'Pauses the boss fight on every phone'}
      >
        {v?.paused ? 'Resume' : 'Pause'}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        onclick={() => host.skip()}
        tip="Resolves or advances the current boss callout immediately"
      >
        Next
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onclick={() => (showPlayers = true)}
        tip="Remove another player from this raid"
      >
        Players
      </Button>
      {#if host.seat.pid}
        <Button
          size="sm"
          variant="ghost"
          onclick={() => (leavingSeat = true)}
          tip="Sit out the rest of this raid and watch the arena on this device; you can take a seat again in the lobby"
        >
          Leave seat
        </Button>
      {/if}
    {/if}
    {#if game}
      <NewPhone link={host.link} players={game.players} />
    {/if}
    {#if v}
      <Button
        size="sm"
        variant="ghost"
        onclick={() => (confirmClose = true)}
        tip={playing ? 'Ends the raid and closes the room after asking' : 'Closes the room and sends every phone back'}
      >
        Close
      </Button>
    {/if}
  </HostTools>
{/snippet}

{#snippet tools()}
  <div class="tools">
    {#if v?.phase === 'over'}
      <Button
        size="sm"
        onclick={() => host.rematch()}
        tip="Returns to the lobby with the same party to raid again"
      >
        Lobby
      </Button>
    {/if}
    {@render strip()}
  </div>
  {#if host.trouble}
    <p class="tools" role="status">
      {host.trouble}
      <Button size="sm" variant="secondary" onclick={() => (showConn = true)} tip="See how phones connect, or switch to a backup server">
        Trouble connecting?
      </Button>
    </p>
  {/if}
{/snippet}

{#if playingHere}
  <Phone hosted={{ tools, back: () => back('/raid'), resume: () => host.pause() }} />
{:else}
  <div class="host">
    <header class="bar">
      <div class="where">
        <Button
          size="sm"
          variant="ghost"
          label="Back to {gameName('raid')} (the room stays open)"
          tip="Returns to the Raid Night menu while keeping this room open"
          onclick={() => back('/raid')}
        >
          ←
        </Button>
        <b>{gameName('raid')}</b>
        {#if v && v.phase !== 'lobby'}
          <span class="chip">Room <b>{code}</b></span>
        {/if}
      </div>
      <div class="help"><HowTo><Rules /></HowTo></div>
      {@render strip()}
    </header>

    {#if host.status !== 'open'}
      <p class="connection" role="status">
        {host.trouble || (host.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
        {#if host.trouble}
          <Button
            size="sm"
            variant="secondary"
            onclick={() => (showConn = true)}
            tip="See how phones connect, or switch to a backup server"
          >
            Trouble connecting?
          </Button>
        {/if}
      </p>
    {/if}

    <main class="stage">
      {#if v}
        {#if v.phase === 'lobby'}
          <HostLobby {v} {code} {brokerChanged} online={host.online} onkick={askKick} onrebroker={rebroker} />
        {:else if v.phase === 'battle'}
          <Arena {v} left={v.left} />
        {:else if v.phase === 'over'}
          <Summary {v} onagain={() => host.rematch()} onclose={() => (confirmClose = true)} />
        {/if}
      {:else}
        <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
      {/if}
    </main>

    {#if v?.paused}
      <PausedCard onresume={() => host.pause()} />
    {/if}
  </div>
{/if}

{#if confirmClose}
  <Popup title="Close the room?" onclose={() => (confirmClose = false)}>
    <p>
      This closes room {code} and sends every phone back to the start.{playing ? ' The current raid ends.' : ''}
    </p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          confirmClose = false;
          host.close();
          back('/raid');
        }}
        tip="Closes the room now"
      >
        Close
      </Button>
      <Button variant="secondary" onclick={() => (confirmClose = false)} tip="Keep the room open">
        {playing ? 'Keep fighting' : 'Stay'}
      </Button>
    </div>
  </Popup>
{/if}

{#if showConn}
  <Connection onclose={() => (showConn = false)} onchange={rebroker} />
{/if}

{#if showPlayers && v}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    <p>A removed player leaves the raid and can’t rejoin this room.</p>
    <div class="pop-acts">
      {#each others as p (p.pid)}
        <Button
          size="sm"
          variant="secondary"
          onclick={() => {
            showPlayers = false;
            askKick(p.pid);
          }}
          tip="Removes {p.name} from this room after asking"
        >
          Remove {p.name}
        </Button>
      {:else}
        <p class="muted">No other players to remove.</p>
      {/each}
    </div>
  </Popup>
{/if}

{#if kicking}
  {@const k = kicking}
  <Popup title="Remove {k.name}?" onclose={() => (kickingPid = null)}>
    <p>Their phone leaves the raid and can’t rejoin this room.</p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          host.kick(k.pid);
          kickingPid = null;
        }}
        tip="Removes {k.name} now"
      >
        Remove {k.name}
      </Button>
      <Button variant="secondary" onclick={() => (kickingPid = null)} tip="Keep {k.name} in the party">
        Keep them
      </Button>
    </div>
  </Popup>
{/if}

{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>
      You’ll sit out the rest of this raid while this device keeps the room open and shows the boss arena. You can take a seat again in the next lobby.
    </p>
    <div class="pop-acts">
      <Button
        variant="danger"
        onclick={() => {
          host.seat.leave();
          leavingSeat = false;
        }}
        tip="Gives up your raider seat for the rest of this battle"
      >
        Leave seat
      </Button>
      <Button variant="secondary" onclick={() => (leavingSeat = false)} tip="Stay in the fight">
        Keep fighting
      </Button>
    </div>
  </Popup>
{/if}

<SeatAsk link={host.link} />

<style>
  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); }
  .host {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + clamp(12px, 2.5vw, 36px)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + clamp(12px, 2.5vw, 36px));
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s-2);
    min-height: var(--tap-md);
  }
  .where {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--s-2);
  }
  .where b { font-family: var(--font-display); font-size: 1.15rem; }
  .chip {
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--overlay);
    color: var(--text-dim);
    font-size: 0.88rem;
  }
  .chip b { color: var(--accent); letter-spacing: 0.1em; font-size: 0.95rem; }
  .help { display: contents; }
  .connection {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s-2);
    flex-wrap: wrap;
    margin: 0;
    padding: var(--s-2) var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--c-pass) 16%, var(--surface));
  }
  .stage { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .pop-acts { display: flex; flex-direction: column; gap: var(--s-2); margin-top: var(--s-3); }
</style>
