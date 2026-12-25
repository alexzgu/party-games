<script lang="ts">
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import { go } from '../../lib/router.svelte';
  import { brokerSetting } from '../../lib/room/broker';
  import { joinLink } from '../../lib/room/look';
  import { host, content } from './host.svelte';
  import { DEFAULT_SETTINGS, MAX_PLAYERS, MIN_PLAYERS } from './logic';
  import Seats from './Seats.svelte';
  import SelfSeat from '../../components/room/SelfSeat.svelte';
  import AddBot from '../../components/room/AddBot.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import LendAsk from '../../components/room/LendAsk.svelte';
  import { nameList, onScreen, type Ask } from '../../lib/lend';
  import { ruleNames } from './labels';
  import type { View } from './view';

  let { v, code, demo, brokerChanged, online, onkick, onrebroker, demoAsk }: {
    v: View; code: string; demo: boolean; brokerChanged: number; online?: ReadonlySet<string>;
    onkick?: (pid: string) => void; onrebroker: () => void;
    /** A demo's question about lending packs, shown at once. */
    demoAsk?: Ask;
  } = $props();
  const link = $derived.by(() => { void brokerChanged; return joinLink('hand', code, brokerSetting()); });
  const s = $derived(host.game?.settings ?? DEFAULT_SETTINGS);
  // The same cards Start deals from, so Start is off exactly when it would do nothing.
  const cards = $derived(content(s.packs, v.players.length, s.hand));
  const rules = $derived([
    `First to ${s.target}`, s.seconds ? `${s.seconds} s to answer` : 'No time limit',
    ...ruleNames(s),
  ].join(' · '));
  const need = $derived(Math.max(0, MIN_PLAYERS - v.players.length));
  const noCards = $derived(!!cards.problem);
  const agreed = $derived(!!cards.ask && host.agreed === cards.ask.key);
  const packLine = $derived(cards.packs.map((p) => p.name).join(', ') +
    (!cards.ask ? '' : agreed ? ` (+ cards from ${nameList(cards.ask.lenders)})` : ' (too few cards for this room)'));
  // svelte-ignore state_referenced_locally
  let demoOpen = $state(!!demoAsk);
  /** The question on screen: the room's while it is the one put to the host after Start (host.svelte.ts), or the demo's. */
  const shown = $derived(demoAsk ? (demoOpen ? demoAsk : null) : onScreen(host.asked, cards.ask));
  const dismiss = () => { if (demoAsk) demoOpen = false; else host.dismiss(); };
</script>

<main class="lobby">
  <section class="qr" aria-label="Join on your phone">
    <h2>Join on your phone</h2>
    <div class="code-box"><Qr text={link} label="QR code to join room {code}" size={220} /></div>
    <strong aria-label="Room code {code.split('').join(' ')}">{code}</strong>
    <p class="muted">Scan the code or choose Join in {gameName('hand')}.</p>
  </section>
  <section class="room">
    <h2>Players · {v.players.length} / {MAX_PLAYERS}</h2>
    {#if !demo}<SelfSeat name={v.players.find((p) => p.pid === host.seat.pid)?.name} full={v.players.length >= MAX_PLAYERS} onplay={() => host.seat.join()} onwatch={() => host.seat.leave()} />{/if}
    {#if v.players.length}<Seats {v} {online} {onkick} />
    {:else}<p class="empty muted">Waiting for players. Scan the code or type it on the join screen.</p>{/if}
    {#if !demo}<AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} />{/if}
    <div class="summary">
      <span>{packLine} · {rules}</span>
      <Button size="sm" variant="secondary" onclick={() => go('/hand/settings')} tip="Pick packs, time to answer, judges, hand size and house rules">Settings</Button>
    </div>
    <StartButton gate={host.startGate} size="lg" players={v.players} {online} disabled={need > 0 || noCards} onstart={() => { if (!demo) host.start(); }}>
      {need ? `Need ${need} more ${need === 1 ? 'player' : 'players'}` : noCards ? `${cards.problem}: pick packs in Settings` : `Start with ${v.players.length} players`}
    </StartButton>
    <ConnectionLink onchange={onrebroker} />
  </section>
</main>
{#if shown}
  <LendAsk ask={shown} onclose={dismiss} onpacks={() => { dismiss(); go('/hand/settings'); }}
    onyes={() => { if (demoAsk) dismiss(); else host.start(shown.key); }} />
{/if}

<style>
  .lobby { flex: 1; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: clamp(var(--s-4), 5vw, 5rem); }
  section { display: grid; gap: var(--s-3); min-width: 0; }
  .qr { text-align: center; justify-items: center; }
  .code-box { display: grid; place-items: center; max-width: 100%; padding: var(--s-2); border-radius: var(--r-lg); background: white; }
  .qr strong { color: var(--accent); font: 800 clamp(2.6rem, calc(7vw * var(--text-scale)), 5rem)/1 var(--font-display); letter-spacing: 0.14em; }
  .summary, .empty { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--bg-sunk); color: var(--text-dim); }
  @media (max-width: 760px), (max-aspect-ratio: 1/1) { .lobby { grid-template-columns: 1fr; } }
</style>
