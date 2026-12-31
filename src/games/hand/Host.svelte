<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoAsk } from './demo';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import { view } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now) : null);
  const code = $derived(fixed ? 'HNDZ' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.seat.pid && !!phone.view && !!v?.phase && v.phase !== 'lobby');
  const skipLabel = $derived(
    ({
      answer: 'End answering',
      judge: v?.progress?.length ? 'End judging' : 'Switch to room vote',
      vote: 'End voting',
      reveal: 'Next',
    } as Record<string, string>)[v?.phase ?? ''] ?? 'Next',
  );
  const skipTip = $derived(
    v?.phase === 'answer'
      ? 'Stops waiting; missing answers sit this round out'
      : v?.phase === 'judge'
        ? v.progress?.length
          ? 'Counts the picks made so far'
          : 'Everyone who played votes instead of the judge'
        : v?.phase === 'vote'
          ? 'Counts the votes so far now'
          : 'Moves on without waiting for the timer',
  );
  let brokerChanged = $state(0);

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

  const KIND: Partial<Record<string, StepKind>> = { answer: 'work', judge: 'vote', vote: 'vote', reveal: 'reveal', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: v.progress?.length, left: v.left, paused: v.paused },
  );
</script>

<RoomHostShell
  game="hand"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  players={v?.players ?? []}
  recoverable={game?.players ?? []}
  demo={!!fixed}
  showCodeChip={false}
  usePhone={playingHere}
  rules={Rules}
  onpause={() => { if (!fixed) host.pause(); }}
  onskip={() => { if (!fixed) host.skip(); }}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
    playersBody: 'Removing a player puts their cards back in the deck. They can’t rejoin this room.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby'}
      <span class="meta">Room {code} · Round {v.round} · First to {v.target}</span>
    {/if}
  {/snippet}

  {#snippet phoneTools()}
    {#if v?.phase === 'over'}
      <Button size="sm" onclick={() => host.rematch()} tip="Back to the lobby with the same players, scores at zero">
        Lobby
      </Button>
    {/if}
  {/snippet}

  {#snippet phone(hosted)}
    <Phone {hosted} />
  {/snippet}

  {#snippet children({ askKick, askClose })}
    {#if v}
      {#if v.phase === 'lobby'}
        <HostLobby
          {v}
          {code}
          demo={!!fixed}
          {brokerChanged}
          online={fixed ? undefined : host.online}
          onkick={fixed ? undefined : askKick}
          onrebroker={rebroker}
          demoAsk={fixed === 'topup' ? demoAsk : undefined}
        />
      {:else}
        <HostStage
          {v}
          online={fixed ? undefined : host.online}
          onnext={() => { if (!fixed) host.skip(); }}
          onagain={() => { if (!fixed) host.rematch(); }}
          onclose={askClose}
        />
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .meta { color: var(--text-dim); }
</style>
