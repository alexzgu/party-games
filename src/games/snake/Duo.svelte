<script lang="ts">
  // Snake for two (duo.ts), on one phone, each with four arrows under the board, or with `duet` a
  // phone each: the one that opened the room plays the game for both and sends the board as it
  // changes (words.ts). No text boxes anywhere, so an iPhone's Shake to Undo never comes up mid-game.
  import { gameName } from '../../app.config';
  import { untrack } from 'svelte';
  import { back, go as open } from '../../lib/router.svelte';
  import type { Duet } from '../../lib/room/duet.svelte';
  import { swipeDir } from './logic';
  import { read, type Msg } from './words';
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

  let { mode, onmode, duet }: { mode: DuoMode; onmode: (m: Mode) => void; duet?: Duet } = $props();

  // svelte-ignore state_referenced_locally
  /** The snake played here when each has a phone: the host's is green. Null: both. */
  const mine = duet ? (duet.role === 'host' ? 0 : 1) : null;
  const guest = mine === 1;
  const names = $derived(!duet ? ['Green', 'Blue'] : mine === 0 ? ['You', duet.friend] : [duet.friend, 'You']);
  /** The same for History, where "You" would not last. */
  const recorded = $derived(!duet ? names : mine === 0 ? [duet.me, duet.friend] : [duet.friend, duet.me]);
  const live = $derived(!duet || duet.live);
  const say = (m: Msg) => duet?.send(m);
  const COLOR = ['var(--c-snake)', 'var(--c-snake-2)'];
  const HINT: Record<DuoMode, string> = { versus: `Don’t crash first. First to ${WIN_ROUNDS} rounds`, together: 'Share the apples. One crashes, the other plays on' };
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
    if (guest) return; // its board comes from the host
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
    if (newBest || (mode === 'versus' && (mine === null || game.wins[mine] === WIN_ROUNDS))) sfx.win();
    if (mode === 'together' && !score) return;
    const how = `${SPEED_LABEL[prefs.speed]} · ${prefs.wrap ? 'Wrap' : 'Walls'}`;
    const [a, b] = game.wins;
    record({
      game: 'snake', packs: [],
      title: mode === 'versus' ? `${recorded[a > b ? 0 : 1]} beat ${recorded[a > b ? 1 : 0]} ${Math.max(a, b)}–${Math.min(a, b)}` : `Together: ${score} apple${score === 1 ? '' : 's'}${newBest ? ' (New best!)' : ''}`,
      scores: recorded.map((name, i) => ({ name, score: mode === 'versus' ? game.wins[i] : game.snakes[i].eaten })).sort((x, y) => y.score - x.score),
      details: [`Mode: ${how}`],
    });
  }

  function tick() {
    show(duoTick(game));
  }

  /** The board after a step. */
  function show(next: Duo) {
    const before = game;
    game = next;
    if (game.snakes.some((s, i) => s.crashed && !before.snakes[i].crashed) && game.phase === 'playing') { sfx.pass(); haptic.pass(); }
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
    if (guest) { if (game.phase === 'playing') say({ t: 'turn', dir }); return; }
    if (duet && game.phase !== 'playing') return;
    game = duoTurn(game, i, dir);
  }

  function pause() {
    if (game.phase !== 'playing') return;
    game = { ...game, phase: 'paused' };
    if (guest) say({ t: 'pause' });
  }
  function go() {
    if (guest) { unlockAudio(); if (game.phase !== 'ready' && game.phase !== 'playing') say({ t: 'go' }); return; }
    if (!live) return;
    if (game.phase === 'round') { lay(nextRound(game)); return; }
    if (game.phase === 'over') { lay({ ...newDuo(mode, prefs), phase: 'playing' }); return; }
    if (game.phase === 'playing') return;
    unlockAudio();
    hold = READY;
    game = { ...game, phase: 'playing' };
  }

  // --- a phone each ---

  /** Guest: the host's board. */
  function follow(next: Duo) {
    const before = game;
    if (next.mode !== mode) onmode(next.mode);
    prefs = next.settings;
    if (next.phase !== before.phase && (next.phase === 'ready' || before.phase === 'ready')) { best = loadBest(prefs, next.mode); newBest = false; }
    const moved = next.snakes.some((s, i) => {
      const a = s.snake[0], b = before.snakes[i].snake[0];
      return s.crashed !== before.snakes[i].crashed || a?.x !== b?.x || a?.y !== b?.y;
    });
    if (before.phase === 'playing' && next.phase !== 'paused' && next.phase !== 'ready' && (moved || next.phase !== 'playing')) { show(next); return; }
    if (moved) { progress = 1; left = [null, null]; }
    game = next;
  }

  function hear(m: Msg) {
    if (m.t === 'duo') { if (guest) follow(m.game); return; }
    if (guest) return;
    if (m.t === 'hi') say({ t: 'duo', game });
    else if (m.t === 'turn') { if (game.phase === 'playing') game = duoTurn(game, 1, m.dir); }
    else if (m.t === 'pause') pause();
    else if (game.phase !== 'ready' && game.phase !== 'playing') go();
  }

  $effect(() => {
    if (!duet) return;
    duet.hear = (note) => { const m = read(note); if (m) untrack(() => hear(m)); };
    return () => { duet.hear = null; };
  });
  $effect(() => {
    if (!duet) return;
    if (!live) untrack(() => { if (game.phase === 'playing') game = { ...game, phase: 'paused' }; });
    else if (guest) say({ t: 'hi' });
  });
  // Host: whatever changes on the board, the other phone hears.
  $effect(() => { if (duet && !guest && live) say({ t: 'duo', game }); });

  // With a phone each, a swipe on the board steers too.
  let swipe: { id: number; x: number; y: number } | null = null;
  function boardDown(e: PointerEvent) { if (mine !== null && game.phase === 'playing') swipe = { id: e.pointerId, x: e.clientX, y: e.clientY }; }
  function boardMove(e: PointerEvent) {
    if (swipe?.id !== e.pointerId || mine === null) return;
    const dir = swipeDir(e.clientX - swipe.x, e.clientY - swipe.y);
    if (!dir) return;
    swipe = { id: swipe.id, x: e.clientX, y: e.clientY };
    press(mine, dir);
  }
  const boardUp = () => { swipe = null; };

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
    if (arrow || letter) press(mine ?? (arrow ? 1 : 0), arrow ?? letter);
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
      if (guest) {
        // Moves on when the host's next board is here (show), and waits for it at the end of a step.
        progress = Math.min(1, progress + dt / duoStepMs(game));
        raf = requestAnimationFrame(frame);
        paint();
        return;
      }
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
    <button class="round" onclick={() => (duet ? back('/snake') : back())} aria-label={duet ? 'Leave the room' : 'Back'}>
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
      {#each game.wins as n, i (i)}<div class="stat" style:--snake={COLOR[i]}><span><i></i>{names[i]}</span><b>{n}<small>/{WIN_ROUNDS}</small></b></div>{/each}
    {:else if mine !== null}
      {#each game.snakes as s, i (i)}<div class="stat" class:out={s.crashed && phase !== 'ready'} style:--snake={COLOR[i]}><span><i></i>{names[i]}</span><b>{s.eaten}</b></div>{/each}
    {:else}
      <div class="stat"><span>Apples</span><b>{score}</b></div>
      <div class="stat"><span>Best</span><b>{Math.max(best, score)}</b></div>
    {/if}
  </div>

  <div class="stage" bind:this={stage}>
    <div class="board" role="application" aria-label="{gameName('snake')} board" style:width="{size}px" style:height="{size}px" onpointerdown={boardDown} onpointermove={boardMove} onpointerup={boardUp} onpointercancel={boardUp}>
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if !live}
        <div class="cover dim"><div class="card pop-in" role="status"><h3>Lost {duet?.friend || 'the other phone'}</h3><p>Trying to get back in touch…</p><Button size="sm" variant="secondary" onclick={() => back('/snake')}>Leave</Button></div></div>
      {:else if phase === 'ready' && guest}
        <div class="cover">
          <div class="card pop-in">
            <h3>{mode === 'versus' ? 'Versus' : 'Together'}</h3>
            <p>{HINT[mode]}</p>
            <p>{SPEED_LABEL[prefs.speed]} · {prefs.wrap ? 'Wrap' : 'Walls'}</p>
            <p role="status">Waiting for {duet?.friend} to start</p>
          </div>
        </div>
      {:else if phase === 'ready'}
        <div class="cover">
          <div class="card pop-in">
            {#if duet}<Segmented label="Mode" options={[{ value: 'together', label: 'Together' }, { value: 'versus', label: 'Versus' }]} bind:value={() => mode, onmode} />
            {:else}<ModePick {mode} {onmode} />{/if}
            <Segmented label="Speed" options={SPEEDS.map((value) => ({ value, label: SPEED_LABEL[value] }))} bind:value={() => prefs.speed, (speed) => setPrefs({ ...prefs, speed })} />
            <Segmented label="Edges" options={[{ value: 'walls', label: 'Walls' }, { value: 'wrap', label: 'Wrap' }]} bind:value={() => (prefs.wrap ? 'wrap' : 'walls'), (v) => setPrefs({ ...prefs, wrap: v === 'wrap' })} />
            <p>{HINT[mode]}</p>
            {#if duet}<Button size="sm" guardMs={0} onclick={go}>Play</Button>
            {:else}
              <div class="buttons">
                <Button size="sm" guardMs={0} onclick={() => { unlockAudio(); open('/snake/open'); }} tip="Shows a code for your friend's phone to scan">A phone each</Button>
                <Button size="sm" variant="secondary" guardMs={0} onclick={go} tip="Both play on this phone">Share this one</Button>
                <Button size="sm" variant="ghost" guardMs={0} onclick={() => { unlockAudio(); open('/snake/join'); }} tip="Type in the code on your friend's phone">Join</Button>
              </div>
            {/if}
          </div>
        </div>
      {:else if phase !== 'playing'}
        <div class="cover dim">
          <div class="card pop-in" role="status">
            {#if phase === 'paused'}<h3>Paused</h3>
            {:else if phase === 'round'}<h3>{game.took === null ? 'Both crashed!' : game.took === mine ? 'You take it!' : `${names[game.took]} takes it!`}</h3><p>{game.wins[0]}–{game.wins[1]}</p>
            {:else if mode === 'versus'}{@const w = game.wins[0] > game.wins[1] ? 0 : 1}<h3>{w === mine ? 'You win!' : `${names[w]} wins!`}</h3><p>{game.wins[0]}–{game.wins[1]}</p>
            {:else}<h3>Game over</h3><p>{score} apple{score === 1 ? '' : 's'}{#if newBest}<br /><b class="gold">🏆 New best!</b>{/if}</p>{/if}
            <div class="buttons">
              <Button size="sm" guardMs={phase === 'paused' ? 120 : 500} onclick={go}>{phase === 'paused' ? 'Resume' : phase === 'round' ? 'Next round' : 'Play again'}</Button>
              {#if phase !== 'round' && !guest && !(duet && phase === 'paused')}<Button size="sm" variant="secondary" guardMs={phase === 'paused' ? 120 : 500} onclick={() => lay(newDuo(mode, prefs))}>{phase === 'paused' ? 'Restart' : 'Change mode'}</Button>{/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="pads">
    {#each names as name, i (i)}
      {#if mine === null || mine === i}<div class="pad" class:out={game.snakes[i].crashed && phase === 'playing'}><ArcadePad label={mine === null ? name : 'Steer'} color={COLOR[i]} onpress={(dir) => press(i, dir)} /></div>{/if}
    {/each}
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
  .stat span { overflow: hidden; text-overflow: ellipsis; }
  .stat.out, .pad.out { opacity: 0.45; }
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
  .pad { flex: 1; min-width: 0; max-width: 270px; display: flex; }
  @media (orientation: landscape) and (max-height: 520px) {
    .shell { max-width: 920px; display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) minmax(290px, 340px); column-gap: 16px; }
    .stage { grid-area: 1 / 1 / 4 / 2; height: 100%; }
    header { grid-area: 1 / 2; }
    .hud { grid-area: 2 / 2; }
    .pads { grid-area: 3 / 2; align-self: center; }
  }
</style>
