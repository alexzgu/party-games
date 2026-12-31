<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import RoomHostShell from '../../components/room/RoomHostShell.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { hostCues } from '../../lib/room/hostCues.svelte';
  import type { StepKind } from '../../lib/room/hostCues';
  import { ELSEWHERE } from '../../lib/room/owner';
  import { holdAwake } from '../../lib/wakelock';
  import Arena from './Arena.svelte';
  import { host } from './host.svelte';
  import HostLobby from './HostLobby.svelte';
  import { kickablePlayers } from './logic';
  import Phone from './Phone.svelte';
  import { phone } from './player.svelte';
  import Rules from './Rules.svelte';
  import Summary from './Summary.svelte';
  import { hostView, type HostView } from './view';

  const game = $derived(host.game);
  const v = $derived<HostView | null>(game ? hostView(game, host.now, host.online, host.spectatorCount) : null);
  const code = $derived(game?.code ?? '');
  const playing = $derived(!!v && v.phase === 'battle');
  const playingHere = $derived(!!host.localPid && !!phone.view && !!v && v.phase !== 'lobby');
  const others = $derived(game ? kickablePlayers(game, host.localPid ?? '') : []);

  let brokerChanged = $state(0);

  function rebroker() {
    brokerChanged++;
    host.rebroker();
  }

  $effect(() => {
    untrack(() => {
      void host.open();
    });
    return holdAwake();
  });

  // Keep Fizzwick clear of combat buttons during active boss fights.
  $effect(() => {
    if (playing && !v?.paused) return stepAside();
  });

  // Host room sound cues via shared hostCues.
  const callKind = (kind?: string): StepKind =>
    kind === 'charge' || kind === 'blast'
      ? 'vote'
      : kind === 'weakspot' || kind === 'stunned'
        ? 'reveal'
        : 'quiet';

  hostCues(() => {
    if (!v) return null;
    if (v.phase === 'over') {
      return { step: `over:${v.outcome}`, kind: 'over', left: null, paused: false };
    }
    if (v.phase === 'battle' && v.callout) {
      return {
        step: `battle:${v.boss?.phase ?? 1}:${v.callout.id}:${v.callout.kind}`,
        kind: callKind(v.callout.kind),
        got: v.callout.kind === 'charge' ? v.players.filter((p) => p.shielded).length : 0,
        left: v.left,
        paused: v.paused,
      };
    }
    return { step: 'lobby', kind: 'quiet', left: null, paused: false };
  });
</script>

<RoomHostShell
  game="raid"
  session={host}
  {code}
  {playing}
  paused={!!v?.paused}
  players={game?.players ?? []}
  kickable={others}
  usePhone={playingHere}
  rules={Rules}
  onpause={() => host.pause()}
  onskip={() => host.skip()}
  skipLabel="Next"
  skipTip="Resolves or advances the current boss callout immediately"
  onrebroker={rebroker}
  copy={{
    closeBody: `This closes room ${code} and sends every phone back to the start.${playing ? ' The current raid ends.' : ''}`,
    keepLabel: 'Keep fighting',
    leaveSeatBody: 'You’ll sit out the rest of this raid while this device keeps the room open in watch-only mode and shows the boss arena. You can join again in the next lobby.',
    playersBody: 'A removed player leaves the raid and can’t rejoin this room.',
    kickBody: 'Their phone leaves the raid and can’t rejoin this room.',
  }}
>
  {#snippet phoneTools()}
    {#if v?.phase === 'over'}
      <Button
        size="sm"
        onclick={() => host.rematch()}
        tip="Returns to the lobby with the same party to raid again"
      >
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
        <HostLobby {v} {code} {brokerChanged} online={host.online} onkick={askKick} onrebroker={rebroker} />
      {:else if v.phase === 'battle'}
        <Arena {v} left={v.left} />
      {:else if v.phase === 'over'}
        <Summary {v} onagain={() => host.rematch()} onclose={askClose} />
      {/if}
    {:else}
      <p class="muted">{host.link.elsewhere ? ELSEWHERE : 'Opening room…'}</p>
    {/if}
  {/snippet}
</RoomHostShell>
