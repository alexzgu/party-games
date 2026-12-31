<script lang="ts">
  import { untrack } from 'svelte';
  import Moments from '../../components/room/Moments.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import HostStage from './HostStage.svelte';
  import Rules from './Rules.svelte';
  import { view } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now) : null);
  const localV = $derived(!fixed && host.localPid && game ? view(game, host.now, host.localPid) : null);
  const code = $derived(fixed ? 'MLTZ' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const recoverable = $derived(game ? game.players.filter((p) => p.pid !== host.localPid) : []);
  const skipLabel = $derived(v?.phase === 'vote' ? 'Reveal' : v?.last ? 'Results' : 'Next');
  const skipTip = $derived(
    v?.phase === 'vote' ? 'Shows the votes so far now' : 'Moves on without waiting for the timer',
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

  const KIND: Partial<Record<string, StepKind>> = { vote: 'vote', reveal: 'reveal', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: v.voted?.length, left: v.left, paused: v.paused },
  );
</script>

<RoomHostShell
  game="likely"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  players={v?.players ?? []}
  {recoverable}
  demo={!!fixed}
  folds={false}
  showCodeChip={false}
  rules={Rules}
  onpause={() => { if (!fixed) host.pause(); }}
  onskip={() => { if (!fixed) host.skip(); }}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    leaveSeatBody: 'Your vote, and votes for you, stop counting while you’re out. This device keeps the room open in watch-only mode.',
    playersBody: 'A removed player’s vote, and the votes for them, stop counting. They can’t rejoin this room.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby'}
      <span class="meta">Room {code} · Prompt {v.n} of {v.count}</span>
    {/if}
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
          localView={localV}
          localPid={fixed ? null : host.localPid}
          online={fixed ? undefined : host.online}
          onvote={fixed ? undefined : (targetPid) => host.voteLocal(targetPid)}
          onnext={() => { if (!fixed) host.skip(); }}
          onagain={() => { if (!fixed) host.rematch(); }}
          onclose={askClose}
        />
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}

  {#snippet overlays()}
    {#if !fixed}
      <Moments
        mine={localV && host.localPid
          ? {
              seat: host.localPid,
              step: localV.at,
              need: localV.phase === 'vote' && localV.mine === undefined,
              done: localV.phase === 'vote' && localV.mine !== undefined,
              score: localV.score,
            }
          : null}
        said="Vote in"
      />
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .meta { color: var(--text-dim); }
</style>
