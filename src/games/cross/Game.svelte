<script lang="ts">
  // Jaywalkers: ducks cross a road and a river and back, one or two players on one phone. No text
  // boxes anywhere, so an iPhone's Shake to Undo never comes up mid-game; board, scores and arrows
  // fit a 360×640 phone without scrolling.
  import { untrack } from 'svelte';
  import { gameAbout, gameName } from '../../app.config';
  import { back } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { holdAwake } from '../../lib/wakelock';
  import ArcadePad from '../../components/ArcadePad.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { swipeDir } from '../snake/logic';
  import Rules from './Rules.svelte';
  import { draw, fit, readColors, type Colors } from './render';
  import { hop, newGame, pause, resume, start, step } from './logic';
  import { COLS, crossings, ROWS, WIN, type Dir, type Game, type Happening, type Mode } from './state';
  import { loadBest, loadMode, recordBest, saveMode } from './store';

  const DT = 1 / 60;
  const NAMES = ['Yellow', 'Blue'];
  const COLOR = ['var(--cross-duck-1)', 'var(--cross-duck-2)'];
  const MODE: Record<Mode, string> = { solo: 'Solo', together: 'Together', versus: 'Versus' };
  const HINT: Record<Mode, string> = {
    solo: gameAbout('cross'),
    together: 'Help your friend up when they go down',
    versus: `First to ${WIN} crossings. Shoving allowed`,
  };

  let mode = $state<Mode>(loadMode());
  // svelte-ignore state_referenced_locally
  let game = $state.raw<Game>(newGame(mode));
  // svelte-ignore state_referenced_locally
  let best = $state(loadBest(mode));
  let newBest = $state(false);
  let cell = $state(34);
  let colors: Colors | null = null;
  let font = 'sans-serif';
  let shell: HTMLElement | undefined = $state();
  let stage: HTMLElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();

  const phase = $derived(game.phase);
  const score = $derived(crossings(game));
  const scores = $derived(game.ducks.map((d) => d.crossings));

  function paint() {
    const ctx = canvas && fit(canvas, cell);
    if (ctx && colors) draw(ctx, game, cell, colors, font);
  }

  function sounds(happened: readonly Happening[]) {
    if (happened.includes('down')) { sfx.pass(); haptic.pass(); }
    else if (happened.includes('cross')) { sfx.correct(); haptic.correct(); }
    else if (happened.includes('help')) { sfx.reveal(); haptic.correct(); }
    else if (happened.includes('shove')) { sfx.tap(); haptic.light(); }
    else if (happened.includes('hop')) sfx.tick();
  }

  function take(next: Game) {
    const ended = next.phase === 'over' && game.phase !== 'over';
    game = next;
    sounds(next.happened);
    if (ended) finish();
  }

  function finish() {
    newBest = recordBest(mode, score);
    best = loadBest(mode);
    if (game.winner !== null || newBest) sfx.win();
    if (!score) return;
    const n = `${score} crossing${score === 1 ? '' : 's'}`;
    record({
      game: 'cross', packs: [],
      title: game.winner !== null ? `${NAMES[game.winner]} beat ${NAMES[1 - game.winner]} ${scores[game.winner]}–${scores[1 - game.winner]}` : `${MODE[mode]}: ${n}${newBest ? ' (New best!)' : ''}`,
      scores: game.ducks.map((d, i) => ({ name: mode === 'solo' ? 'Solo' : NAMES[i], score: d.crossings })).sort((a, b) => b.score - a.score),
    });
  }

  function press(i: number, dir: Dir) {
    unlockAudio();
    if (game.phase !== 'playing' && game.phase !== 'ready') return;
    take(hop({ ...game, happened: [] }, i, dir));
    if (game.phase !== 'playing') paint();
  }

  function fresh(play: boolean) {
    unlockAudio();
    newBest = false;
    swipe = null;
    game = play ? start(newGame(mode)) : newGame(mode);
  }

  function pickMode(m: Mode) {
    mode = m;
    saveMode(m);
    best = loadBest(m);
    fresh(false);
  }

  const hold = () => { swipe = null; if (game.phase === 'playing') game = pause(game); };
  const go = () => { unlockAudio(); game = game.phase === 'paused' ? resume(game) : start(game); };

  // Alone, the whole board is a control: a tap hops ahead, a swipe hops its way.
  let swipe: { id: number; x: number; y: number; done: boolean } | null = null;
  function boardDown(e: PointerEvent) {
    if (mode !== 'solo' || game.phase !== 'playing' || swipe) return;
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
  }
  function boardMove(e: PointerEvent) {
    if (swipe?.id !== e.pointerId) return;
    const dir = swipeDir(e.clientX - swipe.x, e.clientY - swipe.y);
    if (!dir) return;
    swipe = { id: swipe.id, x: e.clientX, y: e.clientY, done: true };
    press(0, dir);
  }
  function boardUp(e: PointerEvent) {
    if (swipe?.id !== e.pointerId) return;
    if (!swipe.done && e.type === 'pointerup') press(0, game.ducks[0].goal === 'far' ? 'up' : 'down');
    swipe = null;
  }

  const WASD: Record<string, Dir> = { w: 'up', a: 'left', s: 'down', d: 'right' };
  const ARROWS: Record<string, Dir> = { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' };
  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
    const target = e.target as Element | null;
    const arrow = ARROWS[e.key], letter = WASD[e.key.toLowerCase()];
    // Before a game, the arrow keys still move along the mode buttons.
    if (arrow && target?.closest?.('[role="radio"]')) return;
    if (arrow) e.preventDefault();
    if (e.repeat) return;
    if (arrow || letter) press(arrow && mode !== 'solo' ? 1 : 0, arrow ?? letter);
    else if (e.key === ' ' && !target?.closest?.('button')) {
      e.preventDefault();
      if (game.phase === 'playing') hold();
      else if (game.phase === 'over') fresh(true);
      else go();
    }
  }

  $effect(() => {
    const el = stage;
    if (!el) return;
    const measure = () => (cell = Math.max(18, Math.floor(Math.min(el.clientWidth / COLS, el.clientHeight / ROWS))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  // The palette follows Dark and Light.
  $effect(() => {
    const el = shell;
    if (!el) return;
    const read = () => {
      colors = readColors(el);
      font = getComputedStyle(el).getPropertyValue('--font-display').trim() || font;
      untrack(paint);
    };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  });

  // Still: drawn when something changes. Playing: the loop draws.
  $effect(() => {
    void cell; void canvas;
    if (phase !== 'playing') { void game; paint(); }
  });

  $effect(() => {
    if (phase !== 'playing') return;
    let raf = 0, before = 0, due = 0;
    const frame = (now: number) => {
      due += Math.min(0.1, before ? (now - before) / 1000 : DT);
      before = now;
      while (due >= DT && game.phase === 'playing') { due -= DT; take(step(game, DT)); }
      paint();
      if (game.phase === 'playing') raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const awake = holdAwake();
    const hidden = () => { if (document.hidden) hold(); };
    window.addEventListener('blur', hold);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      cancelAnimationFrame(raf);
      awake?.();
      window.removeEventListener('blur', hold);
      document.removeEventListener('visibilitychange', hidden);
    };
  });
</script>

<svelte:window {onkeydown} />

<div class="shell fade-in" bind:this={shell}>
  <header>
    <button class="round" onclick={() => back()} aria-label="Back">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
    </button>
    <h2>{gameName('cross')}</h2>
    <div class="end">
      {#if phase === 'playing'}
        <button class="round" onclick={hold} aria-label="Pause" data-tip="Pause (Space)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z" fill="currentColor" /></svg>
        </button>
      {/if}
      <div class="rules" onclickcapture={hold}><Rules /></div>
    </div>
  </header>

  <div class="hud">
    {#if mode === 'versus'}
      {#each scores as n, i (i)}<div class="stat" style:--duck={COLOR[i]}><span><i class="chip"></i>{NAMES[i]}</span><b>{n}<small>/{WIN}</small></b></div>{/each}
    {:else}
      <div class="stat"><span>Crossings</span><b>{score}</b></div>
      {#if mode === 'solo'}<div class="hearts" role="img" aria-label="{game.hearts} hearts left">{'❤️'.repeat(game.hearts)}{'🖤'.repeat(3 - game.hearts)}</div>{/if}
      <div class="stat"><span>Best</span><b>{Math.max(best, score)}</b></div>
    {/if}
  </div>

  <div class="stage" bind:this={stage}>
    <div class="board" role="application" aria-label="{gameName('cross')} board" style:width="{cell * COLS}px" style:height="{cell * ROWS}px"
      onpointerdown={boardDown} onpointermove={boardMove} onpointerup={boardUp} onpointercancel={boardUp}>
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if phase === 'ready'}
        <div class="cover">
          <div class="card pop-in">
            <Segmented label="Mode" options={(['solo', 'together', 'versus'] as Mode[]).map((value) => ({ value, label: MODE[value] }))} bind:value={() => mode, pickMode} />
            <p>{HINT[mode]}</p>
            <Button size="sm" guardMs={0} onclick={go}>Play</Button>
          </div>
        </div>
      {:else if phase === 'paused'}
        <div class="cover dim">
          <div class="card pop-in">
            <h3>Paused</h3>
            <div class="buttons">
              <Button size="sm" onclick={go}>Resume</Button>
              <Button size="sm" variant="secondary" onclick={() => fresh(false)}>Restart</Button>
            </div>
          </div>
        </div>
      {:else if phase === 'over'}
        <div class="cover dim">
          <div class="card pop-in" role="status">
            <h3>{game.winner !== null ? `${NAMES[game.winner]} wins!` : mode === 'together' ? 'Both down!' : 'Game over'}</h3>
            <p>{mode === 'versus' ? `${scores[0]}–${scores[1]}` : `${score} crossing${score === 1 ? '' : 's'}`}{#if newBest}<br /><b class="gold">🏆 New best!</b>{/if}</p>
            <div class="buttons">
              <Button size="sm" guardMs={500} onclick={() => fresh(true)}>Play again</Button>
              <Button size="sm" variant="secondary" guardMs={500} onclick={() => fresh(false)}>Change mode</Button>
            </div>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="pads">
    {#each game.ducks as _, i (i)}
      <ArcadePad label={mode === 'solo' ? 'Hop' : NAMES[i]} color={COLOR[i]} onpress={(dir) => press(i, dir)} />
    {/each}
  </div>
</div>

<style>
  .shell {
    --accent: var(--c-cross);
    height: 100dvh; max-width: 560px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; overflow: hidden;
    padding: calc(var(--safe-top) + 4px) calc(var(--safe-right) + 12px) calc(var(--safe-bottom) + 8px) calc(var(--safe-left) + 12px);
  }
  header { flex: none; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; min-height: 46px; }
  h2 { font-size: 1.3rem; white-space: nowrap; }
  .end { display: flex; justify-content: flex-end; gap: 8px; }
  .rules { display: contents; }
  .round { width: 44px; height: 44px; display: grid; place-items: center; border-radius: var(--r-pill); background: var(--surface); }
  .hud { flex: none; display: flex; align-items: center; gap: 8px; }
  .stat { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 5px 12px; border: 1.5px solid color-mix(in srgb, var(--duck, transparent) 55%, var(--line)); border-radius: var(--r-md); background: var(--surface); }
  .stat span { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); white-space: nowrap; }
  .stat b { font-family: var(--font-display); font-size: 1.25rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .stat small { font-size: 0.8rem; color: var(--text-dim); }
  .chip { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: var(--duck); }
  .hearts { flex: none; font-size: 0.95rem; letter-spacing: 1px; }
  .stage { flex: 1 1 0; min-height: 0; display: grid; place-items: center; }
  .board { position: relative; border-radius: var(--r-md); overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; box-shadow: 0 0 0 1.5px var(--line-strong), var(--shadow); }
  canvas { display: block; width: 100%; height: 100%; touch-action: none; }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; padding: 12px; }
  .dim { background: var(--scrim-soft); }
  .card {
    max-width: 100%; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px 14px; text-align: center;
    border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow);
  }
  .card h3 { font-size: 1.35rem; }
  .card p { font-weight: 600; color: var(--text-dim); }
  .gold { color: var(--c-gold); }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  .pads { flex: none; display: flex; justify-content: center; gap: 16px; }
  @media (orientation: landscape) and (max-height: 520px) {
    .shell { max-width: 920px; display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) minmax(290px, 340px); column-gap: 16px; }
    .stage { grid-area: 1 / 1 / 4 / 2; height: 100%; }
    header { grid-area: 1 / 2; }
    .hud { grid-area: 2 / 2; }
    .pads { grid-area: 3 / 2; align-self: center; }
  }
</style>
