<script lang="ts">
  // The host screen: a top bar (back, round, room code, pause, skip, rules, close) over the
  // current step. Works in Watch-only mode or Host & play on any device.
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import TapToFinish from '../../components/room/TapToFinish.svelte';
  import { brokerSetting } from '../../lib/room/broker';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { go, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demoHost } from './demo';
  import { host } from './host.svelte';
  import HostDuel from './HostDuel.svelte';
  import HostFinal from './HostFinal.svelte';
  import HostLines from './HostLines.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostOver from './HostOver.svelte';
  import HostScores from './HostScores.svelte';
  import HostWrite from './HostWrite.svelte';
  import { currentItem, present, timeLeft, timerLength, type Game } from './logic';
  import { joinLink, roundName } from './look';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import { anyScored } from './record';
  import Rules from './Rules.svelte';
  import { voters, writers } from './view';

  const demo = route.params.get('demo') ?? '';
  const fixed = demo ? demoHost(demo) : null;
  const game = $derived<Game | null>(fixed ? fixed.game : host.game);
  const online = $derived(fixed ? fixed.online : host.online);
  const now = $derived(fixed ? fixed.now : host.now);
  const left = $derived(game ? timeLeft(game, now) : null);
  const total = $derived(game ? timerLength(game) : 0);
  const code = $derived(game?.code ?? '');
  let brokerChanged = $state(0);
  const link = $derived.by(() => {
    void brokerChanged;
    return game ? joinLink(game.code, brokerSetting()) : '';
  });

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  // Cues for the room (lib/room/hostCues.ts): each step, each player done or voted, the last seconds.
  const KIND: Partial<Record<string, StepKind>> = { write: 'work', vote: 'vote', reveal: 'reveal', over: 'over' };
  const got = $derived.by(() => {
    if (!game) return 0;
    const item = currentItem(game);
    return (game.phase === 'write' ? writers(game) : item ? voters(game, item) : []).filter((p) => p.done).length;
  });
  hostCues(() =>
    !game || fixed
      ? null
      : { step: `${game.round}:${game.phase}:${game.at}`, kind: KIND[game.phase] ?? 'quiet', got, left, paused: game.paused !== null },
  );

  function skip() {
    if (!fixed) host.skip();
  }

  const playing = $derived(!!game && game.phase !== 'lobby' && game.phase !== 'over');
  const timed = $derived(!!game && (game.deadline !== null || game.paused !== null));
  const paused = $derived(game?.paused !== null && game?.paused !== undefined);
  const skipLabel = $derived(
    game?.phase === 'write' ? 'End writing' : game?.phase === 'show' ? 'Start voting' : game?.phase === 'vote' ? 'End voting' : 'Next',
  );
  const skipTip = $derived(
    game?.phase === 'write'
      ? 'Stops writing now; missing answers stay empty'
      : game?.phase === 'show'
        ? 'Goes straight to the vote'
        : game?.phase === 'vote'
          ? 'Counts the votes so far now'
          : 'Moves on without waiting for the timer',
  );
  const activePlayers = $derived(game ? present(game) : []);
  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.localPid && !!phone.view && !!game?.phase && game.phase !== 'lobby');
</script>

<RoomHostShell
  game="snark"
  session={host}
  {code}
  {playing}
  {paused}
  demo={Boolean(fixed)}
  players={activePlayers}
  recoverable={game?.players ?? []}
  usePhone={playingHere}
  rules={Rules}
  onpause={timed ? () => { if (!fixed) host.pause(); } : undefined}
  onskip={timed && game?.phase !== 'scores' ? skip : undefined}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The game ends.' : ''}${playing && game && anyScored(game) ? ' The scores so far go in History as ended early.' : ''}`,
    keepLabel: 'Keep playing',
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
  }}
>
  {#snippet header()}
    {#if game && playing}
      <span class="round">{roundName(game.round, game.settings.rounds)}</span>
    {/if}
  {/snippet}

  {#snippet phoneTools()}
    {#if game?.phase === 'over'}
      <Button size="sm" onclick={() => host.rematch()} tip="Back to the lobby with the same players, scores at zero">Lobby</Button>
    {:else if game?.phase === 'scores'}
      <Button size="sm" onclick={skip} tip="Moves on to the next round immediately">Next</Button>
    {/if}
  {/snippet}

  {#snippet phone(hosted)}
    <Phone {hosted} />
  {/snippet}

  {#snippet children({ askClose })}
    {#if game}
      <TapToFinish>
        {#if game.phase === 'lobby'}
          <HostLobby {game} {online} {link} onstart={() => host.start()} onkick={(pid) => host.kick(pid)} onsettings={() => go('/snark/settings')} onrebroker={rebroker} />
        {:else if game.phase === 'write'}
          <HostWrite {game} {online} {left} {total} />
        {:else if game.phase === 'show' || game.phase === 'vote' || game.phase === 'reveal'}
          {#key `${game.round}:${game.at}`}
            {#if game.items[game.at]?.kind === 'final'}
              <HostFinal {game} {online} {left} {total} />
            {:else if game.items[game.at]?.kind === 'lines'}
              <HostLines {game} {online} {left} {total} />
            {:else}
              <HostDuel {game} {online} {left} {total} />
            {/if}
          {/key}
        {:else if game.phase === 'scores'}
          <HostScores {game} {left} onnext={skip} />
        {:else if game.phase === 'over'}
          <HostOver {game} onagain={() => host.rematch()} onclose={askClose} />
        {/if}
      </TapToFinish>
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .round {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-dim);
    font-weight: 700;
  }
  @media (max-width: 400px) {
    .round { display: none; }
  }
</style>
