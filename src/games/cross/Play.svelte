<script lang="ts">
  // Jaywalkers: ducks climb roads, rivers and railways as high as they can; one or two players on
  // this phone, or with `duet` one of two, a phone each. Each phone then plays its own duck on its
  // own screen and tells the other where it is (words.ts). No text boxes anywhere, so an iPhone's
  // Shake to Undo never comes up mid-game; board, scores and arrows fit a 360×640 phone without scrolling.
  import { untrack } from 'svelte';
  import { gameAbout, gameName } from '../../app.config';
  import { back, go as open } from '../../lib/router.svelte';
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
  import { heard, hop, newGame, pause, resume, shoved, start, step } from './logic';
  import { climbed, COLS, VIEW, type Dir, type Game, type Happening, type Mode } from './state';
  import { read, type Msg } from './words';
  import type { Duet } from '../../lib/room/duet.svelte';
  import { loadBest, loadMode, recordBest, saveMode } from './store';

  let { duet }: { duet?: Duet } = $props();

  const DT = 1 / 60;
  /** With a phone each: how often one says where its duck is when nothing much happens, in ms. */
  const TELL = 90;
  // svelte-ignore state_referenced_locally
  /** The duck played here when each has a phone: the host's is yellow. Null: all of them. */
  const mine = duet ? (duet.role === 'host' ? 0 : 1) : null;
  const guest = mine === 1;
  const names = $derived(!duet ? ['Yellow', 'Blue'] : mine === 0 ? ['You', duet.friend] : [duet.friend, 'You']);
  /** The same for History, where "You" would not last. */
  const recorded = $derived(!duet ? names : mine === 0 ? [duet.me, duet.friend] : [duet.friend, duet.me]);
  const COLOR = ['var(--cross-duck-1)', 'var(--cross-duck-2)'];
  const MODE: Record<Mode, string> = { solo: 'Solo', together: 'Together', versus: 'Versus' };
  const ENDS = { hit: 'Squished!', splash: 'Splash!', behind: 'Left behind!' };
  const HINT: Record<Mode, string> = {
    solo: gameAbout('cross'),
    together: 'Both climbs add up. One goes down, the other plays on',
    versus: 'Higher wins. Shoving allowed',
  };

  function startMode(): Mode { const m = loadMode(); return duet && m === 'solo' ? 'together' : m; }
  let mode = $state<Mode>(startMode());
  // svelte-ignore state_referenced_locally
  let game = $state.raw<Game>(newGame(mode, undefined, mine));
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
  const score = $derived(climbed(game));
  const tops = $derived(game.ducks.map((d) => d.top));
  /** Versus: runs won since this page opened. */
  let wins = $state([0, 0]);
  /** Which run the two phones are in, 0 before the first. */
  let run = 0;
  /** Guest: seconds its clock still has to make up on the host's (traffic is worked out from it). */
  let behind = 0;
  const live = $derived(!duet || duet.live);

  function paint() {
    const ctx = canvas && fit(canvas, cell);
    if (ctx && colors) draw(ctx, game, cell, colors, font);
  }

  function sounds(happened: readonly Happening[]) {
    if (happened.includes('out')) { sfx.pass(); haptic.pass(); }
    else if (happened.includes('mile')) { sfx.correct(); haptic.correct(); }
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
    tell(true);
    if (game.winner !== null) wins[game.winner]++;
    newBest = recordBest(mode, score);
    best = loadBest(mode);
    if (newBest || (game.winner !== null && (mine === null || game.winner === mine))) sfx.win();
    if (!score) return;
    const n = `${score} row${score === 1 ? '' : 's'}`;
    const w = game.winner;
    record({
      game: 'cross', packs: [],
      title: mode === 'versus' ? (w === null ? `${recorded[0]} and ${recorded[1]} drew at ${tops[0]}` : `${recorded[w]} beat ${recorded[1 - w]} ${tops[w]}–${tops[1 - w]}`) : `${MODE[mode]}: ${n}${newBest ? ' (New best!)' : ''}`,
      scores: game.ducks.map((d, i) => ({ name: mode === 'solo' ? 'Solo' : recorded[i], score: d.top })).sort((a, b) => b.score - a.score),
    });
  }

  // --- a phone each ---

  const say = (m: Msg) => duet?.send(m);
  let told = '', toldAt = 0;
  /** Tells the other phone where this one's duck is: at once when it hopped or is out, else every now and then. */
  function tell(now = false) {
    if (mine === null || !run) return;
    const { x, row, top, out, facing } = game.ducks[mine];
    const what = `${row}:${facing}:${out}:${game.rows[row]?.kind === 'water' ? '' : x}`;
    const t = performance.now();
    if (!now && what === told && t - toldAt < TELL) return;
    told = what;
    toldAt = t;
    say({ t: 'duck', run, clock: game.clock, duck: { x, row, top, out, facing } });
  }

  /** Host: both phones back to the board before a run. */
  function lobby() {
    run++;
    fresh(false);
    say({ t: 'mode', mode });
  }

  /** Host: starts a run on both phones. */
  function kickOff() {
    const seed = Math.floor(Math.random() * 4294967296);
    run++;
    say({ t: 'go', run, seed, mode });
    begin(seed);
  }
  function begin(seed: number) {
    newBest = false;
    swipe = null;
    behind = 0;
    best = loadBest(mode);
    game = start(newGame(mode, seed, mine));
  }

  function hear(m: Msg) {
    if (m.t === 'hi') {
      // The other phone is new here, or lost its page: a run it does not know is over.
      if (guest) return;
      if (m.run === run && game.phase !== 'ready') tell(true);
      else lobby();
    } else if (m.t === 'mode' && guest) {
      mode = m.mode;
      best = loadBest(mode);
      run = 0;
      game = newGame(mode, undefined, mine);
    } else if (m.t === 'go' && guest) {
      mode = m.mode;
      run = m.run;
      begin(m.seed);
    } else if (m.t === 'again' && !guest) {
      if (game.phase === 'over') kickOff();
    } else if (m.t === 'pause') game = pause(game);
    else if (m.t === 'resume') { if (duet?.live) game = resume(game); }
    else if (m.t === 'duck' && m.run === run && mine !== null) {
      if (guest) behind = m.clock + 0.03 - game.clock;
      take(heard({ ...game, happened: [] }, 1 - mine, m.duck));
    } else if (m.t === 'shove' && m.run === run && mine !== null) take(shoved({ ...game, happened: [] }, mine, m.dir));
  }

  $effect(() => {
    if (!duet) return;
    duet.hear = (note) => { const m = read(note); if (m) untrack(() => hear(m)); };
    return () => { duet.hear = null; };
  });
  // In touch: the guest says which run it is in. Lost touch: the run waits.
  $effect(() => {
    if (!duet) return;
    if (live) { if (guest) untrack(() => { say({ t: 'hi', run }); tell(true); }); }
    else untrack(() => { swipe = null; game = pause(game); });
  });

  function press(i: number, dir: Dir) {
    unlockAudio();
    if (game.phase !== 'playing' && (duet || game.phase !== 'ready')) return;
    const next = hop({ ...game, happened: [] }, i, dir);
    take(next);
    if (mine !== null) {
      if (next.happened.includes('shove')) say({ t: 'shove', run, dir });
      if (next.phase === 'playing') tell();
    }
    if (game.phase !== 'playing') paint();
  }

  function fresh(play: boolean) {
    unlockAudio();
    if (duet && play) {
      if (guest) say({ t: 'again' });
      else kickOff();
      return;
    }
    newBest = false;
    swipe = null;
    game = play ? start(newGame(mode)) : newGame(mode, undefined, mine);
  }

  function pickMode(m: Mode) {
    mode = m;
    saveMode(m);
    best = loadBest(m);
    wins = [0, 0];
    if (duet) lobby();
    else fresh(false);
  }

  const hold = () => { swipe = null; if (game.phase === 'playing') { game = pause(game); say({ t: 'pause' }); } };
  function go() {
    unlockAudio();
    if (game.phase === 'paused') { if (live) { game = resume(game); say({ t: 'resume' }); } }
    else if (!duet) game = start(game);
    else if (!guest && live) kickOff();
  }

  // With one duck to a phone, the whole board is a control: a tap hops ahead, a swipe hops its way.
  let swipe: { id: number; x: number; y: number; done: boolean } | null = null;
  const me = mine ?? 0;
  const single = $derived(mode === 'solo' || mine !== null);
  function boardDown(e: PointerEvent) {
    if (!single || game.phase !== 'playing' || swipe) return;
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, done: false };
  }
  function boardMove(e: PointerEvent) {
    if (swipe?.id !== e.pointerId) return;
    const dir = swipeDir(e.clientX - swipe.x, e.clientY - swipe.y);
    if (!dir) return;
    swipe = { id: swipe.id, x: e.clientX, y: e.clientY, done: true };
    press(me, dir);
  }
  function boardUp(e: PointerEvent) {
    if (swipe?.id !== e.pointerId) return;
    if (!swipe.done && e.type === 'pointerup') press(me, 'up');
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
    if (arrow || letter) press(single ? me : arrow ? 1 : 0, arrow ?? letter);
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
    const measure = () => (cell = Math.max(18, Math.floor(Math.min(el.clientWidth / COLS, el.clientHeight / VIEW))));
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
      // The guest's clock catches up with the host's a little at a time, so no car ever jumps.
      const nudge = Math.max(-0.12, Math.min(0.12, behind * 2));
      while (due >= DT && game.phase === 'playing') { due -= DT; behind -= DT * nudge; take(step(game, DT * (1 + nudge))); }
      if (game.phase === 'playing') tell();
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
    <button class="round" onclick={() => (duet ? back('/cross') : back())} aria-label="{duet ? 'Leave the room' : 'Back'}">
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
    {#if mode === 'solo'}
      <div class="stat"><span>Rows</span><b>{score}</b></div>
      <div class="stat"><span>Best</span><b>{Math.max(best, score)}</b></div>
    {:else}
      {#each tops as n, i (i)}<div class="stat" class:out={game.ducks[i].out && phase !== 'ready'} style:--duck={COLOR[i]}><span><i class="chip"></i>{names[i]}</span><b>{n}</b></div>{/each}
    {/if}
  </div>

  <div class="stage" bind:this={stage}>
    <div class="board" role="application" aria-label="{gameName('cross')} board" style:width="{cell * COLS}px" style:height="{cell * VIEW}px"
      onpointerdown={boardDown} onpointermove={boardMove} onpointerup={boardUp} onpointercancel={boardUp}>
      <canvas bind:this={canvas} aria-hidden="true"></canvas>
      {#if !live}
        <div class="cover dim"><div class="card pop-in" role="status"><h3>Lost {duet?.friend || 'the other phone'}</h3><p>Trying to get back in touch…</p><Button size="sm" variant="secondary" onclick={() => back('/cross')}>Leave</Button></div></div>
      {:else if phase === 'ready'}
        <div class="cover">
          <div class="card pop-in">
            {#if guest}<h3>{MODE[mode]}</h3>
            {:else}<Segmented label="Mode" options={((duet ? ['together', 'versus'] : ['solo', 'together', 'versus']) as Mode[]).map((value) => ({ value, label: MODE[value] }))} bind:value={() => mode, pickMode} />{/if}
            <p>{HINT[mode]}</p>
            {#if guest}<p role="status">Waiting for {duet?.friend} to start</p>
            {:else if duet || mode === 'solo'}<Button size="sm" guardMs={0} onclick={go}>Play</Button>
            {:else}
              <div class="buttons">
                <Button size="sm" guardMs={0} onclick={() => { unlockAudio(); open('/cross/open'); }} tip="Shows a code for your friend's phone to scan">A phone each</Button>
                <Button size="sm" variant="secondary" guardMs={0} onclick={go} tip="Both play on this phone">Share this one</Button>
                <Button size="sm" variant="ghost" guardMs={0} onclick={() => { unlockAudio(); open('/cross/join'); }} tip="Type in the code on your friend's phone">Join</Button>
              </div>
            {/if}
          </div>
        </div>
      {:else if phase === 'paused'}
        <div class="cover dim">
          <div class="card pop-in">
            <h3>Paused</h3>
            <div class="buttons">
              <Button size="sm" onclick={go}>Resume</Button>
              {#if !duet}<Button size="sm" variant="secondary" onclick={() => fresh(false)}>Restart</Button>{/if}
            </div>
          </div>
        </div>
      {:else if phase === 'over'}
        <div class="cover dim">
          <div class="card pop-in" role="status">
            <h3>{mode !== 'versus' ? (mode === 'together' ? 'Both down!' : ENDS[game.ducks[0].out ?? 'hit']) : game.winner === null ? 'A draw!' : names[game.winner] === 'You' ? 'You win!' : `${names[game.winner]} wins!`}</h3>
            <p>{mode === 'versus' ? `${tops[0]}–${tops[1]}` : `${score} row${score === 1 ? '' : 's'}`}{#if newBest}<br /><b class="gold">🏆 New best!</b>{:else if mode !== 'versus' && best}<br />Best: {best}{/if}</p>
            {#if mode === 'versus' && wins[0] + wins[1] > 1}<p>Runs won: {names[0]} {wins[0]}, {names[1]} {wins[1]}</p>{/if}
            <div class="buttons">
              <Button size="sm" guardMs={500} onclick={() => fresh(true)}>Play again</Button>
              {#if !guest}<Button size="sm" variant="secondary" guardMs={500} onclick={() => (duet ? lobby() : fresh(false))}>Change mode</Button>{/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="pads">
    {#each game.ducks as d, i (i)}
      {#if mine === null || mine === i}<div class="pad" class:out={d.out && phase === 'playing'}><ArcadePad label={single ? 'Hop' : names[i]} color={COLOR[i]} onpress={(dir) => press(i, dir)} /></div>{/if}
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
  .stat span { overflow: hidden; text-overflow: ellipsis; }
  .stat.out, .pad.out { opacity: 0.45; }
  .chip { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: var(--duck); }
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
  .pad { flex: 1; min-width: 0; max-width: 270px; display: flex; }
  @media (orientation: landscape) and (max-height: 520px) {
    .shell { max-width: 920px; display: grid; grid-template: auto auto 1fr / minmax(0, 1fr) minmax(290px, 340px); column-gap: 16px; }
    .stage { grid-area: 1 / 1 / 4 / 2; height: 100%; }
    header { grid-area: 1 / 2; }
    .hud { grid-area: 2 / 2; }
    .pads { grid-area: 3 / 2; align-self: center; }
  }
</style>
