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
  import LocalPlay from './LocalPlay.svelte';
  import Rules from './Rules.svelte';
  import { view } from './view';

  const fixed = $derived(route.params.get('demo'));
  const game = $derived(host.game);
  const v = $derived(fixed ? demo(fixed, false) : game ? view(game, host.now) : null);
  const code = $derived(fixed ? 'SMRT' : game?.code ?? '');
  const playing = $derived(!!v && v.phase !== 'lobby' && v.phase !== 'over');
  const canControl = $derived(!!fixed || host.canControlHere);
  const leader = $derived(game?.players.find((p) => p.pid === host.hostPid)?.name);
  const recoverable = $derived(game ? game.players.filter((p) => p.pid !== host.localPid) : []);
  const skipLabel = $derived(
    v?.phase === 'category' ? 'Show' : v?.phase === 'answer' ? 'Reveal' : v?.last ? 'Results' : 'Next',
  );
  const skipTip = $derived(
    v?.phase === 'category'
      ? 'Shows the question now'
      : v?.phase === 'answer'
        ? 'Shows the right answer now'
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

  const KIND: Partial<Record<string, StepKind>> = { answer: 'work', reveal: 'reveal', over: 'over' };
  hostCues(() =>
    !v || fixed
      ? null
      : { step: `${v.phase}:${v.at}`, kind: KIND[v.phase] ?? 'quiet', got: v.answered?.length, left: v.left, paused: v.paused },
  );
</script>

<RoomHostShell
  game="trivia"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  {canControl}
  players={v?.players ?? []}
  {recoverable}
  demo={!!fixed}
  folds={false}
  showCodeChip={false}
  rules={Rules}
  onpause={() => { if (!fixed) host.controlHere('pause'); }}
  onskip={() => { if (!fixed) host.controlHere('skip'); }}
  {skipLabel}
  {skipTip}
  onrebroker={rebroker}
  copy={{
    leaveSeatBody: 'You’ll step out of the game while this device keeps the room open in watch-only mode.',
    playersBody: 'A removed player’s answers stop counting. They can’t rejoin this room.',
  }}
>
  {#snippet header()}
    {#if v && v.phase !== 'lobby'}
      <span class="meta">Room {code} · Question {v.n} of {v.count}</span>
    {/if}
    {#if !canControl && leader}
      <span class="meta">{leader} is hosting</span>
    {/if}
  {/snippet}

  {#snippet children({ askKick, askClose })}
    {#if v}
      {#if v.phase === 'lobby'}
        <HostLobby
          {v}
          {code}
          {canControl}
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
          onnext={canControl ? () => { if (!fixed) host.controlHere('skip'); } : undefined}
          onagain={canControl ? () => { if (!fixed) host.controlHere('rematch'); } : undefined}
          onclose={askClose}
        >
          {#snippet local()}
            {#if !fixed && host.localPid && host.localView}
              <LocalPlay
                v={host.localView}
                pid={host.localPid}
                remaining={v.left}
                onanswer={(choice) => host.answerLocal(choice)}
              />
            {/if}
          {/snippet}
        </HostStage>
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}

  {#snippet overlays()}
    {#if !fixed}
      <Moments
        mine={host.localView && host.localPid
          ? {
              seat: host.localPid,
              step: host.localView.at,
              need: host.localView.phase === 'answer' && host.localView.mine === undefined,
              done: host.localView.phase === 'answer' && host.localView.mine !== undefined,
              score: host.localView.players.find((p) => p.pid === host.localPid)?.score,
            }
          : null}
      />
    {/if}
  {/snippet}
</RoomHostShell>

<style>
  .meta { color: var(--text-dim); }
</style>
