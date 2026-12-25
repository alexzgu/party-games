<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
  import Face from '../../components/Face.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Screen from '../../components/Screen.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import { back, route } from '../../lib/router.svelte';
  import { holdAwake } from '../../lib/wakelock';
  import { demo, demoStart } from './demo';
  import { command, phone, refusals, type Played } from './player.svelte';
  import { listed, nameIn } from './labels';
  import type { ToHost } from './protocol';
  import Answers from './Answers.svelte';
  import HostStage from './HostStage.svelte';
  import { MIN_PLAYERS } from './logic';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import { NAME_MAX } from './logic';
  import PhoneHand from './PhoneHand.svelte';
  import PhonePick from './PhonePick.svelte';
  import PromptCard from './PromptCard.svelte';
  import Rules from './Rules.svelte';
  import Seats from './Seats.svelte';
  import Standings from './Standings.svelte';
  import type { Hosted } from '../../lib/room/hosted';

  /** On the device that opened the room: the host's buttons take the place of the phone leader's. */
  let { hosted }: { hosted?: Hosted } = $props();

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived(fixed ? fixed === 'join' ? null : demo(fixed, true) : phone.view);
  const start = $derived(demoStart(fixed));
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  let leaving = $state(false);
  /** A demo's own taps (it has no room); a real phone's live on its link, which drops them with the seat. */
  let demoSent = $state<Played | null>(null);
  /** The phase (`at`) this phone has just played, picked or voted in, with what it played: shown at once, before the host answers. */
  const sent = $derived(fixed ? demoSent : phone.sent);
  const mark = (s: Played | null) => { if (fixed) demoSent = s; else phone.sent = s; };
  const pid = $derived(fixed ? 'a' : phone.me?.pid ?? '');
  const me = $derived(v?.players.find((p) => p.pid === pid));
  const name = $derived(v ? nameIn(v) : () => '');
  /** This phone's last tap still stands: for a played answer, until the host's view has it (then another may follow). */
  const done = $derived(!!v && sent?.at === v.at && !(v.phase === 'answer' && sent.n !== undefined && sent.n < (v.played?.length ?? 0)));
  /** This player's answers so far, one just sent included. */
  const played = $derived([...(v?.played ?? []), ...(done && sent?.texts ? [sent.texts] : [])]);
  /** The hand is open for an answer. */
  const answering = $derived(!!v?.more && !done);
  const isHost = $derived(!fixed && phone.link === 'live' && !v?.spectator && pid === v?.hostPid);
  const judging = $derived(!!v?.judges?.includes(pid));
  const judges = $derived((v?.judges ?? []).filter((p) => v?.phase !== 'judge' || !v.progress?.includes(p)).map(name));
  const picking = $derived(judging && !done && !v?.progress?.includes(pid));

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
  // A play, pick or vote the host turned down (a stale hand, say): back to choosing.
  $effect(() => {
    if (refusals.count) untrack(() => mark(null));
  });
  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  function send(m: ToHost, texts?: string[]) {
    if (!v || v.paused) return;
    if (m.t === 'play' || m.t === 'done' || m.t === 'pick' || m.t === 'vote') {
      if (done) return;
      mark({ at: m.at, texts, ...(m.t === 'play' ? { n: m.n } : {}) });
    }
    if (!fixed) phone.send(m);
  }
  const trade = (cards: number[], free: boolean) => send({ t: 'trade', n: v?.traded ?? 0, cards, free });
</script>

{#snippet hand(withPrompt: boolean)}
  {#if v?.hand?.length}
    {@const at = v.at}
    {@const n = v.played?.length ?? 0}
    {#key `${at}:${v.traded}:${n}:${refusals.count}`}
      <PhoneHand hand={v.hand} prompt={withPrompt ? v.prompt : undefined} picks={v.picks} canTrade={!!v.trade} canSwap={!!v.swap} disabled={v.paused}
        start={start.cards} startTyped={start.typed} startTrading={start.trading}
        onplay={(cards, texts) => send({ t: 'play', at, n, cards, texts }, cards.map((c, i) => texts[i] || v.hand?.find((x) => x.id === c)?.text || ''))}
        ontrade={trade} onstop={withPrompt && n ? () => send({ t: 'done', at }) : undefined} />
    {/key}
  {/if}
{/snippet}

{#if !fixed}<Moments mine={v && me && !v.spectator ? { seat: `${phone.me?.code}/${pid}`, step: v.at, need: answering || picking || (!!v.canVote && !v.hasVoted && !done), done, score: me.score } : null} />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}<JoinRoom game="hand" {phone} nameMax={NAME_MAX} rules={Rules} code={code || phone.me?.code || ''} fixed={!!fixed} allowSpectate />{/key}
{:else}
  <Screen title={gameName('hand')} onback={() => fixed ? back('/hand') : hosted ? hosted.back() : (leaving = true)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}
    {#if hosted}{@render hosted.tools()}
    {:else if isHost && !v.paused}
      {@const at = v.at}
      <div class="controls">
        {#if v.phase === 'lobby'}
          <Button disabled={v.players.length < MIN_PLAYERS} onclick={() => command('start', at)}>Start</Button>
          {#if v.confirmPacks}<p role="status">The host is picking the packs…</p>{/if}
        {:else if v.phase === 'over'}
          <Button onclick={() => command('rematch', at)}>Rematch</Button>

        {:else}
          <HostTools><Button size="sm" variant="secondary" onclick={() => command('next', at)}>{v.phase !== 'judge' ? 'Next' : v.progress?.length ? 'End judging' : 'Switch to room vote'}</Button>
          <Button size="sm" variant="secondary" onclick={() => command('pause', at)}>Pause</Button></HostTools>
        {/if}
      </div>
    {/if}
    {#if v.spectator}
      <p>Watching · {v.spectators} {v.spectators === 1 ? 'spectator' : 'spectators'}</p>
      {#if phone.link !== 'live'}<p role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
      {#if v.phase === 'lobby'}<Seats {v} />{:else}<HostStage v={{ ...v, left: remaining }} />{/if}
      <Button variant="ghost" onclick={() => (leaving = true)}>Leave room</Button>
    {:else}
      <div class="play" inert={v.paused}>
        {#if !fixed && phone.link !== 'live'}<p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>{/if}
        <div class="me">
          <p>{#if me}<b><Face name={me.name} />{me.name}</b> · {me.score} {me.score === 1 ? 'point' : 'points'}{' · '}{/if}{v.round ? `Round ${v.round} · first to ${v.target}` : `Room ${fixed ? 'HNDZ' : phone.me?.code ?? ''}`}</p>
          <Timer left={remaining} total={v.total} paused={v.paused} size={46} />
        </div>
        {#if v.phase === 'lobby'}
          <h2>You’re in!</h2>
          <p class="muted">{isHost ? 'You can start when everyone is ready.' : 'Waiting for the host to start.'}</p>
          <Seats {v} />
        {:else if v.phase === 'answer' && v.prompt}
          {#if judging}
            <h2>{judges.length > 1 ? 'You’re a judge' : 'You’re the judge'}</h2>
            <p class="muted">{judges.length > 1 ? `${listed(judges)} judge this one. Each of you picks a favorite.` : 'Everyone else is playing a card. You’ll pick the funniest.'}</p>
            <PromptCard prompt={v.prompt} />
            <Seats {v} />
            {@render hand(false)}
          {:else if answering && !played.length}
            {@render hand(true)}
          {:else if answering}
            <h2>Play another?</h2>
            <p class="muted">{played.length} of {v.each} played. Same prompt, one more shot at it.</p>
            {@render hand(true)}
          {:else if played.length}
            <h2>Played</h2>
            {#each played as texts, i (i)}<PromptCard prompt={v.prompt} answers={texts} label={played.length > 1 ? `Answer ${i + 1}` : 'Your answer'} size={played.length > 1 ? 'sm' : 'md'} />{/each}
            <Seats {v} />
            {#if v.trade || v.swap}{@render hand(false)}{/if}
          {:else if !v.answering?.includes(pid)}
            <h2>You’re in from the next prompt</h2>
            <p class="muted">You joined after this prompt was dealt.</p>
            <PromptCard prompt={v.prompt} />
            <Seats {v} />
            {@render hand(false)}
          {:else}
            <h2>Sitting this one out</h2>
            <PromptCard prompt={v.prompt} />
            <Seats {v} />
          {/if}
        {:else if (v.phase === 'judge' || v.phase === 'vote') && v.prompt && v.answers}
          {@const at = v.at}
          {#if v.phase === 'judge' && picking}
            <h2>Pick the funniest</h2>
            <p class="muted">Tap one to show it to everyone and read it out. Then pick.</p>
            <PhonePick prompt={v.prompt} answers={v.answers} selected={v.spotlight} confirm="Pick" disabled={v.paused}
              onselect={(i) => send({ t: 'spot', at, i })} onconfirm={(i) => send({ t: 'pick', at, i })} />
          {:else if v.phase === 'vote' && v.canVote && !v.hasVoted && !done}
            <h2>Vote for the funniest</h2>
            <p class="muted">{v.judges?.length ? 'The judge isn’t here, so everyone who played votes.' : 'No judge: the whole room votes.'} Not for your own.</p>
            <PhonePick prompt={v.prompt} answers={v.answers} mine={v.mine} confirm="Vote" disabled={v.paused}
              onconfirm={(i) => send({ t: 'vote', at, i })} />
          {:else}
            <h2>{v.phase === 'vote' ? `Voting · ${v.progress?.length ?? 0} voted` : judging ? 'Picked' : `${listed(judges)} ${judges.length === 1 ? 'is' : 'are'} judging`}</h2>
            <Answers prompt={v.prompt} answers={v.answers} spotlight={v.spotlight} mine={v.mine} {name} />
          {/if}
        {:else if v.phase === 'reveal' && v.prompt && v.answers && v.winners?.length}
          {@const wins = v.winners.map((i) => v.answers![i])}
          {@const by = [...new Set(wins.map((w) => w.by ?? ''))]}
          <h2 class="win">{by.length > 1 ? `${listed(by.map((p) => p === pid ? 'You' : name(p)))} score` : by[0] === pid ? 'You win the point!' : `${name(by[0])} ${by[0] === 'house' ? 'wins' : 'wins the point'}`}</h2>
          {#each wins as won, i (i)}<PromptCard prompt={v.prompt} answers={won.texts} />{/each}
          {#if v.answers.length > 1}<Answers prompt={v.prompt} answers={v.answers} winners={v.winners} votes={v.votes} noun={v.voted ? 'vote' : 'pick'} {name} />{/if}
          {#if v.trade}{@render hand(false)}{/if}
        {:else if v.phase === 'over'}
          <Standings {v} {name} you={pid} />
        {/if}
        {#if !hosted}<Button variant="ghost" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>{/if}
      </div>
    {/if}
    {#if v.paused && !v.spectator}
      {@const at = v.at}
      <div class="paused"><div>
        <h2 role="status">Paused</h2>
        {#if hosted}<Button onclick={hosted.resume}>Resume</Button>
        {:else if isHost}<Button onclick={() => command('resume', at)}>Resume</Button>
        {:else}<p>Waiting for the host to resume.</p>{/if}
      </div></div>
    {/if}
  </Screen>
{/if}
{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && !v.spectator && v.phase !== 'lobby' && v.phase !== 'over' ? 'Your cards go back in the deck. You can rejoin with the same code and keep your points.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/hand'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); }
  .play { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  h2 { overflow-wrap: anywhere; }
  .win { color: var(--accent); }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }
  .paused { position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center; background: color-mix(in srgb, var(--bg) 85%, transparent); padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left)); }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
</style>
