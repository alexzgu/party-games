<script lang="ts">
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import AddBot from '../../components/room/AddBot.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import { albums } from '../../lib/pictures/albums.svelte';
  import { BUILTIN_DECKS } from '../../lib/pictures/builtin';
  import { brokerSetting } from '../../lib/room/broker';
  import { joinLink } from '../../lib/room/look';
  import { go } from '../../lib/router.svelte';
  import { joinName } from '../../lib/username';
  import { prepareStart, startBlock } from './logic';
  import { host, itemsFor } from './host.svelte';
  import { DEFAULT_SETTINGS, MAX_PLAYERS, NAME_MAX } from './state';
  import type { HostView } from './view';

  let { v, code, demo, brokerChanged, online, onkick, onrebroker }: {
    v: HostView;
    code: string;
    demo: boolean;
    brokerChanged: number;
    online?: ReadonlySet<string>;
    onkick?: (pid: string) => void;
    onrebroker: () => void;
  } = $props();

  const link = $derived.by(() => { void brokerChanged; return joinLink('reveal', code, brokerSetting()); });
  const s = $derived(host.game?.settings ?? DEFAULT_SETTINGS);
  const items = $derived.by(() => {
    void albums.list;
    return itemsFor(s);
  });
  const blocked = $derived(host.game ? startBlock(prepareStart(host.game, items), items, host.localPid) : null);
  const photosEmpty = $derived(s.source === 'photos' && items.length === 0);
  let seatName = $state('');
  let joinError = $state('');
  function joinLocal(event: SubmitEvent) {
    event.preventDefault();
    joinError = host.joinLocal(joinName(NAME_MAX, seatName)) ?? '';
  }

  const sourceLine = $derived.by(() => {
    if (s.source === 'draw') return 'Draw & Reveal';
    if (s.source === 'photos') {
      const alb = albums.list.find((a) => a.id === s.albumId);
      return alb ? `Photos: ${alb.name} (${alb.items.length})` : 'My Photos (no album)';
    }
    const decks = s.decks.length ? s.decks : BUILTIN_DECKS.map((d) => d.id);
    return BUILTIN_DECKS.filter((d) => decks.includes(d.id)).map((d) => d.name).join(', ');
  });
  const styleLabel = $derived({ tiles: 'Tiles', blur: 'Blur', zoom: 'Zoom' }[s.style]);
  const summary = $derived(`${sourceLine} · ${styleLabel} · ${s.rounds} rounds · ${s.stepSec}s`);
</script>

<main class="lobby">
  <section class="qr" aria-label="Join on your phone">
    <h2>Join on your phone</h2>
    <div class="code-box"><Qr text={link} label="QR code to join room {code}" size={220} /></div>
    <strong aria-label="Room code {code.split('').join(' ')}">{code}</strong>
    <p class="muted">Scan the code or choose Join in {gameName('reveal')}.</p>
  </section>
  <section class="room">
    <h2>Players · {v.players.length} / {MAX_PLAYERS}</h2>
    {#if v.players.length}
      <LobbySeats players={v.players} {online} {onkick} />
    {:else}
      <p class="empty muted">Waiting for players. Scan the code or type it on the join screen.</p>
    {/if}
    {#if !demo}<AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} />{/if}
    {#if !demo}
      {#if host.localPid}
        <div class="summary">
          <span>You’re playing on this screen. In Draw & Reveal, you only guess.</span>
          <Button size="sm" variant="secondary" onclick={() => host.leaveLocal()}>Step out</Button>
        </div>
      {:else}
        <form class="summary" onsubmit={joinLocal}>
          <input aria-label="TV player name" placeholder="Player name (optional)" maxlength={NAME_MAX} bind:value={seatName} />
          <Button size="sm" variant="secondary" type="submit" disabled={v.players.length >= MAX_PLAYERS}>Play on this screen</Button>
        </form>
        {#if joinError}<p role="status">{joinError}</p>{/if}
      {/if}
    {/if}
    <div class="summary">
      <span>{summary}</span>
      <Button size="sm" variant="secondary" onclick={() => go('/reveal/settings')} tip="Choose picture source, reveal style, rounds and pace">Settings</Button>
    </div>
    {#if photosEmpty}
      <div class="photo-warn" role="status">
        <span>Your selected photo album has no photos yet.</span>
        <Button size="sm" variant="secondary" onclick={() => go('/reveal/albums')}>Photo Albums</Button>
      </div>
    {/if}
    <StartButton gate={host.startGate}
      size="lg"
      players={v.players}
      {online}
      disabled={blocked !== null}
      onstart={() => { if (!demo) host.start(); }}
    >
      {blocked ?? `Start with ${v.players.length} players`}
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
  .summary, .empty, .photo-warn {
    display: flex; align-items: center; justify-content: space-between; gap: var(--s-2);
    padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--bg-sunk); color: var(--text-dim);
  }
  form.summary { flex-wrap: wrap; }
  form input { min-width: 0; max-width: 100%; }
  .photo-warn { color: var(--bad-ink); font-weight: 600; }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) { .lobby { grid-template-columns: 1fr; } }
</style>
