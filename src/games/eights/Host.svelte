<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Connection from '../../components/room/Connection.svelte';
  import SeatAsk from '../../components/room/SeatAsk.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import PausedCard from '../../components/room/PausedCard.svelte';
  import NewPhone from '../../components/room/NewPhone.svelte';
  import SwitchGame from '../../components/room/SwitchGame.svelte';
  import Moments from '../../components/room/Moments.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { hearTable } from '../../lib/cards/hear.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { host } from './host.svelte';
  import { lingering } from './linger.svelte';
  import { cues } from './cues';
  import { demo } from './demo';
  import { view } from './view';
  import { active } from './logic';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(
    fixed ? demo(fixed, false) : game ? view(game, host.now, undefined, { spectators: host.spectatorCount, online: host.online }) : null,
  );
  const localV = $derived(
    !fixed && host.localPid && game
      ? view(game, host.now, host.localPid, { spectators: host.spectatorCount, online: host.online })
      : null,
  );
  const table = lingering();
  const mine = lingering();
  const shown = $derived(v && table(v));
  const localShown = $derived(localV && mine(localV, host.localPid ?? undefined));
  const code = $derived(fixed ? 'LAST' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');

  let confirm = $state(false);
  let leavingSeat = $state(false);
  let connection = $state(false);
  let showPlayers = $state(false);
  let brokerChanged = $state(0);
  let kicking = $state<{ pid: string; name: string } | null>(null);

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  function askKick(pid: string) {
    const p = game && active(game).find((x) => x.pid === pid);
    if (p) kicking = p;
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => host.open());
    return holdAwake();
  });

  hearTable(() => (fixed ? null : localShown ?? shown), cues, () => host.localPid || undefined);

  function shortcuts(e: KeyboardEvent) {
    if (
      fixed ||
      e.code !== 'Space' ||
      e.repeat ||
      e.target !== document.body ||
      confirm ||
      leavingSeat ||
      connection ||
      kicking ||
      showPlayers ||
      !!document.querySelector('[role="dialog"]') ||
      !playing
    ) return;
    e.preventDefault();
    host.pause();
  }
</script>

<svelte:window onkeydown={shortcuts} />
<div class="host">
  <header class="bar">
    <div class="where">
      <Button size="sm" variant="ghost" label="Back to {gameName('eights')} (the room stays open)" tip="Returns to the start screen while keeping this room open" onclick={() => back('/eights')}>←</Button>
      <b>{gameName('eights')}</b>
      {#if v && v.phase !== 'lobby'}<span>Room {code}</span>{/if}
    </div>
    <div class="help"><HowTo><Rules /></HowTo></div>
    <HostTools folds onresume={v?.paused ? () => { if (!fixed) host.pause(); } : undefined}>
      {#if playing}
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.pause(); }} tip={v?.paused ? 'Starts the clock again on every phone' : 'Stops the clock on every phone'}>
          {v?.paused ? 'Resume' : 'Pause'}
        </Button>
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.skip(); }} tip={v?.phase === 'turn' ? 'Takes a turn for the player whose turn it is' : 'Deals the next hand without waiting'}>
          {v?.phase === 'turn' ? 'Play for them' : 'Next'}
        </Button>
        {#if !fixed && host.localPid}
          <Button size="sm" variant="ghost" onclick={() => (leavingSeat = true)} tip="Step out of your seat and watch the table while keeping this room open">
            Leave seat
          </Button>
        {/if}
        <Button size="sm" variant="ghost" onclick={() => (showPlayers = true)} tip="Remove a player from the room">Players</Button>
      {/if}
      {#if !fixed && game}<NewPhone link={host.link} players={game.players} />{/if}
      {#if !fixed && game}<SwitchGame game="eights" link={host.link} onclose={() => host.close()} />{/if}
      {#if v}
        <Button size="sm" variant="ghost" onclick={() => (confirm = true)} tip={playing ? 'Ends the game and sends every phone back, after asking' : 'Sends every phone back to the start, after asking'}>
          Close
        </Button>
      {/if}
    </HostTools>
  </header>

  {#if !fixed && host.saveFailed}
    <p class="connection" role="alert">Couldn’t save this game. Keep this screen open or you may lose progress.</p>
  {/if}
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
    {:else if localShown && localV && host.localPid}
      <LocalPlay
        v={localShown}
        pid={host.localPid}
        remaining={localV.left}
        refusals={host.localRefusals}
        onplay={(at, card, suit) => host.playLocal(at, card, suit)}
        ondraw={(at) => host.drawLocal(at)}
        onpass={(at) => host.passLocal(at)}
        onagain={() => host.rematch()}
        onclose={() => (confirm = true)}
      />
    {:else if shown}
      <HostStage
        v={shown}
        online={fixed ? undefined : host.online}
        onnext={() => { if (!fixed) host.skip(); }}
        onagain={() => { if (!fixed) host.rematch(); }}
        onclose={() => (confirm = true)}
      />
    {/if}
  {:else}
    <p>{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
  {/if}
</div>

{#if v?.paused}<PausedCard onresume={() => { if (!fixed) host.pause(); }} />{/if}

{#if confirm}
  <Popup title="Close the room?" onclose={() => (confirm = false)}>
    <p>This closes room {code} and sends everyone’s phone back to the start.{playing ? ' The game ends.' : ''}</p>
    <Button variant="danger" onclick={() => { if (!fixed) host.close(); back('/eights'); }} tip="Close the room for everyone">Close</Button>
    <Button variant="secondary" onclick={() => (confirm = false)} tip="Keep the room open">{playing ? 'Keep playing' : 'Stay'}</Button>
  </Popup>
{/if}

{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>Your cards are set aside and still count for whoever wins this deal. This device stays open watching the table while the next remaining player gets host controls on their phone.</p>
    <Button variant="danger" onclick={() => { host.leaveLocal(); leavingSeat = false; }} tip="Confirm stepping out of your seat">Leave seat</Button>
    <Button variant="secondary" onclick={() => (leavingSeat = false)} tip="Stay in your seat">Keep playing</Button>
  </Popup>
{/if}

{#if connection}<Connection onclose={() => (connection = false)} onchange={rebroker} />{/if}

{#if showPlayers && v}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    <p>A removed player’s cards are set aside and their turn passes on. They can’t rejoin this room.</p>
    {#each v.players.filter((x) => !x.out && x.pid !== host.localPid) as p (p.pid)}
      <Button size="sm" variant="secondary" onclick={() => { showPlayers = false; askKick(p.pid); }} tip="Remove {p.name} from the room">Remove {p.name}</Button>
    {:else}
      <p class="empty-players">No other players to remove.</p>
    {/each}
  </Popup>
{/if}

{#if kicking}
  {@const p = kicking}
  <Popup title="Remove {p.name}?" onclose={() => (kicking = null)}>
    <p>Their phone leaves the game and can’t rejoin this room.</p>
    <Button variant="danger" onclick={() => { host.kick(p.pid); kicking = null; }} tip="Confirm removing {p.name}">Remove {p.name}</Button>
    <Button variant="secondary" onclick={() => (kicking = null)} tip="Cancel">Cancel</Button>
  </Popup>
{/if}

{#if !fixed}
  <Moments mine={localV && host.localPid ? { seat: host.localPid, step: localV.at, need: localV.phase === 'turn' && localV.turn === host.localPid, score: localV.players.find((p) => p.pid === host.localPid)?.points } : null} />
{/if}
{#if !fixed}<SeatAsk link={host.link} />{/if}

<style>
  .host {
    width: min(100%, 1600px); min-height: 100dvh; margin: 0 auto; display: flex; flex-direction: column; gap: var(--s-2);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + var(--s-4));
  }
  .bar, .where, .connection { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .bar { justify-content: space-between; position: relative; z-index: calc(var(--z-overlay) + 1); }
  .where span { color: var(--text-dim); }
  .where { flex: 1; }
  .help { display: contents; }
  .connection { justify-content: space-between; padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-md); }
  .empty-players { color: var(--text-dim); margin: 0; }
</style>
