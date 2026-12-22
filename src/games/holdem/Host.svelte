<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Connection from '../../components/room/Connection.svelte';
  import SeatAsk from '../../components/room/SeatAsk.svelte';
  import NewPhone from '../../components/room/NewPhone.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import { host } from './host.svelte';
  import { demo } from './demo';
  import { view } from './view';
  import { active } from './logic';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import PlayerPlay from './PlayerPlay.svelte';
  import Rules from './Rules.svelte';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(fixed ? null : host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now, undefined, { spectators: host.spectatorCount, online: host.online }) : null);
  const localV = $derived(host.localPid && game ? view(game, host.now, host.localPid, { spectators: host.spectatorCount, online: host.online }) : null);
  const code = $derived(fixed ? 'HOLD' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  let confirm = $state(false);
  let leavingSeat = $state(false);
  let connection = $state(false);
  let showPlayers = $state(false);
  let brokerChanged = $state(0);
  let kicking = $state<{ pid: string; name: string } | null>(null);

  function rebroker() { brokerChanged++; host.rebroker(); }
  function askKick(pid: string) {
    const p = game && active(game).find((x) => x.pid === pid);
    if (p) kicking = p;
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => host.open());
    return holdAwake();
  });

  let previous = '';
  $effect(() => {
    if (!v || fixed) return;
    const key = `${v.phase}:${v.at}`;
    if (previous && key !== previous && v.phase === 'showdown') sfx.correct();
    if (previous && key !== previous && v.phase === 'over') sfx.win();
    previous = key;
  });
</script>

<div class="host">
  <header class="bar">
    <div class="where">
      <Button size="sm" variant="ghost" label="Back to {gameName('holdem')} (the room stays open)" onclick={() => back('/holdem')}>←</Button>
      <b>{gameName('holdem')}</b>
      {#if v && v.phase !== 'lobby'}<span>Room {code}</span>{/if}
    </div>
    <div class="controls">
      {#if playing && !fixed}
        <Button size="sm" variant="secondary" onclick={() => host.pause()}>{v?.paused ? 'Resume' : 'Pause'}</Button>
        <Button size="sm" variant="secondary" onclick={() => host.skip()}>{v?.phase === 'bet' ? 'Skip turn' : 'Next hand'}</Button>
        {#if host.localPid}
          <Button size="sm" variant="ghost" onclick={() => (leavingSeat = true)} tip="Step out of the game and hand host to the oldest remaining player; this screen stays open as a spectator">Leave seat</Button>
        {/if}
        <Button size="sm" variant="ghost" onclick={() => (showPlayers = true)}>Players</Button>
      {/if}
      {#if game}<NewPhone link={host.link} players={game.players} />{/if}
      <HowTo><Rules /></HowTo>
      {#if v}<Button size="sm" variant="ghost" onclick={() => (confirm = true)}>Close</Button>{/if}
    </div>
  </header>

  {#if !fixed && host.saveFailed}
    <p class="connection" role="alert">Couldn’t save this game. Keep this screen open or you may lose progress.</p>
  {/if}
  {#if !fixed && host.status !== 'open'}
    <p class="connection" role="status">{host.trouble || (host.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
      {#if host.trouble}<Button size="sm" variant="secondary" onclick={() => (connection = true)}>Trouble connecting?</Button>{/if}
    </p>
  {/if}

  {#if v}
    {#if v.phase === 'lobby'}
      <HostLobby {v} {code} {brokerChanged} demo={!!fixed} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} onrebroker={rebroker} />
    {:else if localV && host.localPid}
      <PlayerPlay v={localV} pid={host.localPid} remaining={localV.left} refusals={host.localRefusals}
        onbet={(m) => host.actLocal(m)} onnext={() => host.skip()} onagain={() => host.rematch()} onclose={() => (confirm = true)} showHostEnd />
    {:else}
      <HostStage {v} isController={!fixed} onnext={() => host.skip()} onagain={() => host.rematch()} onclose={() => (confirm = true)} />
    {/if}
  {:else}
    <p>{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
  {/if}
</div>

{#if confirm}
  <Popup title="Close the room?" onclose={() => (confirm = false)}>
    <p>This closes room {code} and sends everyone’s phone back to the start.{playing ? ' The game ends.' : ''}</p>
    <Button variant="danger" onclick={() => { if (!fixed) host.close(); back('/holdem'); }}>Close</Button>
    <Button variant="secondary" onclick={() => (confirm = false)}>{playing ? 'Keep playing' : 'Stay'}</Button>
  </Popup>
{/if}
{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>You fold out of the hand and the oldest remaining player becomes the new host. This screen stays open as a spectator so everyone else can keep playing.</p>
    <Button variant="danger" onclick={() => { host.leaveLocal(); leavingSeat = false; }}>Leave seat</Button>
    <Button variant="secondary" onclick={() => (leavingSeat = false)}>Keep playing</Button>
  </Popup>
{/if}
{#if connection}<Connection onclose={() => (connection = false)} onchange={rebroker} />{/if}
{#if showPlayers && v}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    {#each v.players.filter((x) => !x.out && x.pid !== host.localPid) as p (p.pid)}
      <Button size="sm" variant="secondary" onclick={() => { showPlayers = false; askKick(p.pid); }}>Remove {p.name}</Button>
    {/each}
  </Popup>
{/if}
{#if kicking}
  {@const p = kicking}
  <Popup title="Remove {p.name}?" onclose={() => (kicking = null)}>
    <p>Their phone leaves the game and can’t rejoin this room.</p>
    <Button variant="danger" onclick={() => { host.kick(p.pid); kicking = null; }}>Remove {p.name}</Button>
    <Button variant="secondary" onclick={() => (kicking = null)}>Cancel</Button>
  </Popup>
{/if}
{#if !fixed}<SeatAsk link={host.link} />{/if}

<style>
  .host {
    width: min(100%, 1600px); min-height: 100dvh; margin: 0 auto; display: flex; flex-direction: column; gap: var(--s-2);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + var(--s-4));
  }
  .bar, .where, .controls, .connection { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .bar { justify-content: space-between; }
  .where span { color: var(--text-dim); }
  .bar .controls { justify-content: flex-end; }
  .connection { justify-content: space-between; padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-md); }
</style>
