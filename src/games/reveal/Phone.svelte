<script lang="ts">
  import Moments from '../../components/room/Moments.svelte';
  import Face from '../../components/Face.svelte';
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import Canvas from '../../components/draw/Canvas.svelte';
  import HostTools from '../../components/room/HostTools.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Popup from '../../components/Popup.svelte';
  import JoinRoom from '../../components/room/JoinRoom.svelte';
  import LobbySeats from '../../components/room/LobbySeats.svelte';
  import SeatWait from '../../components/room/SeatWait.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import Screen from '../../components/Screen.svelte';
  import type { Drawing } from '../../lib/ink';
  import { back, route } from '../../lib/router.svelte';
  import { sfx } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import { demo } from './demo';
  import { phaseLabel, progress } from './labels';
  import { hostCmd, phone, picture, refusals, sendDraw, sendGuess } from './player.svelte';
  import Rules from './Rules.svelte';
  import Standings from './Standings.svelte';
  import { GUESS_MAX, MIN_PLAYERS, NAME_MAX } from './state';
  import type { PhoneView } from './view';
  import type { Hosted } from '../../lib/room/hosted';
  import PhonePicture from './PhonePicture.svelte';

  /** On the device that opened the room: the host's buttons take the place of the phone leader's. */
  let { hosted }: { hosted?: Hosted } = $props();

  const fixed = $derived(route.params.get('demo'));
  const code = $derived(route.params.get('code') ?? '');
  const v = $derived<PhoneView | null>(
    fixed ? (fixed === 'join' ? null : (demo(fixed, true) as PhoneView)) : phone.view,
  );
  let now = $state(Date.now());
  const remaining = $derived(fixed ? v?.left ?? null : phone.left(now));
  const pid = $derived(fixed ? 'a' : phone.me?.pid ?? '');
  const me = $derived(v?.players.find((p) => p.pid === pid));
  const isLeader = $derived(!!v && !v.spectator && v.hostPid === pid);
  const nameOf = $derived((id: string) => v?.players.find((p) => p.pid === id)?.name ?? 'Player');

  let leaving = $state(false);
  let guessText = $state('');
  let draft = $state<Drawing>([]);
  let drawSubmitted = $state(false);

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

  // Reset per-round local draft inputs when moving phases or rounds.
  let phaseKey = '';
  $effect(() => {
    if (!v) return;
    const nextKey = `${v.phase}:${v.round}`;
    if (nextKey !== phaseKey) {
      phaseKey = nextKey;
      untrack(() => {
        guessText = '';
        if (v.phase !== 'reveal' && v.phase !== 'roundEnd') picture.now = null;
        if (v.phase !== 'draw') {
          draft = [];
          drawSubmitted = false;
        }
      });
    }
  });

  // Clear local submission flag if the host refused it.
  $effect(() => {
    if (refusals.count) untrack(() => { drawSubmitted = false; });
  });

  const awake = $derived(!fixed && ['live', 'joining', 'lost'].includes(phone.link));
  $effect(() => {
    if (awake) return holdAwake();
  });

  function submitGuess(e: SubmitEvent) {
    e.preventDefault();
    if (!v || v.phase !== 'reveal' || v.paused || v.spectator || v.you.solved || v.you.isAuthor) return;
    const clean = guessText.trim();
    if (!clean) return;
    sfx.tap();
    guessText = '';
    if (!fixed) sendGuess(clean, v.round);
  }

  function submitDrawing() {
    if (!v || v.phase !== 'draw' || v.paused || !draft.length || drawSubmitted) return;
    sfx.tap();
    drawSubmitted = true;
    if (!fixed) sendDraw(draft);
  }
</script>

{#if !fixed}<Moments mine={v && me && !v.spectator ? { seat: `${phone.me?.code}/${pid}`, step: `${v.phase}:${v.round}`, need: (v.phase === 'draw' && !!v.drawPrompt && !drawSubmitted) || (v.phase === 'reveal' && !v.you.solved && !v.you.isAuthor), done: v.phase === 'draw' && drawSubmitted, score: me.score } : null} said="Sent" />{/if}
{#if !fixed}<SeatWait link={phone} />{/if}

{#if !v || (!fixed && phone.stopped)}
  {#key code}
    <JoinRoom
      game="reveal"
      {phone}
      nameMax={NAME_MAX}
      rules={Rules}
      code={code || phone.me?.code || ''}
      fixed={!!fixed}
      allowSpectate={true}
    />
  {/key}
{:else}
  <Screen title={gameName('reveal')} onback={() => hosted ? hosted.back() : fixed ? back('/reveal') : (leaving = true)}>
    {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}

    <div class="play" inert={v.paused}>
      {#if !fixed && phone.link !== 'live'}
        <p class="lost" role="status">{phone.trouble || 'Reconnecting…'}</p>
      {/if}

      <div class="me">
        <p>
          {#if v.spectator}
            <b>👀 Spectating</b>
          {:else if me}
            <b><Face name={me.name} />{me.name}</b> · {me.score} pts
          {/if}
          {#if progress(v)} · {progress(v)}{:else} · Room {fixed ? 'DEMO' : phone.me?.code ?? ''}{/if}
        </p>
        <Timer left={remaining} total={v.total} paused={v.paused} size={46} />
      </div>

      {#if hosted}{@render hosted.tools()}
      {:else if !fixed && isLeader && v.phase !== 'lobby' && v.phase !== 'over'}
        <div class="leader-controls"><HostTools>
          <Button size="sm" variant="secondary" onclick={() => hostCmd('pause')}>Pause</Button>
          <Button size="sm" variant="secondary" onclick={() => hostCmd('skip')}>Skip</Button></HostTools>
        </div>
      {/if}

      {#if v.phase === 'lobby'}
        <h2>{v.spectator ? 'Watching the room' : 'You’re in!'}</h2>
        <p class="muted">The picture shows up right here. The host starts the game.</p>
        <LobbySeats players={v.players} />
        {#if isLeader && v.players.length >= MIN_PLAYERS}
          <Button size="lg" onclick={() => { if (!fixed) hostCmd('start'); }}>Start game</Button>
        {/if}

      {:else if v.phase === 'draw'}
        {#if v.spectator}
          <h2>Players are drawing…</h2>
          <p class="muted">Drawings submitted · {v.drawnCount}</p>
        {:else if v.drawPrompt && !drawSubmitted}
          <div class="prompt-box">
            <span class="muted">Your secret word</span>
            <h2>{v.drawPrompt}</h2>
          </div>
          <Canvas drawing={draft} onchange={(d) => (draft = d)} disabled={v.paused} eraser label="Draw your secret word" />
          <Button size="lg" disabled={!draft.length || v.paused} onclick={submitDrawing}>Submit drawing</Button>
        {:else}
          <h2>Drawing sent!</h2>
          <p class="muted">Waiting for everyone else to finish ({v.drawnCount} submitted).</p>
        {/if}

      {:else if v.phase === 'reveal'}
        <PhonePicture {v} demo={!!fixed} />
        <div class="stage-bar">
          <span class="pill">Stage {v.stage + 1} / {v.totalStages}</span>
          {#if v.hint}<span class="pill hint">Hint: <strong>{v.hint}</strong></span>{/if}
        </div>

        <div class="word-shape" aria-label="Word hint">
          {#each [...v.wordShape] as ch, idx (idx)}
            <span class:space={ch === ' '}>{ch === ' ' ? '\u00A0' : ch}</span>
          {/each}
        </div>

        {#if v.spectator}
          <p class="status-box">Watching round {v.round} · {v.solvedPids.length} solved so far.</p>
        {:else if v.you.isAuthor}
          <div class="status-box author">
            <h2>{phaseLabel(v)}</h2>
            <p class="muted">Sit back while everyone tries to guess your drawing!</p>
          </div>
        {:else if v.you.solved}
          <div class="status-box solved">
            <h2>Got it! +{v.you.points} pts</h2>
            <p class="muted">Keep quiet while the rest of the room guesses.</p>
          </div>
        {:else}
          <form class="guess-form" onsubmit={submitGuess}>
            <input
              bind:value={guessText}
              maxlength={GUESS_MAX}
              placeholder="What is it?"
              autocomplete="off"
              autocapitalize="off"
              aria-label="Your guess"
            />
            <Button size="sm" type="submit" disabled={!guessText.trim() || v.paused}>Guess</Button>
          </form>
          {#if v.you.lastNote === 'close'}
            <p class="note close" role="status">So close! Try tweaking your spelling.</p>
          {:else if v.you.lastNote === 'miss'}
            <p class="note miss" role="status">Not quite — keep looking and guess again!</p>
          {/if}
        {/if}

        {#if v.feed.length}
          <ul class="feed">
            {#each [...v.feed].reverse().slice(0, 6) as entry, idx (`${entry.pid}-${entry.at}-${idx}`)}
              <li class:close={entry.close}>
                <b><Face name={nameOf(entry.pid)} />{nameOf(entry.pid)}</b>
                <span>{entry.text}</span>
              </li>
            {/each}
          </ul>
        {/if}

        <ul class="mini-scores">
          {#each [...v.players].sort((a, b) => b.score - a.score) as p (p.pid)}
            <li class:solved={p.solved} class:me-row={p.pid === pid}>
              <span>{p.solved ? '✓ ' : ''}<Face name={p.name} />{p.name}</span>
              <b>{p.score}</b>
            </li>
          {/each}
        </ul>

      {:else if v.phase === 'roundEnd'}
        <PhonePicture {v} demo={!!fixed} />
        <div class="answer-box">
          <span class="muted">The answer was</span>
          <h2>{v.answer}</h2>
          {#if !v.spectator && v.solved[pid]}
            <p class="good">You scored +{v.solved[pid].points} pts!</p>
          {/if}
        </div>
        <ul class="mini-scores">
          {#each v.standings as p (p.pid)}
            <li class:solved={!!v.solved[p.pid]} class:me-row={p.pid === pid}>
              <span><Face name={p.name} />{p.name}{#if v.solved[p.pid]} <small class="good">+{v.solved[p.pid].points}</small>{/if}</span>
              <b>{p.score}</b>
            </li>
          {/each}
        </ul>

      {:else if v.phase === 'over'}
        <Standings players={v.standings} rounds={v.rounds} you={pid} />
        {#if isLeader && !hosted}
          <Button size="lg" onclick={() => { if (!fixed) hostCmd('rematch'); }}>Play again</Button>
        {/if}
      {/if}

      {#if !hosted}<Button variant="ghost" onclick={() => (leaving = true)} tip="Leaves after asking; the same code lets you back in">Leave room</Button>{/if}
    </div>

    {#if v.paused}
      <div class="paused" role="status">
        <div>
          <h2>Paused</h2>
          {#if hosted || (!fixed && isLeader)}
            <Button onclick={() => (hosted ? hosted.resume() : hostCmd('pause'))}>Resume</Button>
          {:else}
            <p>Waiting for the host to resume.</p>
          {/if}
        </div>
      </div>
    {/if}
  </Screen>
{/if}

{#if leaving}
  <Popup title="Leave the room?" onclose={() => (leaving = false)}>
    <p>{v && v.phase !== 'lobby' && v.phase !== 'over' ? 'You can rejoin with the same code and keep your points.' : 'You can rejoin with the same code.'}</p>
    <Button variant="danger" onclick={() => { if (!fixed) phone.leave(); back('/reveal'); }}>Leave</Button>
    <Button variant="secondary" onclick={() => (leaving = false)}>Stay</Button>
  </Popup>
{/if}

<style>
  .play { display: grid; gap: var(--s-3); padding-bottom: var(--s-4); }
  .me { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); color: var(--text-dim); }
  .me p { margin: 0; overflow-wrap: anywhere; }
  .me b { color: var(--accent); font-family: var(--font-display); }
  h2 { margin: 0; overflow-wrap: anywhere; }
  .lost { padding: var(--s-2) var(--s-3); text-align: center; border-radius: var(--r-md); background: var(--surface); }

  .prompt-box {
    text-align: center; padding: var(--s-3); border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 14%, var(--surface));
    border: 2px solid var(--accent);
  }
  .prompt-box h2 { color: var(--accent); margin-top: var(--s-1); }

  .stage-bar { display: flex; flex-wrap: wrap; gap: var(--s-2); justify-content: center; }
  .pill {
    padding: var(--s-1) var(--s-3); border-radius: var(--r-pill);
    background: var(--surface); border: 1px solid var(--line); font-weight: 700;
  }
  .pill.hint { border-color: var(--accent); color: var(--accent); }

  .word-shape {
    display: flex; flex-wrap: wrap; justify-content: center; gap: 4px;
    padding: var(--s-3); border-radius: var(--r-md); background: var(--surface);
    font: 800 1.35rem / 1.1 var(--font-display); letter-spacing: 0.08em;
  }
  .word-shape span { min-width: 0.85ch; text-align: center; }
  .word-shape span.space { min-width: 1.3ch; }

  .guess-form { display: flex; gap: var(--s-2); }
  .guess-form input { flex: 1; min-width: 0; min-height: 48px; }
  .note { margin: 0; text-align: center; font-weight: 700; padding: var(--s-2) var(--s-3); border-radius: var(--r-md); }
  .note.close { background: color-mix(in srgb, var(--c-gold) 18%, var(--surface)); color: var(--c-gold); }
  .note.miss { background: var(--surface); color: var(--text-dim); }

  .status-box, .answer-box {
    display: grid; gap: var(--s-1); text-align: center; padding: var(--s-4);
    border-radius: var(--r-lg); background: var(--surface); border: 2px solid var(--line);
  }
  .status-box.solved { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 14%, var(--surface)); }
  .status-box.solved h2 { color: var(--c-good); }
  .status-box.author, .answer-box { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
  .answer-box h2 { color: var(--accent); font-size: clamp(1.4rem, 5vw, 2rem); }
  .good { color: var(--c-good); font-weight: 700; margin: 0; }

  .feed { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-1); }
  .feed li { display: flex; gap: var(--s-2); padding: var(--s-2) var(--s-3); border-radius: var(--r-sm); background: var(--bg-sunk); font-size: 0.92rem; }
  .feed li.close { color: var(--c-gold); font-weight: 700; }
  .feed b { color: var(--accent); flex: none; }
  .feed span { overflow-wrap: anywhere; }

  .mini-scores { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-1); }
  .mini-scores li {
    display: flex; justify-content: space-between; align-items: center;
    padding: var(--s-2) var(--s-3); border-radius: var(--r-sm); background: var(--surface);
  }
  .mini-scores li.me-row { outline: 2px solid var(--accent); }
  .mini-scores li.solved span { color: var(--c-good); font-weight: 700; }
  .mini-scores small { font-size: 0.85rem; }

  .leader-controls { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .paused {
    padding: max(var(--s-4), var(--safe-top)) max(var(--s-4), var(--safe-right)) max(var(--s-4), var(--safe-bottom)) max(var(--s-4), var(--safe-left));
    position: fixed; inset: 0; z-index: var(--z-overlay); display: grid; place-items: center;
    background: color-mix(in srgb, var(--bg) 85%, transparent);
  }
  .paused > div { display: grid; gap: var(--s-2); text-align: center; padding: var(--s-5); background: var(--surface); border-radius: var(--r-lg); }
</style>
