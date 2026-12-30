<script lang="ts">
  // Paddle Battle (#/pong): two at the ends of one phone, or one against the bot. The rules run at a
  // fixed 120 steps a second (logic.ts); each frame puts the ball and paddles in place directly.
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import ArcadeShell from '../../components/ArcadeShell.svelte';
  import Button from '../../components/Button.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import { atKeys } from '../../lib/arrowPads.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import Confetti from '../quick/Confetti.svelte';
  import Rules from './Rules.svelte';
  import { H, newGame, PAD_H, PAD_W, PAD_Y, pause, R, start, step, W, WIN, winner, type Game, type Mode } from './logic';
  import { hit, wall } from './sounds';
  import { loadMode, loadRally, recordRally, saveMode } from './store';

  const DT = 1 / 120;
  /** How fast a held key moves a paddle. */
  const KEY = 130;
  const MODES: { value: Mode; label: string }[] = [{ value: 'two', label: 'Two' }, { value: 'easy', label: 'Easy' }, { value: 'hard', label: 'Hard' }];

  let mode = $state<Mode>(loadMode());
  // svelte-ignore state_referenced_locally
  let game: Game = newGame(mode);
  // What the page shows; the moving parts are placed by draw().
  // svelte-ignore state_referenced_locally
  let phase = $state(game.phase);
  let scores = $state.raw<readonly number[]>([0, 0]);
  let rally = $state(0);
  let longest = $state(0);
  let won = $state<0 | 1 | null>(null);
  let bestRally = $state(loadRally());
  let newBest = $state(false);
  /** Goes up with each point, for the flash at the end that let it in. */
  let flash = $state<{ side: number; n: number } | null>(null);

  let table: HTMLElement | undefined = $state();
  let ballEl: HTMLElement | undefined = $state();
  let padEls = $state<(HTMLElement | undefined)[]>([]);
  const names = $derived(mode === 'two' ? ['Orange', 'Blue'] : ['You', 'Bot']);

  const put = (el: HTMLElement | undefined, x: number, y: number) => {
    if (el && table) el.style.transform = `translate(${(x / W) * table.clientWidth}px, ${(y / H) * table.clientHeight}px) translate(-50%, -50%)`;
  };
  function draw() {
    put(ballEl, game.ball.x, game.ball.y);
    game.pads.forEach((x, i) => put(padEls[i], x, PAD_Y[i]));
  }

  function take(next: Game) {
    game = next;
    for (const what of next.happened) {
      if (what === 'hit') { hit(next.rally); haptic.light(); rally = next.rally; }
      else if (what === 'wall') wall();
      else {
        flash = { side: next.scores[0] > scores[0] ? 1 : 0, n: (flash?.n ?? 0) + 1 };
        scores = next.scores;
        rally = 0;
        if (what === 'point') { sfx.correct(); haptic.correct(); }
      }
    }
    if (next.phase !== phase) {
      phase = next.phase;
      if (phase === 'over') finish();
    }
  }

  function finish() {
    const w = winner(game)!;
    won = w;
    longest = game.longest;
    newBest = recordRally(longest);
    bestRally = loadRally();
    if (mode === 'two' || w === 0) sfx.win(); else sfx.pass();
    haptic.end();
    const bot = `${mode} bot`;
    record({
      game: 'pong', packs: [],
      title: `${mode === 'two' ? `${names[w]} beat ${names[1 - w]}` : w ? `The ${bot} beat you` : `You beat the ${bot}`} ${game.scores[w]}–${game.scores[1 - w]}`,
      scores: [w, 1 - w].map((i) => ({ name: names[i], score: game.scores[i] })), details: [`Longest rally: ${longest}`],
    });
  }

  function clearFingers() {
    for (const id of fingers.keys()) {
      try { if (table?.hasPointerCapture?.(id)) table.releasePointerCapture(id); } catch {}
    }
    fingers.clear();
  }

  function fresh(play: boolean) {
    unlockAudio();
    clearFingers();
    hands = [null, null];
    game = newGame(mode);
    if (play) game = start(game);
    phase = game.phase;
    scores = [0, 0];
    rally = 0;
    won = null;
    newBest = false;
    draw();
  }
  function pickMode(m: Mode) { mode = m; saveMode(m); fresh(false); }
  const go = () => { unlockAudio(); if (phase === 'over') fresh(true); else take({ ...start(game), happened: [] }); };
  const hold = () => { clearFingers(); take({ ...pause(game), happened: [] }); };

  // --- fingers and keys ---
  let hands: [number | null, number | null] = [null, null];
  /** Which paddle each finger moves: the half it came down on. */
  const fingers = new Map<number, 0 | 1>();
  const keys = new Set<string>();
  function aim(e: PointerEvent) {
    const side = fingers.get(e.pointerId), box = table?.getBoundingClientRect();
    if (side !== undefined && box) hands[side] = ((e.clientX - box.left) / box.width) * W;
  }
  function down(e: PointerEvent) {
    if (phase !== 'playing' || !table || e.button !== 0) return;
    const box = table.getBoundingClientRect();
    const side = mode === 'two' && e.clientY < box.top + box.height / 2 ? 1 : 0;
    // One finger to a paddle; a second on the same half (a palm) is not listened to.
    if ([...fingers.values()].includes(side)) return;
    fingers.set(e.pointerId, side);
    try { table.setPointerCapture?.(e.pointerId); } catch {}
    aim(e);
  }
  const up = (e: PointerEvent) => void fingers.delete(e.pointerId);

  function onkeydown(e: KeyboardEvent) {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
    const target = e.target as Element | null;
    if (e.key.startsWith('Arrow') && target?.closest?.('[role="radio"]')) return;
    if (e.key === ' ' && !target?.closest?.('button')) {
      e.preventDefault();
      if (!e.repeat) { if (phase === 'playing') hold(); else go(); }
    } else keys.add(e.key.toLowerCase());
  }
  const onkeyup = (e: KeyboardEvent) => void keys.delete(e.key.toLowerCase());
  function byKeys(dt: number) {
    const way = (l: string, r: string) => (keys.has(r) ? 1 : 0) - (keys.has(l) ? 1 : 0);
    const two = mode === 'two';
    const near = way('arrowleft', 'arrowright') || (two ? 0 : way('a', 'd')), far = two ? way('a', 'd') : 0;
    if (near) hands[0] = game.pads[0] + near * KEY * dt;
    if (far) hands[1] = game.pads[1] + far * KEY * dt;
  }

  $effect(() => {
    if (phase !== 'playing') return;
    let raf = 0, before = 0, due = 0;
    const frame = (now: number) => {
      due += Math.min(0.1, before ? (now - before) / 1000 : DT);
      before = now;
      while (due >= DT && game.phase === 'playing') { due -= DT; byKeys(DT); take(step(game, DT, hands)); }
      draw();
      if (game.phase === 'playing') raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const awake = holdAwake();
    const hidden = () => { if (document.hidden) hold(); };
    window.addEventListener('blur', hold);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      cancelAnimationFrame(raf);
      awake();
      keys.clear();
      window.removeEventListener('blur', hold);
      document.removeEventListener('visibilitychange', hidden);
    };
  });
  $effect(() => {
    if (!table) return;
    untrack(draw);
    const ro = new ResizeObserver(() => untrack(draw));
    ro.observe(table);
    return () => ro.disconnect();
  });
</script>

<svelte:window {onkeydown} {onkeyup} onpointerup={up} onpointercancel={up} />

<ArcadeShell title={gameName('pong')} onpause={phase === 'playing' ? hold : undefined} onrules={hold} shared={mode === 'two'}>
  {#snippet rules()}<Rules />{/snippet}
  <div class="table" bind:this={table} role="application" aria-label="{gameName('pong')} table" onpointerdown={down} onpointermove={aim} onlostpointercapture={up}
    style:--w={W} style:--h={H} style:--ball="{(2 * R / W) * 100}%" style:--pad="{(PAD_W / W) * 100}%" style:--thick="{(PAD_H / H) * 100}%">
    <div class="net"></div>
    <!-- Each score faces the player it belongs to. -->
    <b class="score far" class:turned={mode === 'two'}>{scores[1]}</b>
    <b class="score near">{scores[0]}</b>
    {#if rally >= 5}{#key rally}<span class="rally">{rally}</span>{/key}{/if}
    {#if flash}{#key flash.n}<i class="flash s{flash.side}"></i>{/key}{/if}
    {#each [0, 1] as i (i)}<div class="pad p{i}" bind:this={padEls[i]}></div>{/each}
    <div class="ball" bind:this={ballEl}></div>
    {#if phase !== 'playing'}
      <div class="cover">
        <div class="card pop-in" role="status">
          {#if phase === 'ready'}
            <Segmented label="Mode" options={MODES} bind:value={() => mode, pickMode} />
            <p>{mode === 'two' ? atKeys ? 'Orange: ◄ ► keys · Blue: A and D' : 'Phone flat between you, an end each' : `You against the ${mode} bot. You have orange`}. First to {WIN}</p>
            <Button size="sm" guardMs={0} onclick={go}>Play</Button>
          {:else if phase === 'paused'}
            <h3>Paused</h3>
            <div class="buttons"><Button size="sm" onclick={go}>Resume</Button><Button size="sm" variant="secondary" onclick={() => fresh(false)}>Restart</Button></div>
          {:else}
            <h3>{names[won ?? 0]} {mode !== 'two' && won === 0 ? 'win' : 'wins'}!</h3>
            <p>{scores[0]}–{scores[1]}<br />Longest rally: {longest}{#if newBest}<br /><b class="gold">🏆 New best!</b>{:else}<br />Best: {bestRally}{/if}</p>
            <div class="buttons"><Button size="sm" guardMs={700} onclick={go}>Play again</Button><Button size="sm" variant="secondary" guardMs={700} onclick={() => fresh(false)}>Change mode</Button></div>
          {/if}
        </div>
      </div>
    {/if}
  </div>
</ArcadeShell>
{#if phase === 'over' && (mode === 'two' || won === 0)}<Confetti />{/if}

<style>
  .table {
    position: relative; width: min(100cqw, 100cqh * var(--w) / var(--h)); aspect-ratio: var(--w) / var(--h); overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none;
    border-radius: var(--r-md); background: radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--pong-table) 82%, white), var(--pong-table) 75%); box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--pong-line) 55%, transparent), var(--shadow); color: var(--pong-line);
  }
  .net { position: absolute; left: 0; right: 0; top: 50%; border-top: 3px dashed color-mix(in srgb, var(--pong-line) 45%, transparent); }
  .score { position: absolute; left: 50%; translate: -50% -50%; font-family: var(--font-display); font-size: min(26cqw, 17cqh); line-height: 1; opacity: 0.2; font-variant-numeric: tabular-nums; }
  .far { top: 34%; } .near { top: 66%; } .turned { rotate: 180deg; }
  .rally { position: absolute; right: 5%; top: 50%; translate: 0 -50%; padding: 2px 8px; border-radius: var(--r-pill); background: var(--pong-table); font-family: var(--font-display); font-weight: 800; animation: bump 0.25s ease-out; }
  .pad, .ball { position: absolute; top: 0; left: 0; will-change: transform; }
  .pad { width: var(--pad); height: var(--thick); border-radius: 99px; background: var(--side); box-shadow: 0 0 16px var(--side); }
  .p0 { --side: var(--pong-1); } .p1 { --side: var(--pong-2); }
  .ball { width: var(--ball); aspect-ratio: 1; border-radius: 50%; background: var(--pong-ball); box-shadow: 0 0 12px var(--pong-ball); }
  .flash { position: absolute; left: 0; right: 0; height: 40%; opacity: 0; animation: flash 0.6s ease-out; pointer-events: none; }
  .s0 { bottom: 0; background: linear-gradient(to top, var(--c-bad), transparent); } .s1 { top: 0; background: linear-gradient(to bottom, var(--c-bad), transparent); }
  .cover { position: absolute; inset: 0; display: grid; place-items: center; padding: 10px; background: var(--scrim-soft); }
  .card { max-width: 100%; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px 14px; text-align: center; color: var(--text); border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow); }
  .card h3 { font-size: 1.4rem; }
  .card p { font-weight: 600; color: var(--text-dim); }
  .gold { color: var(--c-gold); }
  .buttons { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
  @keyframes flash { from { opacity: 0.75; } }
  @keyframes bump { from { transform: scale(1.5); } }
  @media (prefers-reduced-motion: reduce) { .flash, .rally { animation: none; } }
</style>
