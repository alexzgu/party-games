<script lang="ts">
  import Face from '../../components/Face.svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import { go } from '../../lib/router.svelte';
  import { brokerSetting } from '../../lib/room/broker';
  import { joinLink } from '../../lib/room/look';
  import { host } from './host.svelte';
  import { DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS, handSize } from './logic';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import { isBot } from '../../lib/room/bots';
  import AddBot from '../../components/room/AddBot.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import type { View } from './view';

  let { v, code, demo, brokerChanged, online, onkick, onrebroker }: {
    v: View; code: string; demo: boolean; brokerChanged: number; online?: ReadonlySet<string>;
    onkick?: (pid: string) => void; onrebroker: () => void;
  } = $props();
  const link = $derived.by(() => { void brokerChanged; return joinLink('fish', code, brokerSetting()); });
  const s = $derived(host.game?.settings ?? DEFAULT_SETTINGS);
  const rules = $derived(`${v.players.length >= MIN_PLAYERS ? `${handSize(v.players.length)} cards each · ` : ''}${s.seconds ? `${s.seconds} s per turn` : 'No time limit'}`);
  const need = $derived(Math.max(0, MIN_PLAYERS - v.players.length));
  const localSeat = $derived(!demo && host.localPid ? v.players.find((p) => p.pid === host.localPid) : null);
  const remoteSpecs = $derived(demo ? 0 : host.spectators.size);
  let joinErr = $state('');

  function joinHere() {
    joinErr = host.joinLocal() ?? '';
  }
</script>

<main class="lobby">
  <section class="qr" aria-label="Join on your phone">
    <h2>Join on your phone</h2>
    <div class="code-box"><Qr text={link} label="QR code to join room {code}" size={220} /></div>
    <strong aria-label="Room code {code.split('').join(' ')}">{code}</strong>
    <p class="muted">Scan the code or choose Join in {gameName('fish')}.</p>
  </section>
  <section class="room">
    <h2>Players · {v.players.length} / {MAX_PLAYERS}{#if remoteSpecs} · 👀 {remoteSpecs}{/if}</h2>
    {#if !demo}
      <div class="self">
        {#if localSeat}
          <span>Playing here as <b><Face name={localSeat.name} />{localSeat.name}</b>{#if v.hostPid === localSeat.pid} (Host){/if}</span>
          <Button size="sm" variant="ghost" onclick={() => host.leaveLocal()} tip="Switch this screen to a read-only spectator / TV table view">Display only</Button>
        {:else}
          <span>👀 This screen is spectating</span>
          <Button size="sm" variant="secondary" disabled={v.players.length >= MAX_PLAYERS} onclick={joinHere} tip="Take a seat and play right from this device">Play here</Button>
        {/if}
      </div>
      {#if joinErr}<p class="bad" role="alert">{joinErr}</p>{/if}
    {/if}
    {#if v.players.length}<LobbySeats players={v.players} {online} {onkick} />
    {:else}<p class="empty muted">Waiting for players. Scan the code or type it on the join screen.</p>{/if}
    {#if !demo}<AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} levels bots={v.players.filter((p) => isBot(p.pid)).length} />{/if}
    <div class="summary">
      <span>{rules}</span>
      <Button size="sm" variant="secondary" onclick={() => go('/fish/settings')} tip="Pick the time for each turn">Settings</Button>
    </div>
    <StartButton gate={host.startGate} size="lg" players={v.players} {online} disabled={need > 0} onstart={() => { if (!demo) host.start(); }}>
      {need ? `Need ${need} more ${need === 1 ? 'player' : 'players'}` : `Deal for ${v.players.length} players`}
    </StartButton>
    <ConnectionLink onchange={onrebroker} />
  </section>
</main>

<style>
  .lobby { flex: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: clamp(var(--s-4), 5vw, 5rem); }
  section { display: grid; gap: var(--s-3); min-width: 0; }
  .qr { text-align: center; justify-items: center; }
  .code-box { display: grid; place-items: center; max-width: 100%; padding: var(--s-2); border-radius: var(--r-lg); background: white; }
  .qr strong { color: var(--accent); font: 800 clamp(2.6rem, calc(7vw * var(--text-scale)), 5rem)/1 var(--font-display); letter-spacing: 0.14em; }
  .summary, .empty, .self { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--bg-sunk); color: var(--text-dim); flex-wrap: wrap; }
  .self b { color: var(--accent); }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.9rem; }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) { .lobby { grid-template-columns: 1fr; } }
</style>
