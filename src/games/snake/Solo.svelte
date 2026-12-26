<script lang="ts">
  // Solo Snake: single-player arcade game. Zero <input> elements anywhere so iOS Shake-to-Undo
  // never fires mid-game. Board + HUD + D-pad fit a 360×640 phone with no vertical scroll.
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import { back } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { holdAwake } from '../../lib/wakelock';
  import Button from '../../components/Button.svelte';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { arrows, atKeys } from '../../lib/arrowPads.svelte';
  import ArrowKeys from '../../components/ArrowKeys.svelte';
  import Rules from './Rules.svelte';
  import { BONUS_POINTS, SPEEDS, type Dir, type Game, type Point, type Settings, type Speed } from './state';
  import { newGame, pause, resume, start, stepMs, swipeDir, tick, turn } from './logic';
  import { drawBoard, drawCells, FALLBACK_COLORS, fitCanvas, readColors, type Bite, type BoardColors } from './render';
  import { loadBest, loadSettings, recordBest, saveSettings, SPEED_LABEL, type Mode } from './store';
  import ModePick from './ModePick.svelte';

  let { onmode }: { onmode: (m: Mode) => void } = $props();
  const title = gameName('snake');

  const initial = loadSettings();
  let prefs = $state<Settings>(initial);
  let game = $state.raw<Game>(newGame(initial));
  let savedBest = $state<number>(loadBest(initial));
  let newBest = $state<boolean>(false);
  let boardSize = $state<number>(300);
  let colors = $state<BoardColors>(FALLBACK_COLORS);
  let pressedDir = $state<Dir | null>(null);

  let shellEl = $state<HTMLElement | null>(null);
  let stageEl = $state<HTMLElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);

  let lastNow = 0;
  let startBoost = false;
  let resumeGrace = false;
  /** How far into the current step the drawing is (1: every piece in its cell), and the cell the tail left on it. */
  let progress = 1;
  let left: Point | null = null;
  /** The apple eaten on that step. */
  let bite: Bite | null = null;
  /** The cells, drawn once per size and palette. */
  let cells: { canvas: HTMLCanvasElement; size: number; dpr: number; colors: BoardColors } | null = null;
  let swipeId: number | null = null;
  let anchorX = 0;
  let anchorY = 0;

  const playing = $derived(game.phase === 'playing');
  const runLocked = $derived(game.phase === 'playing' || game.phase === 'paused');
  const liveBest = $derived(Math.max(savedBest, game.score));
  const beatingBest = $derived(game.phase === 'playing' && game.score > savedBest && game.score > 0);

  function bankBest() {
    if (game.score > 0 && recordBest(game.settings, game.score)) {
      savedBest = loadBest(game.settings);
    }
  }

  function refreshColors() {
    colors = readColors(shellEl ?? document.documentElement);
  }

  function cellsNow(): HTMLCanvasElement | null {
    const dpr = window.devicePixelRatio || 1;
    if (cells?.size === boardSize && cells.dpr === dpr && cells.colors === colors) return cells.canvas;
    const canvas = document.createElement('canvas');
    const ctx = fitCanvas(canvas, boardSize, dpr);
    if (!ctx) return null;
    drawCells(ctx, boardSize, colors);
    cells = { canvas, size: boardSize, dpr, colors };
    return canvas;
  }

  /** A new board: nothing has moved yet. */
  function still() {
    progress = 1;
    left = null;
    bite = null;
  }

  function paint(now = lastNow) {
    if (!canvasEl) return;
    const ctx = fitCanvas(canvasEl, boardSize);
    if (ctx) drawBoard(ctx, game, boardSize, colors, now, { progress, left, bite, cells: cellsNow() });
  }

  function finishGame(final: Game) {
    const isNew = recordBest(final.settings, final.score);
    newBest = isNew;
    savedBest = loadBest(final.settings);
    if (final.won || isNew) {
      sfx.win();
      haptic.correct();
    } else {
      sfx.pass();
      haptic.pass();
    }
    if (final.score > 0) {
      const mode = `${SPEED_LABEL[final.settings.speed]} · ${final.settings.wrap ? 'Wrap' : 'Walls'}`;
      const pts = final.score === 1 ? 'point' : 'points';
      record({
        game: 'snake',
        title: final.won
          ? `Filled the board! ${final.score} pts`
          : `Scored ${final.score} ${pts}${isNew ? ' (New best!)' : ''}`,
        scores: [{ name: mode, score: final.score }],
        packs: [],
        details: [
          `Mode: ${mode}`,
          `Apples eaten: ${final.eaten}`,
          `Length: ${final.snake.length}`,
        ],
      });
    }
  }

  function stepOnce() {
    const prev = game;
    const next = tick(prev);
    if (next.phase === 'over' && !next.won) progress = 1; // it hit something: the last step stands, drawn whole
    else {
      progress = 0;
      left = next.snake.length > prev.snake.length ? null : prev.snake[prev.snake.length - 1];
      if (next.won) progress = 1;
    }
    game = next;
    const ateBonus = !!prev.bonus && next.score - prev.score >= BONUS_POINTS;
    const ateFood = next.eaten > prev.eaten;
    bite = ateBonus || ateFood ? { at: next.snake[0], golden: ateBonus } : null;
    if (next.phase === 'over') {
      finishGame(next);
    } else if (ateBonus) {
      sfx.reveal();
      haptic.correct();
    } else if (ateFood) {
      sfx.correct();
      haptic.light();
    }
  }

  function steer(dir: Dir) {
    if (game.phase !== 'playing' && game.phase !== 'ready') return;
    const wasReady = game.phase === 'ready';
    const next = turn(game, dir);
    if (next === game) return;
    if (wasReady && next.phase === 'playing') startBoost = true;
    game = next;
    paint(lastNow);
  }

  function play() {
    unlockAudio();
    if (game.phase !== 'ready') return;
    startBoost = true;
    game = start(game);
  }

  function doPause() {
    swipeId = null;
    pressedDir = null;
    if (game.phase === 'playing') {
      bankBest();
      game = pause(game);
    }
  }

  function doResume() {
    unlockAudio();
    if (game.phase === 'paused') {
      resumeGrace = true;
      game = resume(game);
    }
  }

  function togglePause() {
    unlockAudio();
    sfx.tap();
    haptic.light();
    if (game.phase === 'playing') doPause();
    else if (game.phase === 'paused') doResume();
  }

  function restartToReady() {
    bankBest();
    swipeId = null;
    pressedDir = null;
    newBest = false;
    savedBest = loadBest(prefs);
    still();
    game = newGame(prefs);
  }

  function playAgain() {
    unlockAudio();
    bankBest();
    swipeId = null;
    pressedDir = null;
    newBest = false;
    savedBest = loadBest(prefs);
    startBoost = false;
    resumeGrace = false;
    still();
    game = start(newGame(prefs));
  }

  function applySettings(next: Settings) {
    bankBest();
    prefs = next;
    saveSettings(next);
    savedBest = loadBest(next);
    newBest = false;
    swipeId = null;
    pressedDir = null;
    still();
    game = newGame(next);
  }

  function pickSpeed(speed: Speed) {
    if (runLocked || prefs.speed === speed) return;
    unlockAudio();
    sfx.tick();
    haptic.light();
    applySettings({ ...prefs, speed });
  }

  function pickWrap(wrap: boolean) {
    if (runLocked || prefs.wrap === wrap) return;
    unlockAudio();
    sfx.tick();
    haptic.light();
    applySettings({ ...prefs, wrap });
  }

  function onBoardDown(e: PointerEvent) {
    if ((e.target as Element | null)?.closest('button')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (swipeId !== null) return;
    unlockAudio();
    swipeId = e.pointerId;
    anchorX = e.clientX;
    anchorY = e.clientY;
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch { /* ignore unsupported capture */ }
  }

  function onBoardMove(e: PointerEvent) {
    if (swipeId !== e.pointerId) return;
    const dir = swipeDir(e.clientX - anchorX, e.clientY - anchorY);
    if (!dir) return;
    anchorX = e.clientX;
    anchorY = e.clientY;
    steer(dir);
  }

  function onBoardUp(e: PointerEvent) {
    if (swipeId === e.pointerId) swipeId = null;
  }

  function onPadDown(dir: Dir, e: PointerEvent) {
    e.preventDefault();
    unlockAudio();
    pressedDir = dir;
    steer(dir);
  }

  function onPadUp() {
    pressedDir = null;
  }

  function onPadClick(dir: Dir, e: MouseEvent) {
    // Keyboard activation (Enter/Space on focused D-pad button); pointer already fired on pointerdown.
    if (e.detail === 0) {
      unlockAudio();
      steer(dir);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    // Before a game, the arrow keys still move along the Mode buttons.
    if (e.key.startsWith('Arrow') && (e.target as Element | null)?.closest?.('[aria-label="Mode"]')) return;
    if (document.querySelector('[role="dialog"]')) return;

    let dir: Dir | null = null;
    switch (e.key) {
      case 'ArrowUp':
      case 'w':
      case 'W':
        dir = 'up';
        break;
      case 'ArrowDown':
      case 's':
      case 'S':
        dir = 'down';
        break;
      case 'ArrowLeft':
      case 'a':
      case 'A':
        dir = 'left';
        break;
      case 'ArrowRight':
      case 'd':
      case 'D':
        dir = 'right';
        break;
    }

    if (dir) {
      if (e.key.startsWith('Arrow')) e.preventDefault();
      unlockAudio();
      steer(dir);
      return;
    }

    if (e.key === ' ') {
      if ((e.target as Element | null)?.closest?.('button')) return;
      e.preventDefault();
      unlockAudio();
      if (game.phase === 'ready') play();
      else if (game.phase === 'playing') doPause();
      else if (game.phase === 'paused') doResume();
      else if (game.phase === 'over') playAgain();
      return;
    }

    if (e.key === 'p' || e.key === 'P') {
      if (game.phase === 'playing') doPause();
      else if (game.phase === 'paused') doResume();
    }
  }

  // Measure available square board space whenever the viewport resizes.
  $effect(() => {
    const el = stageEl;
    if (!el) return;
    const measure = () => {
      const next = Math.max(160, Math.floor(Math.min(el.clientWidth, el.clientHeight)));
      if (next !== boardSize) boardSize = next;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  });

  // Keep canvas palette synced with Dark / Light theme changes.
  $effect(() => {
    void shellEl;
    refreshColors();
    const mo = new MutationObserver(refreshColors);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', refreshColors);
    return () => {
      mo.disconnect();
      mq?.removeEventListener?.('change', refreshColors);
    };
  });

  // Redraw whenever game state, canvas size, or theme colours change (while playing, rAF owns painting).
  $effect(() => {
    const phase = game.phase;
    void boardSize;
    void colors;
    void canvasEl;
    if (phase !== 'playing') paint(lastNow);
  });

  // Smooth rAF loop while actively playing (handles step timing + golden apple shimmer/ring).
  $effect(() => {
    if (!playing) return;
    let raf = 0;
    let prevTs = 0;
    // A step picks up where a pause left it, after a moment to get ready.
    let hold = resumeGrace ? 320 : 0;
    let moving = progress < 1;
    let acc = untrack(() => stepMs(game)) * (startBoost ? 0.65 : moving ? progress : 0);
    startBoost = false;
    resumeGrace = false;

    const frame = (ts: number) => {
      if (game.phase !== 'playing') return;
      lastNow = ts;
      if (prevTs === 0) prevTs = ts;
      const dt = Math.min(200, Math.max(0, ts - prevTs));
      prevTs = ts;
      const waited = Math.min(hold, dt);
      hold -= waited;
      acc += dt - waited;
      let steps = 0;
      while (game.phase === 'playing' && acc >= stepMs(game) && steps < 2) {
        acc -= stepMs(game);
        stepOnce();
        moving = true;
        steps++;
      }
      if (steps >= 2) acc = 0;
      if (moving && game.phase === 'playing') progress = Math.min(1, acc / stepMs(game));
      paint(ts);
      if (game.phase === 'playing') raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  });

  // Auto-pause if the player switches apps, locks the phone, or a notification steals focus.
  $effect(() => {
    const onVis = () => {
      if (document.hidden) doPause();
    };
    window.addEventListener('blur', doPause);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      bankBest();
      window.removeEventListener('blur', doPause);
      document.removeEventListener('visibilitychange', onVis);
    };
  });

  // Keep the screen awake during an active run.
  $effect(() => {
    if (playing) return holdAwake();
  });
  $effect(() => { if (playing) return stepAside(); });
</script>

<svelte:window onkeydown={onKeyDown} onpointerup={onPadUp} onpointercancel={onPadUp} />

<div class="shell fade-in" bind:this={shellEl}>
  <header class="topbar">
    <div class="leading">
      <button class="icon-btn back" onclick={() => back()} aria-label="Back">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
    <h2 class="title">{title}</h2>
    <div class="trailing">
      {#if game.phase === 'playing' || game.phase === 'paused'}
        <button
          class="icon-btn pause-btn"
          onclick={togglePause}
          aria-label={game.phase === 'paused' ? 'Resume' : 'Pause'}
          data-tip={game.phase === 'paused' ? 'Resume (Space)' : 'Pause (Space)'}
        >
          {#if game.phase === 'paused'}
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" />
            </svg>
          {:else}
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <rect x="6" y="5" width="4.5" height="14" rx="1.5" fill="currentColor" />
              <rect x="13.5" y="5" width="4.5" height="14" rx="1.5" fill="currentColor" />
            </svg>
          {/if}
        </button>
      {/if}
      <div class="rules-wrap" onclickcapture={doPause}>
        <Rules />
      </div>
    </div>
  </header>

  <div class="play-area">
    <section class="hud" aria-label="Score and settings">
      <div class="scores">
        <div class="stat">
          <span class="stat-label">Score</span>
          <span class="stat-val">{game.score}</span>
        </div>
        <div class="stat best" class:new-best={beatingBest || newBest}>
          <span class="stat-label">
            {#if beatingBest || newBest}
              <span class="best-tag">🏆 New!</span>
            {:else}
              Best
            {/if}
          </span>
          <span class="stat-val">{liveBest}</span>
        </div>
      </div>

      <div class="modes" class:locked={runLocked}>
        <div class="pill-group speed" role="radiogroup" aria-label="Speed">
          {#each SPEEDS as s (s)}
            <button
              type="button"
              role="radio"
              aria-checked={prefs.speed === s}
              class:on={prefs.speed === s}
              disabled={runLocked}
              onclick={() => pickSpeed(s)}
            >{SPEED_LABEL[s]}</button>
          {/each}
        </div>
        <div class="pill-group edges" role="radiogroup" aria-label="Edges">
          <button
            type="button"
            role="radio"
            aria-checked={!prefs.wrap}
            class:on={!prefs.wrap}
            disabled={runLocked}
            onclick={() => pickWrap(false)}
          >Walls</button>
          <button
            type="button"
            role="radio"
            aria-checked={prefs.wrap}
            class:on={prefs.wrap}
            disabled={runLocked}
            onclick={() => pickWrap(true)}
          >Wrap</button>
        </div>
      </div>
    </section>

    <div class="stage" bind:this={stageEl}>
      <div
        class="board-frame"
        role="application"
        aria-label="Snake game board"
        style:width="{boardSize}px"
        style:height="{boardSize}px"
        onpointerdown={onBoardDown}
        onpointermove={onBoardMove}
        onpointerup={onBoardUp}
        onpointercancel={onBoardUp}
      >
        <canvas bind:this={canvasEl} aria-hidden="true"></canvas>

        {#if game.phase === 'ready'}
          <div class="overlay ready">
            <div class="ready-card pop-in">
              <div class="ready-btn"><ModePick mode="solo" {onmode} /></div>
              <p class="hint">{arrows.shown ? 'Swipe or tap an arrow to start' : 'Press an arrow key to start'}</p>
              <div class="ready-btn">
                <Button size="sm" guardMs={0} onclick={play}>Play</Button>
              </div>
            </div>
          </div>
        {:else if game.phase === 'paused'}
          <div class="overlay frosted">
            <div class="modal-card pop-in">
              <h3>Paused</h3>
              <div class="modal-actions">
                <Button size="sm" guardMs={120} onclick={doResume}>Resume</Button>
                <Button size="sm" variant="secondary" guardMs={120} onclick={restartToReady}>Restart</Button>
              </div>
            </div>
          </div>
        {:else if game.phase === 'over'}
          <div class="overlay frosted">
            <div class="modal-card pop-in">
              <h3>{game.won ? 'You filled the board!' : 'Game over'}</h3>
              <p class="final-score">Score <b>{game.score}</b></p>
              {#if newBest}
                <div class="trophy-badge">🏆 New best!</div>
              {/if}
              <div class="modal-actions">
                <Button size="sm" guardMs={260} onclick={playAgain}>Play again</Button>
              </div>
            </div>
          </div>
        {/if}
      </div>
    </div>

    <div class="steer">
      {#if arrows.shown}
        <nav class="dpad" aria-label="Direction pad">
          <button
            type="button"
            class="pad-btn up"
            class:pressed={pressedDir === 'up'}
            aria-label="Up"
            onpointerdown={(e) => onPadDown('up', e)}
            onclick={(e) => onPadClick('up', e)}
          >▲</button>
          <button
            type="button"
            class="pad-btn left"
            class:pressed={pressedDir === 'left'}
            aria-label="Left"
            onpointerdown={(e) => onPadDown('left', e)}
            onclick={(e) => onPadClick('left', e)}
          >◄</button>
          <button
            type="button"
            class="pad-btn down"
            class:pressed={pressedDir === 'down'}
            aria-label="Down"
            onpointerdown={(e) => onPadDown('down', e)}
            onclick={(e) => onPadClick('down', e)}
          >▼</button>
          <button
            type="button"
            class="pad-btn right"
            class:pressed={pressedDir === 'right'}
            aria-label="Right"
            onpointerdown={(e) => onPadDown('right', e)}
            onclick={(e) => onPadClick('right', e)}
          >►</button>
        </nav>
      {/if}
      {#if atKeys}<ArrowKeys {playing} keys="Arrow keys or WASD" />{/if}
    </div>
  </div>
</div>

<style>
  .shell {
    --accent: var(--c-snake);
    height: 100dvh;
    max-width: 560px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: calc(var(--safe-top) + 4px) calc(var(--safe-right) + 12px) calc(var(--safe-bottom) + 8px) calc(var(--safe-left) + 12px);
    gap: 6px;
  }

  .topbar {
    flex: none;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    min-height: 46px;
    gap: 8px;
  }
  .leading { display: flex; align-items: center; }
  .trailing { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
  .rules-wrap { display: contents; }
  .title {
    text-align: center;
    font-size: 1.3rem;
    color: var(--text);
    white-space: nowrap;
  }

  .icon-btn {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    border-radius: var(--r-pill);
    background: var(--surface);
    color: var(--text);
    transition: transform var(--dur-fast) var(--ease-out), background var(--dur) ease;
  }
  .icon-btn:active { transform: scale(0.92); }
  .pause-btn { background: var(--overlay); color: var(--text); }

  .play-area {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .hud {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .scores {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .stat {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 12px;
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--r-md);
    transition: border-color var(--dur) ease, box-shadow var(--dur) ease;
  }
  .stat.new-best {
    border-color: var(--c-gold);
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-gold) calc(35% * var(--glow)), transparent);
  }
  .stat-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--text-dim);
    white-space: nowrap;
  }
  .stat-val {
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: var(--text);
    line-height: 1.1;
  }
  .best-tag {
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--c-gold);
  }

  .modes {
    display: flex;
    gap: 6px;
    align-items: stretch;
    transition: opacity var(--dur) ease;
  }
  .modes.locked { opacity: 0.6; }
  .modes.locked button { cursor: default; }
  .pill-group {
    display: flex;
    gap: 3px;
    padding: 3px;
    background: var(--bg-sunk);
    border: 1.5px solid var(--line);
    border-radius: var(--r-pill);
  }
  .pill-group.speed { flex: 3; }
  .pill-group.edges { flex: 2; }
  .pill-group button {
    position: relative;
    flex: 1;
    min-height: 36px;
    padding: 0 6px;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--text-dim);
    font-family: var(--font-display);
    font-size: 0.88rem;
    font-weight: 700;
    white-space: nowrap;
    transition: background var(--dur) var(--ease-out), color var(--dur) ease, transform var(--dur-fast) var(--ease-out);
  }
  /* 44px touch target vertically while staying slim visually. */
  .pill-group button::after {
    content: '';
    position: absolute;
    inset: -4px 0;
  }
  .pill-group button:active { transform: scale(0.95); }
  .pill-group button.on {
    background: var(--accent);
    color: var(--on-accent);
  }

  .stage {
    flex: 1 1 0;
    min-height: 0;
    display: grid;
    place-items: center;
    width: 100%;
  }

  .board-frame {
    position: relative;
    border-radius: var(--r-md);
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    box-shadow: 0 0 0 1.5px var(--line-strong), var(--shadow);
  }
  canvas {
    display: block;
    touch-action: none;
  }

  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .overlay.ready {
    align-items: end;
    padding-bottom: 18px;
    pointer-events: none;
  }
  .ready-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 12px 16px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--bg-raised) 88%, transparent);
    border: 1.5px solid var(--line-strong);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    box-shadow: var(--shadow);
  }
  .ready-btn { pointer-events: auto; }
  .hint {
    font-size: 0.92rem;
    font-weight: 600;
    color: var(--text);
    text-align: center;
  }

  .overlay.frosted {
    background: var(--scrim-soft);
    backdrop-filter: blur(6px);
    -webkit-backdrop-filter: blur(6px);
  }
  .modal-card {
    width: min(260px, 100%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 18px 16px;
    border-radius: var(--r-lg);
    background: var(--bg-raised);
    border: 1.5px solid var(--line-strong);
    box-shadow: var(--shadow);
    text-align: center;
  }
  .modal-card h3 {
    font-size: 1.35rem;
    color: var(--text);
  }
  .final-score {
    font-size: 1.05rem;
    color: var(--text-dim);
  }
  .final-score b {
    font-family: var(--font-display);
    font-size: 1.35rem;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .trophy-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 20%, var(--surface));
    border: 1px solid color-mix(in srgb, var(--c-gold) 55%, transparent);
    color: var(--c-gold);
    font-family: var(--font-display);
    font-size: 0.95rem;
    font-weight: 800;
  }
  .modal-actions {
    width: 100%;
    display: flex;
    gap: 8px;
    justify-content: center;
    margin-top: 2px;
  }

  .steer { flex: none; }
  .dpad {
    display: grid;
    grid-template-columns: repeat(3, minmax(60px, 84px));
    grid-template-rows: repeat(2, 50px);
    gap: 8px;
    justify-content: center;
    padding-top: 2px;
  }
  .pad-btn {
    min-width: 60px;
    min-height: 50px;
    border-radius: var(--r-md);
    background: var(--surface);
    border: 1.5px solid var(--line-strong);
    color: var(--text);
    font-size: 1.2rem;
    line-height: 1;
    display: grid;
    place-items: center;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    transition: transform 80ms var(--ease-out), background 100ms ease, border-color 100ms ease;
  }
  .pad-btn.up { grid-column: 2; grid-row: 1; }
  .pad-btn.left { grid-column: 1; grid-row: 2; }
  .pad-btn.down { grid-column: 2; grid-row: 2; }
  .pad-btn.right { grid-column: 3; grid-row: 2; }
  .pad-btn.pressed, .pad-btn:active {
    transform: scale(0.94);
    background: color-mix(in srgb, var(--accent) 26%, var(--surface));
    border-color: var(--accent);
    color: var(--accent);
  }

  @media (orientation: landscape) and (max-height: 520px) {
    .shell {
      max-width: 920px;
    }
    .play-area {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(220px, 280px);
      grid-template-rows: auto minmax(0, 1fr);
      grid-template-areas: 'board hud' 'board pad';
      align-items: center;
      column-gap: 16px;
      row-gap: 10px;
    }
    .stage { grid-area: board; height: 100%; }
    .hud { grid-area: hud; align-self: end; }
    .steer { grid-area: pad; align-self: start; }
    .dpad {
      grid-template-columns: repeat(3, minmax(56px, 72px));
      grid-template-rows: repeat(2, 48px);
    }
    .pad-btn { min-width: 56px; min-height: 48px; }
    .modes { flex-direction: column; }
  }
</style>
