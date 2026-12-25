<script lang="ts">
  // Snake for two on one phone (duo.ts), each with four arrows under the board. No text boxes
  // anywhere, so an iPhone's Shake to Undo never comes up mid-game.
  import { gameName } from '../../app.config';
  import { back } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { holdAwake } from '../../lib/wakelock';
  import ArcadePad from '../../components/ArcadePad.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import ModePick from './ModePick.svelte';
  import Rules from './Rules.svelte';
  import { duoScore, duoStepMs, duoTick, duoTurn, newDuo, nextRound, WIN_ROUNDS, type Duo, type DuoMode } from './duo';
  import { drawDuo, fitCanvas, readColors, type BoardColors } from './render';
  import { SPEEDS, type Dir, type Point, type Settings } from './state';
  import { loadBest, loadSettings, recordBest, saveSettings, SPEED_LABEL, type Mode } from './store';

  let { mode, onmode }: { mode: DuoMode; onmode: (m: Mode) => void } = $props();

  const NAMES = ['Green', 'Blue'];
  const COLOR = ['var(--c-snake)', 'var(--c-snake-2)'];
  /** A moment to find the arrows before the snakes move, in ms. */
  const READY = 700;

  let prefs = $state<Settings>(loadSettings());
  // svelte-ignore state_referenced_locally
  let game = $state.raw<Duo>(newDuo(mode, prefs));
  // svelte-ignore state_referenced_locally
  let best = $state(loadBest(prefs, mode));
  let newBest = $state(false);
  let size = $state(300);
  let colors: BoardColors | null = null;
  let shell: HTMLElement | undefined = $state();
  let stage: HTMLElement | undefined = $state();
  let canvas: HTMLCanvasElement | undefined = $state();
  /** How far into the step the drawing is, and the cell each tail left on it (null: it grew). */
  let progress = 1;
  let left: (Point | null)[] = [null, null];
  let hold = 0;

  const phase = $derived(game.phase);
  const score = $derived(duoScore(game));

  function paint() {
    const ctx = canvas && fitCanvas(canvas, size);
    if (ctx && colors) drawDuo(ctx, game, size, colors, progress, left);
  }

  /** A board nothing has moved on yet. */
  function lay(next: Duo) {
    unlockAudio();
    progress = 1;
    left = [null, null];
    hold = READY;
    newBest = false;
    game = next;
  }

  // Another way to play is another board.
  // svelte-ignore state_referenced_locally
  let shownMode = mode;
  $effect(() => {
    if (mode === shownMode) return;
    shownMode = mode;
    best = loadBest(prefs, mode);
    lay(newDuo(mode, prefs));
  });

  function setPrefs(next: Settings) {
    prefs = next;
    saveSettings(next);
    best = loadBest(next, mode);
    lay(newDuo(mode, next));
  }

  function finish() {
    if (mode === 'together') {
      newBest = recordBest(prefs, score, mode);
      best = loadBest(prefs, mode);
    }
    if (mode === 'versus' || newBest) sfx.win();
    if (mode === 'together' && !score) return;
    const how = `${SPEED_LABEL[prefs.speed]} · ${prefs.wrap ? 'Wrap' : 'Walls'}`;
    const [a, b] = game.wins;
    record({
      game: 'snake', packs: [],
      title: mode === 'versus' ? `${NAMES[a > b ? 0 : 1]} beat ${NAMES[a > b ? 1 : 0]} ${Math.max(a, b)}–${Math.min(a, b)}` : `Together: ${score} apple${score === 1 ? '' : 's'}${newBest ? ' (New best!)' : ''}`,
      scores: NAMES.map((name, i) => ({ name, score: mode === 'versus' ? game.wins[i] : game.snakes[i].eaten })).sort((x, y) => y.score - x.score),
      details: [`Mode: ${how}`],
    });
  }

  function tick() {
    const before = game;
    game = duoTick(before);
    if (game.phase === 'playing') {
      progress = 0;
      left = game.snakes.map((s, i) => (s.snake.length > before.snakes[i].snake.length ? null : before.snakes[i].snake.at(-1) ?? null));
      if (duoScore(game) > duoScore(before)) { sfx.correct(); haptic.light(); }
      return;
    }
    progress = 1;
    sfx.pass();
    haptic.pass();
    if (game.phase === 'over') finish();
  }

  function press(i: number, dir: Dir) {
    unlockAudio();
    game = duoTurn(game, i, dir);
  }

  const pause = () => { if (game.phase === 'playing') game = { ...game, phase: 'paused' }; };
  function go() {
    if (game.phase === 'round') { lay(nextRound(game)); return; }
    if (game.phase === 'over') { lay({ ...newDuo(mode, prefs), phase: 'playing' }); return; }
    if (game.phase === 'playing') return;
    unlockAudio();
    hold = READY;
    game = { ...game, phase: 'playing' };
  }

  const WASD: Record<string, Dir> = { w: 'up', a: 'left', s: 'down', d: 'right' };
  const ARROWS: Record<string, Dir> = { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' };
  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
    const target = e.target as Element | null;
    const arrow = ARROWS[e.key], letter = WASD[e.key.toLowerCase()];
    // Before a game, the arrow keys still move along the choices.
    if (arrow && target?.closest?.('[role="radio"]')) return;
    if (arrow) e.preventDefault();
    if (e.repeat) return;
    if (arrow || letter) press(arrow ? 1 : 0, arrow ?? letter);
    else if (e.key === ' ' && !target?.closest?.('button')) {
      e.preventDefault();
      if (game.phase === 'playing') pause();
      else go();
    }
  }

  $effect(() => {
    const el = stage;
    if (!el) return;
    const measure = () => (size = Math.max(160, Math.floor(Math.min(el.clientWidth, el.clientHeight))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  // The palette follows Dark and Light.
  $effect(() => {
    const el = shell;
    if (!el) return;
    const read = () => { colors = readColors(el); paint(); };
    read();
    const mo = new MutationObserver(read);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  });

  // Still: drawn when something changes. Playing: the loop draws.
  $effect(() => {
    void size; void canvas;
    if (phase !== 'playing') { void game; paint(); }
  });

  $effect(() => {
    if (phase !== 'playing') return;
    let raf = 0, before = 0;
    let due = progress < 1 ? progress * duoStepMs(game) : 0;
    let moving = progress < 1;
    const frame = (now: number) => {
      const dt = Math.min(200, before ? now - before : 0);
      before = now;
      const waited = Math.min(hold, dt);
      hold -= waited;
      due += dt - waited;
      if (due >= duoStepMs(game)) { due = Math.min(due - duoStepMs(game), duoStepMs(game) / 2); tick(); moving = true; }
      if (game.phase === 'playing') {
        if (moving) progress = Math.min(1, due / duoStepMs(game));
        raf = requestAnimationFrame(frame);
      }
      paint();
    };
    raf = requestAnimationFrame(frame);
    const awake = holdAwake();
    const hidden = () => { if (document.hidden) pause(); };
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      cancelAnimationFrame(raf);
      awake?.();
      window.removeEventListener('blur', pause);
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
    <h2>{gameName('snake')}</h2>
    <div class="end">
      {#if phase === 'playing'}
        <button class="round" onclick={pause} aria-label="Pause" data-tip="Pause (Space)">
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 5h4.5v14H6zM13.5 5H18v14h-4.5z" fill="currentColor" /></svg>
        </button>
      {/if}
      <div class="rules" onclickcapture={pause}><Rules /></div>
    </div>
  </header>

  <div class="hud">
    {#if mode === 'versus'}
      {#each game.wins as n, i (i)}<div class="stat" style:--snake={COLOR[i]}><span><i></i>{NAMES[i]}</span><b>{n}<small>/{WIN_ROUNDS}</small></b></div>{/each}
    {:else}
      <div class="stat"><span>Apples</span><b>{score}</b></div>
      <div class="stat"><span>Best</span><b>{Math.max(best, score)}</b></div>
    {/if}
  </div>

  <div class="stage" bind:this={stage}>
    <div class="board" role="application" aria-label="{gameName('snake')} board" style:width="{size}px" style:height="{size}px">
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if phase === 'ready'}
        <div class="cover">
          <div class="card pop-in">
            <ModePick {mode} {onmode} />
            <Segmented label="Speed" options={SPEEDS.map((value) => ({ value, label: SPEED_LABEL[value] }))} bind:value={() => prefs.speed, (speed) => setPrefs({ ...prefs, speed })} />
            <Segmented label="Edges" options={[{ value: 'walls', label: 'Walls' }, { value: 'wrap', label: 'Wrap' }]} bind:value={() => (prefs.wrap ? 'wrap' : 'walls'), (v) => setPrefs({ ...prefs, wrap: v === 'wrap' })} />
            <p>{mode === 'versus' ? `Don’t crash first. First to ${WIN_ROUNDS} rounds` : 'Share the apples. One crash ends it'}</p>
            <Button size="sm" guardMs={0} onclick={go}>Play</Button>
          </div>
        </div>
      {:else if phase !== 'playing'}
        <div class="cover dim">
          <div class="card pop-in" role="status">
            {#if phase === 'paused'}<h3>Paused</h3>
            {:else if phase === 'round'}<h3>{game.took === null ? 'Both crashed!' : `${NAMES[game.took]} takes it!`}</h3><p>{game.wins[0]}–{game.wins[1]}</p>
            {:else if mode === 'versus'}<h3>{NAMES[game.wins[0] > game.wins[1] ? 0 : 1]} wins!</h3><p>{game.wins[0]}–{game.wins[1]}</p>
            {:else}<h3>Game over</h3><p>{score} apple{score === 1 ? '' : 's'}{#if newBest}<br /><b class="gold">🏆 New best!</b>{/if}</p>{/if}
            <div class="buttons">
              <Button size="sm" guardMs={phase === 'paused' ? 120 : 500} onclick={go}>{phase === 'paused' ? 'Resume' : phase === 'round' ? 'Next round' : 'Play again'}</Button>
              {#if phase !== 'round'}<Button size="sm" variant="secondary" guardMs={phase === 'paused' ? 120 : 500} onclick={() => lay(newDuo(mode, prefs))}>{phase === 'paused' ? 'Restart' : 'Change mode'}</Button>{/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="pads">
    {#each NAMES as name, i (i)}<ArcadePad label={name} color={COLOR[i]} onpress={(dir) => press(i, dir)} />{/each}
  </div>
</div>

<style>
  .shell {
    --accent: var(--c-snake);
    height: 100dvh; max-width: 560px; margin: 0 auto; display: flex; flex-direction: column; gap: 8px; overflow: hidden;
    padding: calc(var(--safe-top) + 4px) calc(var(--safe-right) + 12px) calc(var(--safe-bottom) + 8px) calc(var(--safe-left) + 12px);
  }
  header { flex: none; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; min-height: 46px; }
  h2 { font-size: 1.3rem; white-space: nowrap; }
  .end { display: flex; justify-content: flex-end; gap: 8px; }
  .rules { display: contents; }
  .round { width: 44px; height: 44px; display: grid; place-items: center; border-radius: var(--r-pill); background: var(--surface); }
  .hud { flex: none; display: flex; gap: 8px; }
  .stat { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 5px 12px; border: 1.5px solid color-mix(in srgb, var(--snake, transparent) 55%, var(--line)); border-radius: var(--r-md); background: var(--surface); }
  .stat span { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); white-space: nowrap; }
  .stat b { font-family: var(--font-display); font-size: 1.25rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .stat small { font-size: 0.8rem; color: var(--text-dim); }
  .stat i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: var(--snake); }
  .stage { flex: 1 1 0; min-height: 0; display: grid; place-items: center; }
  .board { position: relative; border-radius: var(--r-md); overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; box-shadow: 0 0 0 1.5px var(--line-strong), var(--shadow); }
  canvas { display: block; touch-action: none; }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; padding: 8px; }
  .dim { background: var(--scrim-soft); }
  .card {
    max-width: 100%; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px; text-align: center;
    border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow);
  }
  .card h3 { font-size: 1.35rem; }
  .card p { font-weight: 600; font-size: 0.92rem; color: var(--text-dim); }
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
