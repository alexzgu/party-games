<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
  import Face from '../../components/Face.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { gameName } from '../../app.config';
  import { untrack } from "svelte";
  import Screen from '../../components/Screen.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { back, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoArt } from './demo';
  import { phone, gallery, sendHost } from './player.svelte';
  import { artIds } from './view';
  import { phaseLabel } from './labels';
  import type { Action } from './protocol';
  import type { Sent } from '../../lib/room/phone-link.svelte';
  import PhoneDraw from './PhoneDraw.svelte';
  import Stage from './Stage.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import { NAME_MAX } from './logic';
  import Rules from './Rules.svelte';
  import type { Hosted } from '../../lib/room/hosted';

  /** On the device that opened the room: the host's buttons take the place of the phone leader's. */
  let { hosted }: { hosted?: Hosted } = $props();

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived(fixed ? fixed === 'join' ? null : demo(fixed, true) : phone.view);
  const art = $derived(fixed ? demoArt : gallery.art);
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  /** A demo's own taps (it has no room); a real phone's live on its link, which drops them with the seat. */
  let demoSent = $state<Sent | null>(null);
  /** The phase (`at`) this phone has just drawn, voted or tagged in. */
  const sent = $derived(fixed ? demoSent : phone.sent);
  const me = $derived(fixed ? v?.players[0] : v?.players.find((p) => p.pid === phone.me?.pid));
  const roomCode = $derived(fixed ? 'BRWK' : phone.me?.code ?? '');
  const isLeader = $derived(!fixed && !!me && !v?.spectator && me.pid === v?.hostPid);
  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  /** Joined after this round's drawings were handed out. */
  const lateJoiner = $derived(!!v && !v.draw && !!v.artists && !!me && !v.artists.includes(me.pid));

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

  $effect(() => {
    if (awake) return holdAwake();
  });

  $effect(() => {
    if (fixed || !v || phone.link !== 'live') return;
    const ids = [...new Set(artIds(v))].filter((id) => !art[id]);
    if (!ids.length) return;
    const request = () => ids.forEach((id) => phone.ask({ t: 'art?', id }));
    request();
    const interval = setInterval(request, 1500);
    return () => clearInterval(interval);
  });

  function send(m: Action) {
    if (sent?.at === m.at || v?.paused || v?.spectator) return;
    if (fixed) demoSent = { at: m.at };
    else {
      phone.sent = { at: m.at };
      phone.send(m);
    }
  }
</script>

{#if !fixed}<Moments mine={v && me && !v.spectator ? { seat: `${roomCode}/${me.pid}`, step: v.at, need: sent?.at !== v.at && (!!v.draw || !!v.vote || !!v.options), done: sent?.at === v.at, score: me.score } : null} after={v?.result ? 500 + 220 * (v.result.votes[0] + v.result.votes[1]) : undefined} />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="brawl" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else}
  <Screen title={gameName('brawl')} onback={() => fixed ? back('/brawl') : hosted ? hosted.back() : (leaving = true)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    <div class="play">
      {#if !fixed && phone.link !== 'live'}<p role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      {#if v.spectator}
        <p class="me"><b>Spectator</b> · Room {roomCode}</p>
      {:else if me && !v.draw}
        <p class="me"><b><Face name={me.name} />{me.name}</b> · {me.score.toLocaleString()} pts · Room {roomCode}</p>
      {/if}
      {#if v.phase === 'lobby' && !v.spectator}
        <p class="big">You’re in!</p>
        {#if !isLeader}<p class="muted">Waiting for the game to start.</p>{/if}
      {:else if lateJoiner}
        <p class="muted">{v.round < 2 ? 'You joined after the drawings were handed out: you’ll vote on these bouts and draw next round.' : 'You joined during the last round: you’ll vote on these bouts.'}</p>
      {/if}
      <div class="heading">
        <div>
          <p>{v.round ? `Round ${v.round} · ` : ''}{phaseLabel(v)}</p>
          {#if v.title && v.phase !== 'title'}<h3>{v.title}</h3>{/if}
        </div>
        <Timer left={remaining} total={v.total} paused={v.paused} size={46} />
      </div>
      {#if hosted}{@render hosted.tools()}
      {:else if phone.link === 'live' && isLeader}
        <nav aria-label="Host controls">
          {#if v.phase === 'lobby'}
            {#if v.lendPending}
              <p role="status">The host is picking the packs…</p>
            {:else}
              <Button disabled={!v.canStart} onclick={() => sendHost('start')}>Start game</Button>
            {/if}
          {:else if v.canRematch}
            <Button onclick={() => sendHost('rematch')}>Rematch</Button>
          {:else}
            {#if v.canResume}
              <Button onclick={() => sendHost('resume')}>Resume</Button>
            {:else if v.canPause}
              <Button variant="secondary" onclick={() => sendHost('pause')}>Pause</Button>
            {/if}
            {#if v.canNext}
              {#if v.phase === 'draw' || v.phase === 'challenge' || v.phase === 'vote'}
                <Button variant="secondary" onclick={() => sendHost('skip')}>
                  {v.phase === 'vote' ? 'End voting' : 'End drawing'}
                </Button>
              {:else}
                <Button variant="secondary" onclick={() => sendHost('next')}>Next</Button>
              {/if}
            {/if}
          {/if}
        </nav>
      {/if}
      {#if v.paused}<p class="paused" role="status">Game paused</p>{/if}
      {#if v.spectator}<Stage {v} {art} />{:else if v.draw}
        {@const at = v.at}
        {#key v.draw.id}
          <PhoneDraw {v} {art} expired={remaining === 0} demo={!!fixed} ondraw={(name, d) => send({ t: 'draw', at, name, d })} />
        {/key}
      {:else}
        {@const at = v.at}
        <Stage v={sent?.at === at ? { ...v, vote: false, options: undefined } : v} {art}
          onvote={(side) => send({ t: 'vote', at, side })}
          ontag={(id) => send({ t: 'tag', at, id })} />
      {/if}
    </div>
  </Screen>
{/if}
{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && !v.spectator && v.phase !== 'lobby' && v.phase !== 'over' ? 'You won’t get any more turns. You can rejoin with the same code and keep your score.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { phone.leave(); gallery.art = {}; back('/brawl'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; gap: var(--s-2); padding-bottom: var(--s-4); }
  nav { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .paused {
    padding: calc(var(--safe-top) + var(--s-2)) calc(var(--safe-right) + var(--s-3))
      calc(var(--safe-bottom) + var(--s-2)) calc(var(--safe-left) + var(--s-3));
    background: var(--surface); border-radius: var(--r-md); text-align: center;
  }
  .heading { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .heading h3 { font-size: clamp(1.25rem, calc(5vw * var(--text-scale)), 2rem); }
  .heading p { color: var(--text-dim); }
  .me { color: var(--text-dim); overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  .big { font: 800 1.8rem / 1.15 var(--font-display); }
</style>
