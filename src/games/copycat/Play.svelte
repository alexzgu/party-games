<script lang="ts">
  // The pads. The disc in the middle says whose turn it is and what to do, and is the button for
  // "ready", so the last player's extra tap never counts as the next one's. The rules are in logic.ts;
  // this plays the pattern, lights the pads and keeps score.
  import { onDestroy } from 'svelte';
  import ArcadeShell from '../../components/ArcadeShell.svelte';
  import Button from '../../components/Button.svelte';
  import { faceOf } from '../../lib/faces.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { TAP_GUARD_MS } from '../../lib/tapGuard';
  import { holdAwake } from '../../lib/wakelock';
  import Avatar from '../quick/Avatar.svelte';
  import Confetti from '../quick/Confetti.svelte';
  import Rules from './Rules.svelte';
  import { carryOn, newGame, pace, places, ready, shown, tap, winner, type Game, type Pad } from './logic';
  import { tone } from './sounds';
  import { loadBest, recordBest, saveGame } from './store';

  let { title, first, onleave }: { title: string; first: Game; onleave: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let game = $state.raw(first);
  let lit = $state<Pad | null>(null);
  let best = $state(loadBest());
  let newBest = $state(false);
  /** The pattern stopped part way (the rules opened, the page was hidden): it plays again from the start. */
  // svelte-ignore state_referenced_locally
  let held = $state(first.phase === 'show');

  const phase = $derived(game.phase);
  const who = $derived(game.players[game.turn]);
  const right = $derived(phase === 'missed' ? game.pattern[game.at] : null);
  const open = $derived(phase === 'repeat' || phase === 'add');
  const left = $derived(game.pattern.length - game.at);
  const SHAPES = ['M50 14 90 84 10 84z', 'M18 18h64v64H18z', 'M50 8 92 50 50 92 8 50z', 'M50 12a38 38 0 1 0 .01 0z'];
  const NAMES = ['Green triangle', 'Red square', 'Yellow diamond', 'Blue circle'];

  let timers: ReturnType<typeof setTimeout>[] = [];
  const stop = () => { timers.forEach(clearTimeout); timers = []; lit = null; };
  const later = (ms: number, what: () => void) => void timers.push(setTimeout(what, ms));

  /** Lights a pad and sounds it. */
  function light(pad: Pad, ms: number) {
    lit = pad;
    tone(pad, ms / 1000 + 0.06);
    later(ms, () => { if (lit === pad) lit = null; });
  }

  function playPattern(wait: number) {
    stop();
    held = false;
    const { lit: on, gap } = pace(game.pattern.length);
    game.pattern.forEach((pad, i) => later(wait + i * (on + gap), () => light(pad, on)));
    later(wait + game.pattern.length * (on + gap), () => (game = shown(game)));
  }

  let guarded = 0;
  function goReady() {
    // The disc turns into "ready" right where a thumb may still be tapping.
    if (performance.now() < guarded) return;
    unlockAudio();
    haptic.light();
    if (held) return playPattern(400);
    if (phase === 'missed') return next();
    if (phase !== 'gate') return;
    sfx.tap();
    game = ready(game);
    if (game.phase === 'show') playPattern(500);
  }

  function press(pad: Pad) {
    if (!open) return;
    unlockAudio();
    stop();
    const was = game;
    game = tap(game, pad);
    haptic.light();
    if (game.phase === 'missed') {
      sfx.buzzer();
      haptic.pass();
      guarded = performance.now() + 700;
      return;
    }
    light(pad, 200);
    if (game.phase === 'show') playPattern(1000);
    else if (game.phase === 'add') later(240, sfx.correct);
    else if (was.phase === 'add') guarded = performance.now() + TAP_GUARD_MS;
  }

  function next() {
    game = carryOn(game);
    guarded = performance.now() + TAP_GUARD_MS;
    if (game.phase === 'over') finish();
  }

  function finish() {
    const w = winner(game);
    if (game.solo) {
      const n = game.players[0].best;
      newBest = recordBest(n);
      best = loadBest();
      if (newBest) sfx.win();
      if (n) record({ game: 'copycat', packs: [], title: `Solo: a pattern of ${n}${newBest ? ' (New best!)' : ''}`, scores: [{ name: 'Solo', score: n }] });
      return;
    }
    sfx.win();
    haptic.end();
    if (w === null) return;
    record({
      game: 'copycat', packs: [], title: `${game.players[w].name} won at a pattern of ${game.pattern.length}`,
      scores: places(game).map((i) => ({ name: game.players[i].name, score: game.players[i].best })),
      details: ['Players are in the order they lasted; each number is the longest pattern they repeated.'],
    });
  }

  function again() {
    const { solo, remind, players } = game;
    const order = places(game);
    // Whoever went out first starts the next one.
    const lead = solo ? 0 : order[order.length - 1];
    const names = solo ? [] : players.map((_, i) => players[(lead + i) % players.length].name);
    newBest = false;
    guarded = 0;
    game = newGame(names, { remind, lives: game.lives });
  }

  const hold = () => { if (phase === 'show') { stop(); held = true; } };
  function onkeydown(e: KeyboardEvent) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
    const pad = ['1', '2', '3', '4'].indexOf(e.key);
    if (pad >= 0) press(pad as Pad);
    else if (e.key === ' ' && phase !== 'over' && !(e.target as Element | null)?.closest?.('button')) { e.preventDefault(); goReady(); }
  }
  const hidden = () => { if (document.hidden) hold(); };

  const live = $derived(!held && (phase === 'show' || open));
  $effect(() => saveGame(game));
  $effect(() => { if (live) return stepAside(); });
  $effect(() => holdAwake() ?? undefined);
  onDestroy(stop);
</script>

<svelte:window {onkeydown} />
<svelte:document onvisibilitychange={hidden} />

<ArcadeShell {title} onback={onleave} backLabel="Leave the game" onrules={hold}>
  {#snippet rules()}<Rules />{/snippet}
  {#snippet hud()}
    {#if game.solo}
      <div class="stat"><span>Pattern</span><b>{game.pattern.length}</b></div>
      <div class="stat"><span>Best</span><b>{Math.max(best, game.players[0].best)}</b></div>
    {:else}
      <ul class="people" aria-label="Players">
        {#each game.players as p, i (p.name)}
          <li class:now={i === game.turn && phase !== 'over'} class:gone={p.lives <= 0} aria-current={i === game.turn && phase !== 'over' ? 'true' : undefined}>
            <span aria-hidden="true">{p.lives > 0 ? faceOf(p.name) : '💀'}</span>
            <b>{p.name}</b>
            {#if game.lives > 1 && p.lives > 0}<small aria-label="{p.lives} {p.lives === 1 ? 'life' : 'lives'}">{'♥'.repeat(p.lives)}</small>{/if}
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}

  <div class="pads" class:open class:quiet={phase === 'gate' || phase === 'over'}>
    {#each SHAPES as d, i (i)}
      <button class="pad p{i}" class:lit={lit === i || right === i} class:wrong={phase === 'missed' && game.wrong === i} style:--pad="var(--pad-{i + 1})"
        aria-label={NAMES[i]} aria-disabled={!open} onpointerdown={(e) => { if (e.button === 0) press(i as Pad); }} onclick={(e) => { if (e.detail === 0) press(i as Pad); }}>
        <svg viewBox="0 0 100 100" aria-hidden="true"><path {d} /></svg>
      </button>
    {/each}
    <div class="hub">
      {#if held}
        <button class="disc" onclick={goReady}><b>Play it again</b><small>from the start</small></button>
      {:else if phase === 'gate'}
        {#key game.turn}
          <button class="disc pop-in" onclick={goReady}>
            {#if game.solo}<b>Start</b><small>Watch, then copy</small>
            {:else}
              <Avatar name={who.name} index={game.turn} size={44} />
              <b class="name">{who.name}</b>
              <small>{game.pattern.length ? 'Tap when ready' : 'Tap to start'}</small>
            {/if}
          </button>
        {/key}
      {:else if phase === 'missed'}
        <button class="disc bad pop-in" onclick={goReady}><b>Nope!</b><small>{game.solo ? 'It was the lit one' : who.lives > 0 ? `${who.name}: ${who.lives} left` : `${who.name} is out`}</small><small class="go">Next ›</small></button>
      {:else if phase !== 'over'}
        <div class="disc" role="status">
          {#if phase === 'show'}<b>Watch</b><small>{game.pattern.length} tap{game.pattern.length === 1 ? '' : 's'}</small>
          {:else if phase === 'add'}<b>Add one</b><small>Tap any pad</small>
          {:else}<b class="count">{left}</b><small>to go</small>{/if}
        </div>
      {/if}
    </div>
    {#if phase === 'over'}
      <div class="cover">
        <div class="card pop-in" role="status">
          {#if game.solo}
            <h3>{game.players[0].best} in a row</h3>
            <p>{#if newBest}<b class="gold">🏆 New best!</b>{:else}Best: {best}{/if}</p>
          {:else}
            {@const w = winner(game) ?? 0}
            <Avatar name={game.players[w].name} index={w} size={64} />
            <h3>{game.players[w].name} wins!</h3>
            <p>The pattern got to {game.pattern.length}</p>
          {/if}
          <div class="buttons">
            <Button size="sm" onclick={again}>Play again</Button>
            <Button size="sm" variant="secondary" onclick={onleave}>{game.solo ? 'Change mode' : 'Change players'}</Button>
          </div>
        </div>
      </div>
    {/if}
  </div>
</ArcadeShell>
{#if phase === 'over' && (newBest || !game.solo)}<Confetti />{/if}

<style>
  .stat { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 5px 12px; border: 1.5px solid var(--line); border-radius: var(--r-md); background: var(--surface); }
  .stat span { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); }
  .stat b { font-family: var(--font-display); font-size: 1.25rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .people { list-style: none; margin: 0; padding: 0; width: 100%; display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
  .people li { display: flex; align-items: center; gap: 5px; max-width: 48%; padding: 4px 10px; border: 1.5px solid var(--line); border-radius: var(--r-pill); background: var(--surface); }
  .people b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9rem; }
  .people small { color: var(--c-bad); font-size: 0.85rem; letter-spacing: 1px; }
  .people .now { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 24%, var(--surface)); }
  .people .gone { opacity: 0.5; }
  .people .gone b { text-decoration: line-through; }

  .pads { position: relative; width: min(100cqw, 100cqh); aspect-ratio: 1; display: grid; grid-template: 1fr 1fr / 1fr 1fr; gap: 3%; user-select: none; -webkit-user-select: none; }
  .pad {
    min-width: 0; min-height: 0; padding: 0; display: grid; place-items: center; border: 0; border-radius: 16%; touch-action: none; -webkit-tap-highlight-color: transparent;
    background: color-mix(in srgb, var(--pad) 48%, var(--pad-ink)); box-shadow: inset 0 -7px 0 rgb(0 0 0 / 0.28), var(--shadow); transition: background 0.12s, transform 0.08s, opacity 0.2s;
  }
  .p0 { border-top-left-radius: 46%; } .p1 { border-top-right-radius: 46%; } .p2 { border-bottom-left-radius: 46%; } .p3 { border-bottom-right-radius: 46%; }
  .pad svg { width: 34%; fill: var(--pad); }
  .p0 svg { translate: -28% -28%; } .p1 svg { translate: 28% -28%; } .p2 svg { translate: -28% 28%; } .p3 svg { translate: 28% 28%; }
  .open .pad { background: color-mix(in srgb, var(--pad) 72%, var(--pad-ink)); cursor: pointer; }
  .quiet .pad { opacity: 0.6; }
  .pad.lit, .open .pad.lit { background: var(--pad); transform: scale(1.025); box-shadow: 0 0 0 5px var(--text), 0 0 42px var(--pad); transition: none; }
  .pad.lit svg { fill: var(--pad-ink); }
  .pad.wrong { animation: shake 0.4s; box-shadow: 0 0 0 5px var(--c-bad); }
  .pad:active { transform: scale(0.98); }
  .hub { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }
  .disc {
    width: 41%; aspect-ratio: 1; padding: 4px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; text-align: center; border: 4px solid var(--accent); border-radius: 50%;
    background: var(--bg-raised); color: var(--text); box-shadow: 0 0 0 8px var(--bg); overflow: hidden;
  }
  button.disc { pointer-events: auto; }
  button.disc:active { background: var(--surface-hi); }
  .disc.bad { border-color: var(--c-bad); }
  .disc b { font-family: var(--font-display); font-size: 1.2rem; line-height: 1.1; }
  .disc .name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .disc .count { font-size: 2.4rem; font-variant-numeric: tabular-nums; }
  .disc small { max-width: 100%; overflow-wrap: anywhere; font-size: 0.82rem; font-weight: 700; line-height: 1.15; color: var(--text-dim); }
  .disc .go { color: var(--accent); }
  .cover { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; }
  .card { max-width: 100%; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 18px 16px; text-align: center; border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow); }
  .card h3 { font-size: 1.45rem; overflow-wrap: anywhere; }
  .card p { font-weight: 600; color: var(--text-dim); }
  .gold { color: var(--c-gold); }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  @keyframes shake { 20%, 60% { transform: translateX(-5px); } 40%, 80% { transform: translateX(5px); } }
  @media (prefers-reduced-motion: reduce) { .pad.wrong { animation: none; } }
</style>
