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
  import NewPhone from '../../components/room/NewPhone.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { back, route } from '../../lib/router.svelte';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { holdAwake } from '../../lib/wakelock';
  import { host } from './host.svelte';
  import { demo } from './demo';
  import { view } from './view';
  import { active } from './logic';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now) : null);
  const code = $derived(fixed ? 'SMRT' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const canControl = $derived(!!fixed || host.canControlHere);
  const leader = $derived(game?.players.find((p) => p.pid === host.hostPid)?.name);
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

  const KIND: Partial<Record<string, StepKind>> = { answer: 'work', reveal: 'reveal', over: 'over' };
  hostCues(() => (!v || fixed ? null : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: v.answered?.length, left: v.left, paused: v.paused }));

  function shortcuts(e: KeyboardEvent) {
    if (fixed || e.code !== 'Space' || e.repeat || e.target !== document.body || confirm || leavingSeat || connection || kicking || showPlayers || !playing || !canControl) return;
    e.preventDefault();
    host.controlHere('pause');
  }
</script>

<svelte:window onkeydown={shortcuts} />
<div class="host">
  <header class="bar">
    <div class="where">
      <Button size="sm" variant="ghost" label="Back to {gameName('trivia')} (the room stays open)" onclick={() => back('/trivia')}>←</Button>
      <b>{gameName('trivia')}</b>
      {#if v && v.phase !== 'lobby'}<span>Room {code} · Question {v.n} of {v.count}</span>{/if}
    </div>
    {#if !canControl && leader}<span>{leader} is hosting</span>{/if}
    <div class="help"><HowTo><Rules /></HowTo></div>
    <HostTools onresume={v?.paused && canControl ? () => { if (!fixed) host.controlHere('pause'); } : undefined}>
      {#if playing && canControl}
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.controlHere('pause'); }} tip={v?.paused ? 'Starts the clock again on every phone' : 'Stops the clock on every phone'}>{v?.paused ? 'Resume' : 'Pause'}</Button>
        <Button size="sm" variant="secondary" onclick={() => { if (!fixed) host.controlHere('skip'); }} tip={v?.phase === 'category' ? 'Shows the question now' : v?.phase === 'answer' ? 'Shows the right answer now' : 'Moves on without waiting for the timer'}>{v?.phase === 'category' ? 'Show' : v?.phase === 'answer' ? 'Reveal' : v?.last ? 'Results' : 'Next'}</Button>
      {/if}
      {#if playing}
        {#if !fixed && host.localPid}
          <Button size="sm" variant="ghost" onclick={() => (leavingSeat = true)} tip="Step out of playing and just host on this screen">Leave seat</Button>
        {/if}
        <Button size="sm" variant="ghost" onclick={() => (showPlayers = true)} tip="Remove a player from the room">Players</Button>
      {/if}
      {#if !fixed && game}<NewPhone link={host.link} players={game.players.filter((p) => p.pid !== host.localPid)} />{/if}
      {#if v}<Button size="sm" variant="ghost" onclick={() => (confirm = true)} tip={playing ? 'Ends the game and sends every phone back, after asking' : 'Sends every phone back to the start, after asking'}>Close</Button>{/if}
    </HostTools>
  </header>
  {#if !fixed && host.status !== 'open'}
    <p class="connection" role="status">{host.trouble || (host.link.elsewhere ? ELSEWHERE : `Opening room ${code}…`)}
      {#if host.trouble}<Button size="sm" variant="secondary" onclick={() => (connection = true)} tip="See how phones connect, or use a backup server">Trouble connecting?</Button>{/if}</p>
  {/if}
  {#if v}
    {#if v.phase === 'lobby'}
      <HostLobby {v} {code} {canControl} demo={!!fixed} {brokerChanged} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} onrebroker={rebroker} />
    {:else}
      <HostStage {v} online={fixed ? undefined : host.online}
        onnext={canControl ? () => { if (!fixed) host.controlHere('skip'); } : undefined} onagain={canControl ? () => { if (!fixed) host.controlHere('rematch'); } : undefined} onclose={() => (confirm = true)}>
        {#snippet local()}
          {#if !fixed && host.localPid && host.localView}
            <LocalPlay v={host.localView} pid={host.localPid} remaining={v.left} onanswer={(choice) => host.answerLocal(choice)} />
          {/if}
        {/snippet}
      </HostStage>
    {/if}
  {:else}<p>{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>{/if}
</div>

{#if confirm}
  <Popup title="Close the room?" onclose={() => (confirm = false)}>
    <p>This closes room {code} and sends everyone’s phone back to the start.{playing ? ' The game ends.' : ''}</p>
    <Button variant="danger" onclick={() => { if (!fixed) host.close(); back('/trivia'); }}>Close</Button>
    <Button variant="secondary" onclick={() => (confirm = false)}>{playing ? 'Keep playing' : 'Stay'}</Button>
  </Popup>
{/if}
{#if leavingSeat}
  <Popup title="Leave your seat?" onclose={() => (leavingSeat = false)}>
    <p>You’ll step out of the game, and this screen stays open so everyone else can keep playing.</p>
    <Button variant="danger" onclick={() => { host.leaveLocal(); leavingSeat = false; }}>Leave seat</Button>
    <Button variant="secondary" onclick={() => (leavingSeat = false)}>Keep playing</Button>
  </Popup>
{/if}
{#if connection}<Connection onclose={() => (connection = false)} onchange={rebroker} />{/if}
{#if showPlayers && v}
  {@const removable = v.players.filter((x) => x.pid !== host.localPid)}
  <Popup title="Players" onclose={() => (showPlayers = false)}>
    <p>A removed player’s answers stop counting. They can’t rejoin this room.</p>
    {#each removable as p (p.pid)}
      <Button size="sm" variant="secondary" onclick={() => { showPlayers = false; askKick(p.pid); }}>Remove {p.name}</Button>
    {:else}
      <p class="muted">No other players to remove.</p>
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

{#if !fixed}<Moments mine={host.localView && host.localPid ? { seat: host.localPid, step: host.localView.at, need: host.localView.phase === 'answer' && host.localView.mine === undefined, done: host.localView.phase === 'answer' && host.localView.mine !== undefined, score: host.localView.players.find((p) => p.pid === host.localPid)?.score } : null} />{/if}
{#if !fixed}<SeatAsk link={host.link} />{/if}

<style>
  .host {
    width: min(100%, 1600px); min-height: 100dvh; margin: 0 auto; display: flex; flex-direction: column; gap: var(--s-2);
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-4)) calc(var(--safe-bottom) + var(--s-3)) calc(var(--safe-left) + var(--s-4));
  }
  .bar, .where, .connection { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .bar { justify-content: space-between; }
  .where span { color: var(--text-dim); }
  .connection { justify-content: space-between; padding: var(--s-2) var(--s-3); background: var(--surface); border-radius: var(--r-md); }
  .bar .where { flex: 1 1 190px; }
  .help { display: contents; }
</style>
