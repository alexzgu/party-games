<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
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
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { hearTable } from '../../lib/cards/hear.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { cues } from './cues';
  import { demo } from './demo';
  import { host } from './host.svelte';
  import { view } from './view';
  import { active } from './logic';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now, undefined, { spectators: host.spectatorCount, online: host.online }) : null);
  const localV = $derived(!fixed && host.localPid && game ? view(game, host.now, host.localPid, { spectators: host.spectatorCount, online: host.online }) : null);
  const code = $derived(fixed ? 'SPOON' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const grabbing = $derived(v?.phase === 'grab' && !v.paused);
  let confirm = $state(false);
  let leavingSeat = $state(false);
  let connection = $state(false);
  let showPlayers = $state(false);
  let brokerChanged = $state(0);
  let kicking = $state<{ pid: string; name: string } | null>(null);

  function rebroker() { brokerChanged++; if (!fixed) host.rebroker(); }
  function askKick(pid: string) {
    const p = game && active(game).find((x) => x.pid === pid);
    if (p) kicking = p;
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => host.open());
    return holdAwake();
  });

  $effect(() => { if (grabbing) return stepAside(); });

  hearTable(() => (fixed ? null : localV ?? v), cues, () => host.localPid || undefined);

  function shortcuts(e: KeyboardEvent) {
    if (fixed || e.code !== 'Space' || e.repeat || e.target !== document.body || confirm || connection || kicking || showPlayers || !playing) return;
    e.preventDefault();
    host.pause();
  }

  const skipLabel = $derived(v?.phase === 'passing' ? 'Force pass' : v?.phase === 'grab' ? 'End grab' : 'Next round');
</script>

<svelte:window onkeydown={shortcuts} />
<div class="host">
  <header class="bar">
    <div class="where">
      <Button size="sm" variant="ghost" label="Back to {gameName('spoons')} (the room stays open)" onclick={() => back('/spoons')}>←</Button>
      <b>{gameName('spoons')}</b>
      {#if v && v.phase !== 'lobby'}<span>Room {code}</span>{/if}
    </div>
    <div class="help"><HowTo><Rules /></HowTo></div>
    <HostTools folds>
      {#if playing}
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.pause(); }} tip={v?.paused ? 'Starts the clock again on every phone' : 'Stops the clock on every phone'}>{v?.paused ? 'Resume' : 'Pause'}</Button>
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.skip(); }} tip={v?.phase === 'passing' ? 'Rotates cards now, passing a random card for anyone who has not picked' : v?.phase === 'grab' ? 'Ends the spoon grab and scores the round' : 'Deals the next round without waiting'}>{skipLabel}</Button>
        {#if !fixed && host.localPid}
          <Button size="sm" variant="ghost" onclick={() => (leavingSeat = true)} tip="Step out of the game and hand host to the oldest remaining player; this screen stays open as a spectator">Leave seat</Button>
        {/if}
        <Button size="sm" variant="ghost" onclick={() => (showPlayers = true)} tip="Remove a player from the room">Players</Button>
      {/if}
      {#if !fixed && game}<NewPhone link={host.link} players={game.players} />{/if}
      {#if !fixed && game}<SwitchGame game="spoons" link={host.link} onclose={() => host.close()} />{/if}
      {#if v}<Button size="sm" variant="ghost" onclick={() => (confirm = true)} tip={playing ? 'Ends the game and sends every phone back, after asking' : 'Sends every phone back to the start, after asking'}>Close</Button>{/if}
    </HostTools>
  </header>

  {#if !fixed && host.saveFailed}
    <p class="connection" role="alert">Couldn’t save this game. Keep this screen open or you may lose progress.</p>
  {/if}
  {#if !fixed && host.status !== 'open'}
    <p class="connection" role="status">{host.trouble || (host.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
      {#if host.trouble}<Button size="sm" variant="secondary" onclick={() => (connection = true)} tip="See how phones connect, or use a backup server">Trouble connecting?</Button>{/if}
    </p>
  {/if}

  {#if v}
    {#if v.phase === 'lobby'}
      <HostLobby {v} {code} demo={!!fixed} {brokerChanged} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} onrebroker={rebroker} />
    {:else if localV && host.localPid}
      <LocalPlay
        v={localV}
        pid={host.localPid}
        remaining={localV.left}
        refusals={host.localRefusals}
        onpass={(card) => host.passLocal(card, localV.deal, localV.beat)}
        ongrab={(open, dt) => host.grabLocal(open, dt, localV.deal)}
        onnext={() => host.skip()}
        onagain={() => host.rematch()}
        onclose={() => (confirm = true)}
        showHostEnd
      />
    {:else}
      <HostStage
        {v}
        isController={!fixed}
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
    <Button variant="danger" onclick={() => { if (!fixed) host.close(); back('/spoons'); }}>Close</Button>
    <Button variant="secondary" onclick={() => (confirm = false)}>{playing ? 'Keep playing' : 'Stay'}</Button>
  </Popup>
{/if}
{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>Your cards return to the discard pile and the oldest remaining player becomes the new host. This screen stays open as a spectator so everyone else can keep playing.</p>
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
{#if !fixed}<Moments mine={localV && host.localPid ? { seat: host.localPid, step: localV.round, score: localV.players.find((p) => p.pid === host.localPid)?.score } : null} />{/if}
{#if !fixed}<SeatAsk link={host.link} />{/if}

<style>
  .host {
    width: min(100%, 1600px); min-height: 100dvh; margin: 0 auto; display: flex; flex-direction: column; gap: var(--s-2);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + var(--s-4));
  }
  .bar, .where, .connection { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  /* Above a paused table, so the host can still remove a player or close the room. */
  .bar { justify-content: space-between; position: relative; z-index: calc(var(--z-overlay) + 1); }
  .where span { color: var(--text-dim); }
  .where { flex: 1; }
  .help { display: contents; }
  .connection { justify-content: space-between; padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-md); }
</style>
