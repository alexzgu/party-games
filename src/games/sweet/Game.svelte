<script lang="ts">
  // Sweet Tooth (#/sweet): match three, alone or two taking turns on one phone. logic.ts works out
  // everything a swap leads to; this shows it step by step. Taps wait until the sweets have settled.
  import { onDestroy, tick } from 'svelte';
  import { gameAbout, gameName } from '../../app.config';
  import ArcadeShell from '../../components/ArcadeShell.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import Confetti from '../quick/Confetti.svelte';
  import Rules from './Rules.svelte';
  import Sweet from './Sweet.svelte';
  import { COLS, colOf, hint, near, newBoard, rowOf, ROWS, swap, type Board, type Step, type Tile } from './logic';
  import { DUEL_MOVES, MOVES, newMatch, resolveMove, RUSH_SECONDS, scored, timeUp, winner, type Match, type Mode } from './match';
  import { nope, pop, slide, whoosh } from './sounds';
  import { loadBest, loadGame, loadMode, recordBest, saveGame, saveMode } from './store';

  const SWAP = 170, POP = 210, FALL = 270, IDLE = 7000;
  const NAMES = ['Pink', 'Blue'];
  const COLOR = ['var(--accent)', 'var(--sweet-5)'];
  const MODES: { value: Mode; label: string }[] = [{ value: 'moves', label: 'Classic' }, { value: 'rush', label: 'Rush' }, { value: 'duel', label: 'Duel' }];
  const HINT: Record<Mode, string> = {
    moves: `${gameAbout('sweet')}. ${MOVES} moves`,
    rush: `${RUSH_SECONDS} seconds. Go fast`,
    duel: `Two players, ${DUEL_MOVES} moves each. Make a special sweet to go again`,
  };

  const kept = loadGame();
  let mode = $state<Mode>(kept?.match.mode ?? loadMode());
  let phase = $state<'ready' | 'playing' | 'paused' | 'over'>(kept ? 'paused' : 'ready');
  // svelte-ignore state_referenced_locally
  let match = $state.raw(kept?.match ?? newMatch(mode));
  let board: Board = kept?.board ?? newBoard();
  /** Authoritative post-move state persisted on save/pagehide/destroy so mid-cascade reloads stay atomic. */
  // svelte-ignore state_referenced_locally
  let committed: { board: Board; match: Match } = { board, match };
  /** What is on screen: the sweets, and the ones popping. */
  let cells = $state.raw<(Tile | null)[]>(board);
  let popping = $state.raw(new Set<number>());
  /** Sweets new to the board, by id: how many rows up they start. */
  let falling = $state.raw(new Map<number, number>());
  let flashes = $state.raw<Step['fired']>([]);
  let cheer = $state<{ text: string; n: number } | null>(null);
  let picked = $state<number | null>(null);
  let nudge = $state.raw<readonly number[]>([]);
  let busy = $state(false);
  let seconds = $state(kept?.seconds ?? RUSH_SECONDS);
  // svelte-ignore state_referenced_locally
  let best = $state(loadBest(mode));
  let newBest = $state(false);
  let boardEl: HTMLElement | undefined = $state();
  /** Goes up with each new game and on leaving: a move still being shown then stops. */
  let run = 0;

  const score = $derived(match.scores[0]);
  const won = $derived(winner(match));
  const tiles = $derived(cells.flatMap((t, i) => (t ? [{ ...t, at: i }] : [])).sort((a, b) => a.id - b.id));

  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  let cheers = 0;
  const shout = (text: string) => (cheer = { text, n: ++cheers });

  /** Persists the authoritative post-move snapshot (or clears it when the committed move ends the game). */
  const keep = () => {
    if (committed.match.over) saveGame(null);
    else saveGame({ board: committed.board, match: committed.match, seconds });
  };
  const persist = () => { if (phase === 'playing' || (phase === 'paused' && busy)) keep(); };

  function fresh(play: boolean) {
    run++;
    saveGame(null);
    match = newMatch(mode);
    board = newBoard();
    committed = { board, match };
    cells = board;
    popping = new Set();
    falling = new Map();
    flashes = [];
    cheer = null;
    picked = null;
    busy = false;
    newBest = false;
    seconds = RUSH_SECONDS;
    best = loadBest(mode);
    phase = play ? 'playing' : 'ready';
  }
  function pickMode(m: Mode) { mode = m; saveMode(m); fresh(false); }
  function start() { unlockAudio(); if (phase === 'over') fresh(true); else phase = 'playing'; }
  const hold = () => { if (phase === 'playing') { phase = 'paused'; picked = null; keep(); } };

  async function show(step: Step, chain: number, mine: number) {
    pop(chain);
    if (step.fired.length) whoosh(step.fired.at(-1)!.special);
    if (step.fired.length || chain > 1) haptic.correct(); else haptic.light();
    popping = new Set(step.gone);
    flashes = step.fired;
    match = scored(match, step.points);
    shout(chain ? `+${step.points} ×${chain + 1}` : `+${step.points}`);
    await wait(POP);
    if (mine !== run) return;
    popping = new Set();
    flashes = [];
    // The survivors and any new special, still in place, then down they all go.
    cells = step.left;
    await tick();
    void boardEl?.offsetHeight;
    const had = new Set(step.left.flatMap((t) => (t ? [t.id] : [])));
    const drop = new Map<number, number>();
    for (let c = 0; c < COLS; c++) {
      const made = step.board.filter((t, i) => colOf(i) === c && !had.has(t.id));
      for (const t of made) drop.set(t.id, made.length);
    }
    falling = drop;
    cells = step.board;
    board = step.board;
    await wait(FALL);
  }

  async function play(from: number, to: number) {
    if (busy || phase !== 'playing') return;
    const mine = run;
    busy = true;
    picked = null;
    unlockAudio();
    slide();
    const steps = swap(board, from, to);
    const outcome = steps.length ? resolveMove(board, match, steps) : null;
    if (outcome) {
      // Commit and persist the full settled post-move state atomically before visual cascade delays run.
      committed = { board: outcome.board, match: outcome.match };
      keep();
    }
    const turned = [...board];
    [turned[from], turned[to]] = [board[to], board[from]];
    cells = turned;
    await wait(SWAP);
    if (mine !== run) return;
    if (!outcome) {
      nope();
      cells = board;
      await wait(SWAP);
      if (mine === run) { busy = false; if (phase === 'playing' && seconds <= 0) finish(); }
      return;
    }
    for (const [i, step] of steps.entries()) {
      await show(step, i, mine);
      if (mine !== run) return;
    }
    match = outcome.match;
    if (outcome.four && mode === 'duel') shout('Go again!');
    if (outcome.match.over || (mode === 'rush' && seconds <= 0)) return finish();
    if (outcome.shuffled) {
      shout('No moves. Shuffle!');
      sfx.reveal();
      await wait(500);
      if (mine !== run) return;
      board = outcome.board;
      cells = board;
      await wait(FALL);
      if (mine !== run) return;
    }
    busy = false;
    keep();
  }

  function finish() {
    saveGame(null);
    match = timeUp(committed.match);
    board = committed.board;
    cells = board;
    committed = { board, match };
    busy = false;
    picked = null;
    phase = 'over';
    const duel = mode === 'duel', w = winner(match), points = match.scores[0];
    newBest = recordBest(mode, points);
    best = loadBest(mode);
    if (newBest || duel) { sfx.win(); haptic.end(); } else sfx.reveal();
    if (!match.scores.some(Boolean)) return;
    record({
      game: 'sweet', packs: [],
      title: duel ? (w === null ? `A draw at ${points}` : `${NAMES[w]} beat ${NAMES[1 - w]} ${match.scores[w]}–${match.scores[1 - w]}`)
        : `${mode === 'rush' ? 'Rush' : 'Classic'}: ${points}${newBest ? ' (New best!)' : ''}`,
      scores: match.scores.map((s, i) => ({ name: duel ? NAMES[i] : 'Solo', score: s })).sort((a, b) => b.score - a.score),
    });
  }

  // --- swiping and tapping ---
  let drag: { id: number; cell: number; x: number; y: number } | null = null;
  function cellAt(x: number, y: number): number | null {
    const box = boardEl?.getBoundingClientRect();
    if (!box) return null;
    const c = Math.floor(((x - box.left) / box.width) * COLS), r = Math.floor(((y - box.top) / box.height) * ROWS);
    return c >= 0 && c < COLS && r >= 0 && r < ROWS ? r * COLS + c : null;
  }
  function down(e: PointerEvent) {
    if (phase !== 'playing' || busy || drag || e.button !== 0) return;
    const cell = cellAt(e.clientX, e.clientY);
    if (cell === null) return;
    drag = { id: e.pointerId, cell, x: e.clientX, y: e.clientY };
    boardEl?.setPointerCapture?.(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (drag?.id !== e.pointerId || !boardEl) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < (boardEl.clientWidth / COLS) * 0.4) return;
    const { cell } = drag;
    drag = null;
    step(cell, Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : 0, Math.abs(dx) > Math.abs(dy) ? 0 : Math.sign(dy));
  }
  function up(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const { cell } = drag;
    drag = null;
    if (e.type === 'pointerup') choose(cell);
  }
  /** Swaps `cell` with its neighbour that way, if there is one. */
  function step(cell: number, dx: number, dy: number) {
    const c = colOf(cell) + dx, r = rowOf(cell) + dy;
    if (c >= 0 && c < COLS && r >= 0 && r < ROWS) void play(cell, r * COLS + c);
  }
  function choose(cell: number) {
    if (busy || phase !== 'playing') return;
    if (picked !== null && near(picked, cell)) return void play(picked, cell);
    picked = picked === cell ? null : cell;
    sfx.tick();
    haptic.light();
  }

  // Keys: arrows move a cursor, Enter picks, an arrow then swaps.
  let cursor = $state<number | null>(null);
  const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowRight: [1, 0] };
  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
    const button = (e.target as Element | null)?.closest?.('button');
    const way = ARROWS[e.key];
    if (e.key === ' ' && !button) {
      e.preventDefault();
      if (e.repeat) return;
      if (phase === 'playing') hold(); else start();
    } else if (phase !== 'playing') return;
    else if (way) {
      e.preventDefault();
      if (picked !== null) return step(picked, ...way);
      const from = cursor ?? Math.floor(ROWS / 2) * COLS + Math.floor(COLS / 2);
      const c = Math.min(COLS - 1, Math.max(0, colOf(from) + way[0])), r = Math.min(ROWS - 1, Math.max(0, rowOf(from) + way[1]));
      cursor = cursor === null ? from : r * COLS + c;
    } else if (e.key === 'Enter' && !button && cursor !== null) { e.preventDefault(); choose(cursor); }
  }

  // Rush: the clock runs on while sweets fall; the move being shown still counts.
  $effect(() => {
    if (phase !== 'playing' || mode !== 'rush') return;
    let before = performance.now();
    const timer = setInterval(() => {
      const now = performance.now(), was = Math.ceil(seconds);
      seconds = Math.max(0, seconds - (now - before) / 1000);
      before = now;
      if (Math.ceil(seconds) < was && was <= 6 && was > 1) sfx.warn();
      if (seconds <= 0 && !busy) finish();
    }, 100);
    const hidden = () => { if (document.hidden) hold(); };
    window.addEventListener('blur', hold);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      clearInterval(timer);
      window.removeEventListener('blur', hold);
      document.removeEventListener('visibilitychange', hidden);
    };
  });
  $effect(() => (phase === 'playing' ? holdAwake() : undefined));
  // Nothing done for a while: two sweets that would work wiggle.
  $effect(() => {
    void picked; void cursor;
    if (phase !== 'playing' || busy) return;
    const timer = setTimeout(() => (nudge = hint(board) ?? []), IDLE);
    return () => { clearTimeout(timer); nudge = []; };
  });
  onDestroy(() => { run++; if (phase === 'playing' || (phase === 'paused' && busy)) keep(); });
</script>

<svelte:window {onkeydown} onpagehide={persist} />

<ArcadeShell title={gameName('sweet')} onpause={phase === 'playing' ? hold : undefined} onrules={hold}>
  {#snippet rules()}<Rules />{/snippet}
  {#snippet hud()}
    {#if mode === 'duel'}
      {#each NAMES as name, i (name)}
        <div class="stat" class:now={phase === 'playing' && match.turn === i} style:--who={COLOR[i]} aria-current={phase === 'playing' && match.turn === i ? 'true' : undefined}>
          <span><i class="chip"></i>{name}<small>{match.left[i]} left</small></span><b>{match.scores[i]}</b>
        </div>
      {/each}
    {:else}
      <div class="stat"><span>Score</span><b>{score}</b></div>
      <div class="stat" class:low={mode === 'rush' ? seconds <= 10 : match.left[0] <= 3}><span>{mode === 'rush' ? 'Seconds' : 'Moves'}</span><b>{mode === 'rush' ? Math.ceil(seconds) : match.left[0]}</b></div>
      <div class="stat"><span>Best</span><b>{Math.max(best, score)}</b></div>
    {/if}
  {/snippet}

  <div class="board" style:--cols={COLS} style:--rows={ROWS} class:quiet={phase !== 'playing'} style:--who={COLOR[match.turn]} class:duel={mode === 'duel'}>
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="grid" bind:this={boardEl} role="application" aria-label="{gameName('sweet')} board" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
      {#if picked !== null}<div class="ring" style:translate="{colOf(picked) * 100}% {rowOf(picked) * 100}%"></div>{/if}
      {#if cursor !== null && phase === 'playing'}<div class="ring cursor" style:translate="{colOf(cursor) * 100}% {rowOf(cursor) * 100}%"></div>{/if}
      {#each tiles as t (t.id)}
        <div class="cell" style:translate="{colOf(t.at) * 100}% {rowOf(t.at) * 100}%">
          <div class="sweet" class:pop={popping.has(t.id)} class:drop={falling.has(t.id)} class:nudge={nudge.includes(t.at)} class:picked={picked === t.at} style:--up={falling.get(t.id) ?? 0}>
            <Sweet kind={t.kind} special={t.special} />
          </div>
        </div>
      {/each}
      {#each flashes as f, i (i)}<div class="flash {f.special}" style:--c={colOf(f.at)} style:--r={rowOf(f.at)}></div>{/each}
    </div>
    {#if cheer && phase === 'playing'}{#key cheer.n}<div class="cheer" aria-hidden="true">{cheer.text}</div>{/key}{/if}
    {#if phase !== 'playing'}
      <div class="cover">
        <div class="card pop-in" role="status">
          {#if phase === 'ready'}
            <Segmented label="Mode" options={MODES} bind:value={() => mode, pickMode} />
            <p>{HINT[mode]}</p>
            <Button size="sm" guardMs={0} onclick={start}>Play</Button>
          {:else if phase === 'paused'}
            <h3>Paused</h3>
            <div class="buttons"><Button size="sm" onclick={start}>Resume</Button><Button size="sm" variant="secondary" onclick={() => fresh(false)}>Restart</Button></div>
          {:else}
            <h3>{mode !== 'duel' ? `${score} points` : won === null ? 'A draw!' : `${NAMES[won]} wins!`}</h3>
            <p>{#if mode === 'duel'}{match.scores[0]}–{match.scores[1]}{:else if newBest}<b class="gold">🏆 New best!</b>{:else}Best: {best}{/if}</p>
            <div class="buttons"><Button size="sm" guardMs={500} onclick={start}>Play again</Button><Button size="sm" variant="secondary" guardMs={500} onclick={() => fresh(false)}>Change mode</Button></div>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</ArcadeShell>
{#if phase === 'over' && (newBest || won !== null)}<Confetti />{/if}

<style>
  .stat { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 5px 10px; border: 1.5px solid var(--line); border-radius: var(--r-md); background: var(--surface); }
  .stat span { min-width: 0; font-size: 0.85rem; font-weight: 700; color: var(--text-dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .stat small { margin-left: 6px; font-size: 0.8rem; font-weight: 600; }
  .stat b { font-family: var(--font-display); font-size: 1.2rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .stat.now { border-color: var(--who); background: color-mix(in srgb, var(--who) 22%, var(--surface)); }
  .stat.low b { color: var(--c-bad); }
  .chip { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: var(--who); }

  .board {
    --side: min(100cqw / var(--cols), 100cqh / var(--rows));
    position: relative; width: calc(var(--side) * var(--cols)); height: calc(var(--side) * var(--rows)); border-radius: var(--r-md); background: var(--bg-raised); box-shadow: 0 0 0 1.5px var(--line-strong), var(--shadow);
  }
  .board.duel:not(.quiet) { box-shadow: 0 0 0 3px var(--who), var(--shadow); }
  .grid { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; touch-action: none; user-select: none; -webkit-user-select: none; cursor: pointer;
    background: repeating-conic-gradient(var(--overlay) 0 25%, transparent 0 50%) 0 0 / calc(200% / var(--cols)) calc(200% / var(--rows)); }
  .quiet .cell { opacity: 0.45; }
  .cell, .ring { position: absolute; top: 0; left: 0; width: calc(100% / var(--cols)); height: calc(100% / var(--rows)); }
  .cell { transition: translate 0.17s ease-in-out; }
  .sweet { width: 100%; height: 100%; padding: 7%; }
  .sweet.picked { transform: scale(1.1); }
  .sweet.pop { animation: pop 0.21s ease-in forwards; }
  .sweet.drop { animation: drop 0.26s cubic-bezier(0.4, 0, 0.7, 1); }
  .sweet.nudge { animation: nudge 0.7s ease-in-out infinite; }
  .ring { border: 3px solid var(--text); border-radius: 22%; }
  .cursor { border-style: dashed; border-width: 2px; }
  .flash { position: absolute; pointer-events: none; background: var(--sweet-shine); animation: flash 0.21s ease-out forwards; }
  .flash.row { left: 0; right: 0; top: calc(var(--r) * 100% / var(--rows)); height: calc(100% / var(--rows)); }
  .flash.col { top: 0; bottom: 0; left: calc(var(--c) * 100% / var(--cols)); width: calc(100% / var(--cols)); }
  .flash.burst { left: calc((var(--c) - 1) * 100% / var(--cols)); top: calc((var(--r) - 1) * 100% / var(--rows)); width: calc(300% / var(--cols)); height: calc(300% / var(--rows)); border-radius: 30%; }
  .flash.rainbow { inset: 0; }
  .cheer {
    position: absolute; left: 0; right: 0; top: 36%; pointer-events: none; text-align: center; font-family: var(--font-display); font-weight: 800; font-size: 2rem; color: var(--sweet-shine);
    text-shadow: 0 2px 0 var(--pad-ink), 0 0 10px var(--pad-ink), 0 0 4px var(--pad-ink); animation: cheer 0.9s ease-out forwards;
  }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; padding: 10px; }
  .card { max-width: 100%; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px 14px; text-align: center; border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow); }
  .card h3 { font-size: 1.4rem; }
  .card p { font-weight: 600; color: var(--text-dim); }
  .gold { color: var(--c-gold); }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  @keyframes pop { 30% { transform: scale(1.18); } to { transform: scale(0); opacity: 0; } }
  @keyframes drop { from { transform: translateY(calc(var(--up) * -100%)); } }
  @keyframes nudge { 30% { transform: rotate(-9deg) scale(1.06); } 70% { transform: rotate(9deg) scale(1.06); } }
  @keyframes flash { from { opacity: 0.85; } to { opacity: 0; } }
  @keyframes cheer { 0% { opacity: 0; transform: scale(0.7); } 20% { opacity: 1; transform: scale(1.05); } 60% { opacity: 1; } 100% { opacity: 0; transform: translateY(-40px); } }
  @media (prefers-reduced-motion: reduce) {
    .cell { transition: none; }
    .sweet.pop { animation: none; opacity: 0.25; }
    .sweet.drop, .sweet.nudge, .cheer { animation: none; }
    .sweet.nudge { outline: 3px dashed var(--text); outline-offset: -3px; border-radius: 22%; }
    .flash { display: none; }
  }
</style>
