<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import AddBot from '../../components/room/AddBot.svelte';
  import ConnectionLink from '../../components/room/ConnectionLink.svelte';
  import LendAsk from '../../components/room/LendAsk.svelte';
  import Qr from '../../components/room/Qr.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import SelfSeat from '../../components/room/SelfSeat.svelte';
  import StartButton from '../../components/room/StartButton.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { nameList, onScreen } from '../../lib/lend';
  import { brokerSetting } from '../../lib/room/broker';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { joinLink } from '../../lib/room/look';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { go, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { active, MAX_PLAYERS } from './core';
  import { demo, demoArt } from './demo';
  import { content, host } from './host.svelte';
  import HostStage from './HostStage.svelte';
  import { phaseLabel, progress } from './labels';
  import { canStart } from './logic';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Players from './Players.svelte';
  import Rules from './Rules.svelte';
  import { loadSettings } from './store';
  import { modeName, settingsSummary } from './summary';
  import { view } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now, undefined, host.online) : null);
  const code = $derived(fixed ? 'SKCH' : game?.code ?? '');
  const steps = $derived(v?.phase === 'write' || v?.phase === 'draw' || v?.phase === 'describe');
  const skipLabel = $derived(steps ? 'End step' : v?.phase === 'pick' || v?.phase === 'guess' ? 'End turn' : 'Next');
  const skipTip = $derived(
    steps
      ? 'Stops waiting; missing lines become ideas, missing drawings stay blank'
      : v?.phase === 'pick'
        ? "Passes over this player's turn"
        : v?.phase === 'guess'
          ? 'Stops the guessing and shows the word'
          : 'Moves on without waiting for the timer',
  );
  const timed = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over' && v.phase !== 'album');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over' && !(v.phase === 'album' && v.album?.end));
  const need = $derived(v ? Math.max(0, 3 - v.players.length) : 3);
  const activePlayers = $derived(game ? active(game) : []);
  let brokerChanged = $state(0);

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  const link = $derived.by(() => {
    void brokerChanged;
    return joinLink('sketch', code, brokerSetting());
  });
  // The same words or ideas Start deals from: Start is off when even the lenders have none, and
  // asks before other packs lend (src/lib/lend.ts).
  const room = $derived(game && v ? content(game.settings, v.players.length) : null);
  const agreed = $derived(!!room?.ask && host.agreed === room.ask.key);
  /** The question on screen: the room's while it is the one put to the host after Start (host.svelte.ts). */
  const shown = $derived(fixed ? null : onScreen(host.asked, v?.phase === 'lobby' ? room?.ask ?? null : null));
  const summary = $derived.by(() => {
    const s = fixed ? loadSettings() : game?.settings ?? loadSettings();
    const packs = !room
      ? ''
      : ' · ' +
        room.packs.map((p) => p.name).join(', ') +
        (!room.ask
          ? ''
          : agreed
            ? ` (+ ${room.kind} from ${nameList(room.ask.lenders)})`
            : ` (too few ${room.kind} for this room)`);
    return `${modeName(s)} · ${settingsSummary(s)}${packs}`;
  });

  const KIND: Partial<Record<string, StepKind>> = { write: 'work', draw: 'work', describe: 'work', guess: 'work', reveal: 'reveal', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: (v.phase === 'guess' ? v.got : v.done)?.length, left: v.left, paused: v.paused },
  );

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  function page(dir: 1 | -1) {
    if (!fixed) host.page(dir);
  }

  function albumArrows(e: KeyboardEvent) {
    if (fixed || e.repeat || v?.phase !== 'album' || (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight')) return;
    if (
      e.target instanceof Element &&
      e.target.closest('input, textarea, select, button, a, summary, [role="button"], [contenteditable="true"], [role="dialog"], [role="alertdialog"]')
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    e.preventDefault();
    page(e.code === 'ArrowLeft' ? -1 : 1);
  }

  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.localPid && !!phone.view && !!v?.phase && v.phase !== 'lobby');
</script>

<svelte:window onkeydown={albumArrows} />

<RoomHostShell
  game="sketch"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  demo={Boolean(fixed)}
  players={activePlayers}
  recoverable={game?.players ?? []}
  usePhone={playingHere}
  rules={Rules}
  onpause={timed ? () => { if (!fixed) host.pause(); } : undefined}
  onskip={timed ? () => { if (!fixed) host.skip(); } : undefined}
  {skipLabel}
  {skipTip}
  onspace={v?.phase === 'album' ? () => page(1) : timed ? () => { if (!fixed) host.pause(); } : undefined}
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The game ends.' : ''}`,
    keepLabel: 'Keep playing',
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby' && progress(v)}
      <span class="progress">{progress(v)}</span>
    {/if}
    <!-- Turning the album's pages is the game itself, so it stays out of the folding strip. -->
    {#if v?.phase === 'album'}
      <Button size="sm" variant="secondary" disabled={!v.album?.chain && !v.album?.entry} onclick={() => page(-1)} label="Previous entry" tip="Turns back one page, on every phone too">← Back</Button>
      {#if !v.album?.end}<Button size="sm" onclick={() => page(1)} label="Next entry" tip="Turns to the next page, on every phone too">Next →</Button>{/if}
    {/if}
  {/snippet}

  {#snippet tools()}
    {#if v?.phase === 'over'}
      <Button size="sm" onclick={() => { if (!fixed) host.rematch(); }} tip="Back to the lobby with the same players, scores at zero">Lobby</Button>
    {/if}
  {/snippet}

  {#snippet phoneTools()}
    {#if v?.phase === 'album'}
      <Button size="sm" variant="secondary" disabled={!v.album?.chain && !v.album?.entry} onclick={() => page(-1)} label="Previous entry" tip="Turns back one page, for everyone">← Back</Button>
      {#if !v.album?.end}
        <Button size="sm" onclick={() => page(1)} label="Next entry" tip="Turns to the next page, for everyone">Next →</Button>
      {:else}
        <Button size="sm" onclick={() => host.rematch()} tip="Back to the lobby with the same players">Lobby</Button>
      {/if}
    {/if}
  {/snippet}

  {#snippet phone(hosted)}
    <Phone {hosted} />
  {/snippet}

  {#snippet overlays()}
    {#if shown}
      <LendAsk
        ask={shown}
        onclose={() => host.dismiss()}
        onpacks={() => { host.dismiss(); go('/sketch/settings'); }}
        onyes={() => host.start(shown.key)}
      />
    {/if}
  {/snippet}

  {#snippet children({ askKick, askClose })}
    {#if v}
      {#if v.phase === 'lobby'}
        <div class="lobby">
          <div class="qr">
            <h3>Join on your phone</h3>
            <Qr text={link} label="Scan to join" size={200} />
            <strong>{code}</strong>
            <p>Scan the code or choose Join in {gameName('sketch')}.</p>
          </div>
          <section>
            <h3>Players · {v.players.length} / {MAX_PLAYERS}</h3>
            {#if !fixed}
              <SelfSeat
                name={v.players.find((p) => p.pid === host.localPid)?.name}
                full={v.players.length >= MAX_PLAYERS}
                onplay={() => host.seat.join()}
                onwatch={() => host.seat.leave()}
              />
            {/if}
            <Players players={v.players} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} />
            {#if !fixed}<AddBot onadd={() => host.addBot()} full={v.players.length >= MAX_PLAYERS} />{/if}
            <p class="summary">{summary}</p>
            <div class="controls">
              <StartButton
                gate={host.startGate}
                players={v.players}
                online={fixed ? undefined : host.online}
                disabled={fixed ? v.players.length < 3 : !game || !canStart(game) || !!room?.problem}
                onstart={() => { if (!fixed) host.start(); }}
              >
                {need ? `Need ${need} more ${need === 1 ? 'player' : 'players'}` : room?.problem ? `${room.problem}: pick packs in Settings` : `Start with ${v.players.length} players`}
              </StartButton>
              <Button variant="secondary" onclick={() => go('/sketch/settings')} tip="Pick the mode, packs, rounds and times">Settings</Button>
            </div>
            <ConnectionLink onchange={rebroker} />
          </section>
        </div>
      {:else}
        <div class="play">
          <div class="heading">
            <p>{phaseLabel(v)}</p>
            <Timer left={v.left} total={v.total} paused={v.paused} size={52} />
          </div>
          <div class="stage">
            <TapToFinish><HostStage {v} art={fixed ? demoArt : host.art} online={fixed ? undefined : host.online} /></TapToFinish>
          </div>
          {#if v.phase === 'album' && v.album?.end}
            <div class="controls end">
              <Button onclick={() => { if (!fixed) host.rematch(); }} tip="Back to the lobby with the same players">Lobby</Button>
              <Button variant="secondary" onclick={askClose} tip="Sends every phone back to the start, after asking">Close</Button>
            </div>
          {/if}
        </div>
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .progress { color: var(--text-dim); }
  .controls, .heading { display: flex; align-items: center; gap: var(--s-2); }
  .controls { flex-wrap: wrap; justify-content: center; }
  .heading { justify-content: center; text-align: center; color: var(--text-dim); font-size: 1.1rem; }
  .play { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; gap: var(--s-2); }
  .stage { min-height: 0; overflow: auto; display: grid; align-content: center; width: min(100%, 1100px); margin-inline: auto; }
  .lobby { flex: 1; width: min(100%, 1440px); margin: 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: var(--s-5); }
  section, .qr { display: grid; gap: var(--s-3); }
  .qr { text-align: center; justify-items: center; }
  .qr strong { color: var(--accent); font: 800 clamp(2rem, calc(6vw * var(--text-scale)), 4rem)/1 var(--font-display); letter-spacing: 0.18em; }
  .summary { color: var(--text-dim); text-align: center; }
  .end { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: min(100%, 560px); margin-inline: auto; }
  @media (max-width: 720px) { .lobby { grid-template-columns: 1fr; } }
</style>
