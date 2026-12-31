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
  import { onScreen } from '../../lib/lend';
  import { brokerSetting } from '../../lib/room/broker';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { joinLink } from '../../lib/room/look';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { go, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoArt, demoAsk } from './demo';
  import { content, host } from './host.svelte';
  import { phaseLabel } from './labels';
  import { active, canStart } from './logic';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import Stage from './Stage.svelte';
  import { view } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now) : null);
  const code = $derived(fixed ? 'BRWK' : game?.code ?? '');
  const skipLabel = $derived(v?.phase === 'draw' || v?.phase === 'challenge' ? 'End drawing' : v?.phase === 'vote' ? 'End voting' : 'Next');
  const skipTip = $derived(
    v?.phase === 'draw' || v?.phase === 'challenge'
      ? 'Stops the drawing now; missing fighters stay blank'
      : v?.phase === 'vote'
        ? 'Counts the votes so far now'
        : 'Moves on without waiting for the timer',
  );
  let brokerChanged = $state(0);
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const need = $derived(v ? Math.max(0, 3 - v.players.length) : 3);
  const activePlayers = $derived(game ? active(game) : []);

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  // The same titles Start deals from: Start is off when even the lenders have none, and asks
  // before other packs lend (src/lib/lend.ts).
  const titles = $derived(game && v ? content(game.settings.packs, v.players.length) : null);
  let demoDismissed = $state(false);
  /** The question on screen: the room's while it is the one put to the host after Start (host.svelte.ts), or the demo's. */
  const shown = $derived(
    fixed
      ? (fixed === 'topup' && !demoDismissed ? demoAsk : null)
      : onScreen(host.asked, v?.phase === 'lobby' ? titles?.ask ?? null : null),
  );
  const dismiss = () => {
    if (fixed) demoDismissed = true;
    else host.dismiss();
  };

  const link = $derived.by(() => {
    void brokerChanged;
    return joinLink('brawl', code, brokerSetting());
  });

  const KIND: Partial<Record<string, StepKind>> = { draw: 'work', challenge: 'work', vote: 'vote', payout: 'reveal', tag: 'vote', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: v.progress?.length, left: v.left, paused: v.paused },
  );

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.localPid && !!phone.view && !!v?.phase && v.phase !== 'lobby');
</script>

<RoomHostShell
  game="brawl"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  demo={Boolean(fixed)}
  players={activePlayers}
  recoverable={game?.players ?? []}
  usePhone={playingHere}
  rules={Rules}
  onpause={playing ? () => { if (!fixed) host.pause(); } : undefined}
  onskip={playing ? () => { if (!fixed) host.skip(); } : undefined}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The game ends.' : ''}`,
    keepLabel: 'Keep playing',
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby'}
      <span class="round">Round {v.round}</span>
    {/if}
  {/snippet}

  {#snippet tools()}
    {#if v?.phase === 'over'}
      <Button size="sm" onclick={() => { if (!fixed) host.rematch(); }} tip="Back to the lobby with the same players, scores at zero">Lobby</Button>
    {/if}
  {/snippet}

  {#snippet phone(hosted)}
    <Phone {hosted} />
  {/snippet}

  {#snippet overlays()}
    {#if shown}
      <LendAsk
        ask={shown}
        onclose={dismiss}
        onpacks={() => { dismiss(); go('/brawl/settings'); }}
        onyes={() => { if (fixed) dismiss(); else host.start(shown.key); }}
      />
    {/if}
  {/snippet}

  {#snippet children({ askKick })}
    {#if v}
      {#if v.phase === 'lobby'}
        <div class="lobby">
          <div class="qr">
            <h3>Join on your phone</h3>
            <Qr text={link} label="Scan to join" size={200} />
            <strong>{code}</strong>
            <p>Scan the code or choose Join in {gameName('brawl')}.</p>
          </div>
          <section>
            <h3>Players · {v.players.length} / 8</h3>
            {#if !fixed}
              <SelfSeat
                name={v.players.find((p) => p.pid === host.localPid)?.name}
                full={v.players.length >= 8}
                onplay={() => host.seat.join()}
                onwatch={() => host.seat.leave()}
              />
            {/if}
            <Stage {v} art={{}} online={fixed ? undefined : host.online} onkick={fixed ? undefined : askKick} />
            {#if !fixed}<AddBot onadd={() => host.addBot()} full={v.players.length >= 8} />{/if}
            <div class="controls">
              <StartButton
                gate={host.startGate}
                players={v.players}
                online={fixed ? undefined : host.online}
                disabled={fixed ? v.players.length < 3 : !game || !canStart(game) || !!titles?.problem}
                onstart={() => { if (!fixed) host.start(); }}
              >
                {need ? `Need ${need} more ${need === 1 ? 'player' : 'players'}` : titles?.problem ? `${titles.problem}: pick packs in Settings` : `Start with ${v.players.length} players`}
              </StartButton>
              <Button variant="secondary" onclick={() => go('/brawl/settings')} tip="Pick the packs and the drawing time">Settings</Button>
            </div>
            <ConnectionLink onchange={rebroker} />
          </section>
        </div>
      {:else}
        <div class="play">
          <div class="heading">
            <div>
              <p>{phaseLabel(v)}</p>
              {#if v.title && v.phase !== 'title'}<h3 class="title">{v.title}</h3>{/if}
            </div>
            <Timer left={v.left} total={v.total} paused={v.paused} size={52} />
          </div>
          <div class="stage">
            <TapToFinish><Stage {v} art={fixed ? demoArt : host.art} online={fixed ? undefined : host.online} /></TapToFinish>
          </div>
        </div>
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .round { color: var(--text-dim); }
  .controls, .heading { display: flex; align-items: center; gap: var(--s-2); }
  .controls { flex-wrap: wrap; justify-content: center; }
  .heading { justify-content: center; text-align: center; }
  .heading p { color: var(--text-dim); }
  .title { font-size: clamp(1.3rem, calc(4.5vmin * var(--text-scale)), 3rem); overflow-wrap: anywhere; }
  .play { flex: 1; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); gap: var(--s-2); }
  .stage { min-height: 0; overflow: hidden; display: grid; align-content: center; width: min(100%, 960px); margin-inline: auto; }
  .stage > :global(div) > :global(p), .stage > :global(div) > :global(h3) { text-align: center; }
  .lobby { flex: 1; width: min(100%, 1440px); margin: 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: var(--s-5); }
  section, .qr { display: grid; gap: var(--s-3); }
  .qr { text-align: center; justify-items: center; }
  .qr strong { color: var(--accent); font: 800 clamp(2rem, calc(6vw * var(--text-scale)), 4rem)/1 var(--font-display); letter-spacing: 0.18em; }
  @media (max-width: 720px) { .lobby { grid-template-columns: 1fr; } }
  @media (max-width: 720px), (orientation: landscape) and (max-height: 540px) {
    .stage { overflow: auto; }
  }
</style>
