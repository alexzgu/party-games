<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import { albums } from '../../lib/pictures/albums.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import { hostView, type HostView } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived<HostView | null>(
    fixed ? (demo(fixed, false) as HostView) : game ? hostView(game, host.now, host.online) : null,
  );
  const code = $derived(fixed ? 'DEMO' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  /** Whoever opened the room plays: their own player screen, with the host's buttons on it. */
  const playingHere = $derived(!fixed && !!host.seat.pid && !!phone.view && !!v && v.phase !== 'lobby');
  let brokerChanged = $state(0);

  function rebroker() {
    brokerChanged++;
    if (!fixed) host.rebroker();
  }

  $effect(() => {
    if (fixed) return;
    untrack(() => {
      void albums.load();
      void host.open();
    });
    return holdAwake();
  });

  const KIND: Partial<Record<string, StepKind>> = { draw: 'work', reveal: 'vote', roundEnd: 'reveal', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : {
          step: `${v.phase}:${v.round}`,
          kind: KIND[v.phase] ?? 'quiet',
          got: v.phase === 'draw' ? v.drawnPids.length : v.phase === 'reveal' ? v.solvedPids.length : 0,
          left: v.left,
          paused: v.paused,
        },
  );
</script>

<RoomHostShell
  game="reveal"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  players={v?.players ?? []}
  recoverable={v?.players ?? []}
  demo={!!fixed}
  showCodeChip={false}
  usePhone={playingHere}
  rules={Rules}
  onpause={() => { if (!fixed) host.pause(); }}
  onskip={() => { if (!fixed) host.skip(); }}
  skipLabel={v?.phase === 'reveal' ? 'Sharpen' : 'Next'}
  skipTip="Moves to the next stage or round"
  onrebroker={rebroker}
  copy={{
    leaveSeatBody: 'You’ll sit out the rest of this game while this device keeps the room open in watch-only mode. You can take a seat again in the next lobby.',
    playersBody: 'A removed player leaves the room and can’t rejoin.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby'}
      <span class="meta">Room {code}{v.round ? ` · Round ${v.round} of ${v.rounds}` : ''}</span>
    {/if}
  {/snippet}

  {#snippet tools()}
    {#if playing && v?.phase === 'reveal'}
      <Button
        size="sm"
        variant="secondary"
        onclick={() => { if (!fixed) host.revealAnswer(); }}
        tip="Ends the round now and shows what it was"
      >
        Show answer
      </Button>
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
        />
      {:else}
        <HostStage
          {v}
          online={fixed ? undefined : host.online}
          onsharpen={() => { if (!fixed) host.sharpen(); }}
          onreveal={() => { if (!fixed) host.revealAnswer(); }}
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
