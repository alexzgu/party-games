<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
  import Face from '../../components/Face.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { back, route } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { hostCmd, phone, refusals, vote } from './player.svelte';
  import { headline, nameIn, shortNames } from './labels';
  import { NAME_MAX } from './logic';
  import Bars from './Bars.svelte';
  import Picker from './Picker.svelte';
  import Rules from './Rules.svelte';
  import Standings from './Standings.svelte';

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived(fixed ? fixed === 'join' ? null : demo(fixed, true) : phone.view);
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  const pid = $derived(fixed ? (v?.players[0]?.pid ?? 'a') : phone.me?.pid ?? '');
  /** The room and player this phone is seated as ('' when it is not seated in a room). */
  const seat = $derived(fixed ? 'demo' : phone.me?.code && phone.me.joined && !phone.stopped ? `${phone.me.code}/${phone.me.pid}` : '');
  /**
   * The player this phone has just tapped in this phase (`at`) of this seat's room: shown at once,
   * before the host answers. A phase counter starts again in a new room, so the tap belongs to its seat.
   */
  let sent = $state<{ seat: string; at: number; to: string } | null>(null);
  const isHost = $derived(!fixed && phone.link === 'live' && !!pid && !v?.spectator && v?.hostPid === pid);
  const me = $derived(v?.players.find((p) => p.pid === pid));
  // The reveal's bars use the vote buttons' short names, so a full room fits a phone.
  const name = $derived.by(() => {
    if (!v) return () => '';
    const short = shortNames(v.players), full = nameIn(v);
    return (id: string) => short.get(id) ?? full(id);
  });
  const mine = $derived(v && seat && sent?.seat === seat && sent.at === v.at && v.players.some((p) => p.pid === sent!.to) ? sent.to : v?.mine);
  const scored = $derived(!!v?.tally && v.mine !== undefined && v.tally.top.includes(v.mine));

  $effect(() => {
    if (fixed) return;
    const requested = code;
    untrack(() => {
      if (requested && phone.me?.code !== requested) phone.leave();
      if (phone.me?.joined) phone.rejoin();
    });
  });
  $effect(() => {
    if (fixed) return;
    const interval = setInterval(() => { now = Date.now(); }, 250);
    return () => clearInterval(interval);
  });
  // A tap the host turned down (the prompt had moved on, say): show the host's own record.
  $effect(() => {
    if (refusals.count) untrack(() => { sent = null; });
  });
  // Not seated in that room any more (left, removed, the room closed, another room joined): the tap goes.
  $effect(() => {
    const now = seat;
    untrack(() => { if (sent && sent.seat !== now) sent = null; });
  });
  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  function pick(to: string) {
    if (!v || v.paused || v.phase !== 'vote' || to === mine) return;
    sfx.tap();
    sent = { seat, at: v.at, to };
    if (!fixed) vote(v.at, v.n, to);
  }

  /** What the reveal means for this phone. */
  function verdict(): string {
    if (!v?.tally?.top.length) return 'Nobody voted.';
    if (scored) return 'You voted with the room: +1 point!';
    return v.mine === undefined ? 'You didn’t vote this time.' : 'The room picked someone else.';
  }
</script>

{#if !fixed}<Moments mine={v && me ? { seat, step: v.at, need: v.phase === 'vote' && mine === undefined, done: v.phase === 'vote' && mine !== undefined, score: v.score } : null} said="Vote in" />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="likely" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else}
  <Screen title={gameName('likely')} onback={() => fixed ? back('/likely') : (leaving = true)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      {#if v.spectator}<p>👀 Spectating</p>{/if}
      <div class="me">
        <p>{#if me}<b><Face name={me.name} />{me.name}</b> · {v.score ?? 0} {v.score === 1 ? 'point' : 'points'}{' · '}{/if}{v.n ? `Prompt ${v.n} of ${v.count}` : `Room ${fixed ? 'MLTZ' : phone.me?.code ?? ''}`}</p>
        <Timer left={remaining} total={v.total} paused={v.paused} size={40} />
      </div>
      {#if v.phase === 'lobby'}
        <h2>{v.spectator ? 'Watching the room' : 'You’re in!'}</h2>
        {#if isHost}
          <Button disabled={!v.canStart} onclick={() => hostCmd('start')}>Start game</Button>
        {:else}<p class="muted">Waiting for the host to start.</p>{/if}
        <LobbySeats players={v.players} />
      {:else if v.phase === 'vote' && v.prompt}
        <h2 class="ask">Who’s most likely to {v.prompt}?</h2>
        {#if !v.spectator}
          <Picker players={v.players} picked={mine} me={pid} onpick={pick} disabled={v.paused} />
          <p class="hint" role="status">{mine === undefined ? 'Tap someone (you too, if it fits).' : 'Changed your mind? Tap another: your last tap counts.'}</p>
        {/if}
        <p class="hint">{v.voted?.length ?? 0} of {v.players.length} voted.</p>
      {:else if v.phase === 'reveal' && v.prompt && v.tally}
        {#if !v.spectator}<h2 class:win={scored}>{verdict()}</h2>{/if}
        <p class="top">{headline(v)}</p>
        <p class="muted">Who’s most likely to {v.prompt}?</p>
        <Bars tally={v.tally} {name} mine={v.mine} size="sm" />
      {:else if v.phase === 'over'}
        <Standings {v} you={pid} />
        {#if isHost}<Button onclick={() => hostCmd('rematch')}>Play again</Button>{/if}
      {/if}
      {#if isHost && (v.phase === 'vote' || v.phase === 'reveal')}
        <div class="host-bar"><HostTools>
          <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')}>Pause</Button>
          <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')}>{v.phase === 'vote' ? 'Reveal' : v.last ? 'Results' : 'Next'}</Button>
        </HostTools></div>
      {/if}
      <Button variant="ghost" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>
    </div>
    {#if v.paused}<div class="paused" role="status"><div><h2>Paused</h2>{#if isHost}<Button onclick={() => hostCmd('pause')}>Resume</Button>{:else}<p>Waiting for the host to resume.</p>{/if}</div></div>{/if}
  </Screen>
{/if}
{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && v.phase !== 'lobby' && v.phase !== 'over' ? 'You can rejoin with the same code and keep your points.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/likely'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  h2 { overflow-wrap: anywhere; }
  .ask { font-size: 1.25rem; line-height: 1.2; }
  .win, .top { color: var(--accent); }
  .top { font: 800 1.2rem / 1.2 var(--font-display); overflow-wrap: anywhere; }
  .hint { color: var(--text-dim); text-align: center; font-size: 0.92rem; }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
  .paused { position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 85%, transparent); padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left)); }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
  .host-bar { display: flex; flex-wrap: wrap; gap: var(--s-2); }
</style>
