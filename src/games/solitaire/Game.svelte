<script lang="ts">
  // Solitaire (#/solitaire). Every card is one element placed by where the game says it is, so any
  // change (a move, an undo, finishing by itself) slides the cards there. Kept through a reload.
  import { onDestroy } from 'svelte';
  import { gameName } from '../../app.config';
  import ArcadeShell from '../../components/ArcadeShell.svelte';
  import Button from '../../components/Button.svelte';
  import Popup from '../../components/Popup.svelte';
  import Segmented from '../../components/Segmented.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, cardOf, SUITS, SYMBOLS, type Card } from '../../lib/cards/deck';
  import { cardSfx } from '../../lib/cards/sounds';
  import { stepAside } from '../../lib/fizz/fizz.svelte';
  import { haptic } from '../../lib/haptics';
  import { record } from '../../lib/history';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import Confetti from '../quick/Confetti.svelte';
  import Rules from './Rules.svelte';
  import { best, canFinish, finishStep, hint, lifted, move, newGame, suitIndex, turnStock, won, type Draw, type Game, type Place } from './logic';
  import { countPlayed, countWon, loadDraw, loadGame, loadStats, saveDraw, saveGame } from './store';

  /** Column to column, in card widths; a card is 1 by 1.4. */
  const PITCH = 1.07, TALL = 1.4, TOP = TALL + 0.22, DOWN = 0.17, UP = 0.56;
  const WIDE = 6 * PITCH + 1;

  const kept = loadGame();
  let draw = $state<Draw>(kept?.game.draw ?? loadDraw());
  // svelte-ignore state_referenced_locally
  let game = $state.raw<Game>(kept?.game ?? newGame(draw));
  let past = $state.raw<Game[]>(kept?.past ?? []);
  let seconds = $state(kept?.seconds ?? 0);
  let stats = $state.raw(loadStats());
  let quickest = $state(false);
  let asking = $state(false);
  let finishing = $state(false);
  let hinted = $state<Card | 'stock' | null>(null);
  let said = $state('');
  /** Cards on the move, above the rest until they arrive. */
  let moving = $state.raw(new Set<Card>());
  let drag = $state.raw<{ id: number; card: Card; cards: Card[]; x: number; y: number; dx: number; dy: number; on: boolean } | null>(null);

  let width = $state(340), height = $state(480);
  const unit = $derived(Math.max(26, Math.min((width - 16) / WIDE, (height - 16) / 6.4, 92)));
  const boardH = $derived(Math.min(height - 16, unit * 10.5));
  const over = $derived(won(game));
  const stuck = $derived(!over && hint(game) === null);
  const finish = $derived(canFinish(game));

  interface Spot { card: Card; x: number; y: number; z: number; up: boolean; live: boolean }
  /** Where all 52 are, in card widths. */
  const spots = $derived.by(() => {
    const out: Spot[] = [];
    game.home.forEach((n, s) => { for (let r = 1; r <= n; r++) out.push({ card: cardOf(r, SUITS[s]), x: s * PITCH, y: 0, z: r, up: true, live: r === n }); });
    game.stock.forEach((card, i) => out.push({ card, x: 6 * PITCH, y: 0, z: i, up: false, live: false }));
    const shown = Math.min(3, game.waste.length), fan = game.draw === 3 ? 0.36 : 0;
    game.waste.forEach((card, i) => {
      const back = game.waste.length - 1 - i;
      out.push({ card, x: 5 * PITCH - 0.06 - Math.min(back, shown - 1) * fan, y: 0, z: i, up: true, live: back === 0 });
    });
    const room = boardH / unit - TOP - TALL;
    game.columns.forEach((c, k) => {
      const long = c.down.length * DOWN + Math.max(0, c.up.length - 1) * UP, squeeze = Math.min(1, room / Math.max(long, 0.01));
      let y = TOP;
      [...c.down, ...c.up].forEach((card, i) => {
        const up = i >= c.down.length;
        out.push({ card, x: k * PITCH, y, z: i, up, live: up });
        y += (up ? UP : DOWN) * squeeze;
      });
    });
    return out.sort((a, b) => a.card - b.card);
  });

  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  let settle: ReturnType<typeof setTimeout> | undefined;
  function raise(cards: Card[]) {
    moving = new Set(cards);
    clearTimeout(settle);
    settle = setTimeout(() => (moving = new Set()), 280);
  }
  function show(next: Game) {
    const at = new Map(spots.map((s) => [s.card, `${s.x} ${s.y}`]));
    game = next;
    raise(spots.filter((s) => at.get(s.card) !== `${s.x} ${s.y}`).map((s) => s.card));
    hinted = null;
    said = '';
  }
  const keep = () => saveGame(over || (!game.moves && !past.length) ? null : { game, past, seconds });

  function make(next: Game | null, sound: () => void): boolean {
    if (!next) return false;
    if (!past.length && !game.moves) countPlayed();
    past = [...past, game];
    const turned = next.columns.some((c, i) => c.down.length < game.columns[i].down.length);
    show(next);
    sound();
    if (turned) setTimeout(() => cardSfx.slide(1.4), 170);
    haptic.light();
    if (won(next)) finished();
    keep();
    return true;
  }
  const chime = (g: Game, card: Card) => () => { cardSfx.slap(0.5); sfx.count(); if (g.home[suitIndex(card)] === 12) cardSfx.flourish(); };
  const place = (card: Card, to: Place) => make(move(game, card, to), to === 'home' ? chime(game, card) : () => cardSfx.slap(0.7));

  function stock() {
    if (finishing || over) return;
    unlockAudio();
    const again = !game.stock.length;
    if (!make(turnStock(game), () => (again ? cardSfx.sweep() : cardSfx.draw()))) cardSfx.knock(0.6);
  }
  function tapCard(card: Card) {
    const to = best(game, card);
    if (to !== null) place(card, to);
    else { cardSfx.knock(0.6); said = 'That card has nowhere to go yet'; }
  }

  function undo() {
    const last = past.at(-1);
    if (!last || finishing || over) return;
    unlockAudio();
    past = past.slice(0, -1);
    show({ ...last, moves: game.moves + 1 });
    cardSfx.draw(0.7);
    keep();
  }
  function help() {
    if (over || finishing) return;
    unlockAudio();
    const h = hint(game);
    if (h === null) { said = 'No moves left. Undo a few, or deal again'; return; }
    hinted = h === 'stock' ? 'stock' : h.card;
    said = h === 'stock' ? 'Try the stock' : h.to === 'home' ? `The ${cardName(h.card)} can go home` : `Move the ${cardName(h.card)}`;
    cardSfx.slide();
  }
  let auto: ReturnType<typeof setTimeout> | undefined;
  function finishAll() {
    unlockAudio();
    finishing = true;
    const next = () => {
      const g = finishStep(game);
      if (!g || !finishing) { finishing = false; return; }
      const home = g.home.some((n, i) => n !== game.home[i]);
      make(g, home ? () => sfx.tick() : () => {});
      if (won(g)) finishing = false;
      else auto = setTimeout(next, home ? 85 : 25);
    };
    next();
  }

  function deal() {
    clearTimeout(auto);
    asking = finishing = quickest = false;
    past = [];
    seconds = 0;
    saveDraw(draw);
    saveGame(null);
    unlockAudio();
    show(newGame(draw));
    cardSfx.shuffle();
  }
  function finished() {
    quickest = countWon(game.draw, seconds);
    stats = loadStats();
    sfx.win();
    haptic.end();
    record({
      game: 'solitaire', packs: [], title: `Won in ${clock(seconds)}, ${game.moves} moves${quickest && stats.won > 1 ? ' (New best!)' : ''}`,
      scores: [{ name: 'Moves', score: game.moves }], details: [game.draw === 1 ? 'Turning one card' : 'Turning three cards'],
    });
  }

  // --- dragging: a press that moves drags, one that does not is a tap ---
  function down(e: PointerEvent, s: Spot) {
    if (!s.live || drag || finishing || over || e.button !== 0) return;
    unlockAudio();
    drag = { id: e.pointerId, card: s.card, cards: lifted(game, s.card), x: e.clientX, y: e.clientY, dx: 0, dy: 0, on: false };
  }
  function dragMove(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on && Math.hypot(dx, dy) < 7) return;
    if (!drag.on) { cardSfx.slide(); hinted = null; }
    drag = { ...drag, dx, dy, on: true };
  }
  function dragEnd(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const d = drag;
    drag = null;
    if (e.type === 'pointercancel') return;
    if (!d.on) return tapCard(d.card);
    const at = spots.find((s) => s.card === d.card)!, x = at.x + d.dx / unit, y = at.y + d.dy / unit;
    const to = target(d.card, d.cards.length, x, y);
    if (to === null || !place(d.card, to)) { raise(d.cards); cardSfx.slide(); }
  }
  /** The place allowed that the card, let go at x and y, covers best. */
  function target(card: Card, n: number, x: number, y: number): Place | null {
    if (n === 1 && y < TOP - 0.7 && x < 4 * PITCH && move(game, card, 'home')) return 'home';
    let found: Place | null = null, near = 0.75;
    game.columns.forEach((_, i) => {
      const off = Math.abs(x - i * PITCH);
      if (y > TOP - TALL * 0.6 && off < near && move(game, card, i)) { near = off; found = i; }
    });
    return found;
  }

  // The clock runs from the first move, while the page is in view and nothing covers the table.
  const begun = $derived(past.length > 0 || game.moves > 0);
  $effect(() => {
    if (over || asking || !begun) return;
    const timer = setInterval(() => { if (!document.hidden && !document.querySelector('[role="dialog"]')) seconds++; }, 1000);
    return () => clearInterval(timer);
  });
  function onkeydown(e: KeyboardEvent) {
    if (e.repeat || e.altKey || document.querySelector('[role="dialog"]')) return;
    const k = e.key.toLowerCase(), command = e.metaKey || e.ctrlKey;
    if (k === (command ? 'z' : 'u')) { e.preventDefault(); undo(); }
    else if (command) return;
    else if (k === 'h') help();
    else if (k === ' ' && !(e.target as Element | null)?.closest?.('button')) { e.preventDefault(); stock(); }
  }
  $effect(() => (!over ? stepAside() : undefined));
  $effect(() => (!over ? holdAwake() : undefined));
  onDestroy(() => { clearTimeout(auto); clearTimeout(settle); keep(); });
</script>

<svelte:window {onkeydown} onpointermove={dragMove} onpointerup={dragEnd} onpointercancel={dragEnd} onpagehide={keep} />

<ArcadeShell title={gameName('solitaire')}>
  {#snippet rules()}<Rules />{/snippet}
  {#snippet hud()}
    <div class="stat"><span>Time</span><b>{clock(seconds)}</b></div>
    <div class="stat"><span>Moves</span><b>{game.moves}</b></div>
    <div class="stat"><span>Won</span><b>{stats.won}</b></div>
  {/snippet}

  <div class="room" bind:clientWidth={width} bind:clientHeight={height}>
    <div class="cloth" style:--card-w-own="{unit}px" style:width="{unit * WIDE}px" style:height="{boardH}px">
      {#each SUITS as s, i (s)}<div class="slot" style:left="{i * PITCH * unit}px" aria-hidden="true">{SYMBOLS[s]}</div>{/each}
      {#each { length: 7 } as _, i (i)}<div class="slot faint" style:left="{i * PITCH * unit}px" style:top="{TOP * unit}px" aria-hidden="true"></div>{/each}
      <button class="slot stock" class:hinted={hinted === 'stock'} style:left="{6 * PITCH * unit}px" onclick={stock}
        aria-label={game.stock.length ? `Stock, ${game.stock.length} left` : game.waste.length ? 'Turn the stock back over' : 'Stock, empty'}>{!game.stock.length && game.waste.length ? '↻' : ''}</button>
      {#each spots as s (s.card)}
        {@const held = !!drag?.on && drag.cards.includes(s.card)}
        <button class="card" class:up={s.up} class:held class:hinted={hinted === s.card} disabled={!s.live} tabindex={s.live ? 0 : -1} aria-label={s.up ? cardName(s.card) : undefined} aria-hidden={!s.live}
          style:translate="{s.x * unit + (held ? drag!.dx : 0)}px {s.y * unit + (held ? drag!.dy : 0)}px" style:z-index={s.z + (held ? 200 : moving.has(s.card) ? 100 : 1)}
          onpointerdown={(e) => down(e, s)} onclick={(e) => { if (e.detail === 0 && !finishing && !over) tapCard(s.card); }}>
          <span class="turner">
            <span class="front"><PlayingCard card={s.card} size="own" named={false} /></span>
            <span class="rear"><PlayingCard size="own" /></span>
          </span>
        </button>
      {/each}
      {#if over && !asking}
        <div class="cover">
          <div class="done pop-in" role="status">
            <h3>You did it!</h3>
            <p>{clock(seconds)} · {game.moves} moves{#if quickest}<br /><b class="gold">🏆 Quickest yet!</b>{:else}<br />Best: {clock(stats.best[game.draw])}{/if}<br />Won {stats.won} of {stats.played}</p>
            <Button size="sm" tip="Starts a fresh deal" onclick={() => (asking = true)}>New deal</Button>
          </div>
        </div>
      {/if}
    </div>
  </div>

  {#snippet below()}
    <p class="said" role="status">{said || (stuck ? 'No moves left. Undo a few, or deal again' : '')}</p>
    <div class="tools">
      <Button size="sm" variant="secondary" guardMs={0} disabled={!past.length || over || finishing} tip="Takes back the last move (U)" onclick={undo}>Undo</Button>
      {#if finish && !finishing}<Button size="sm" tip="Sends the rest of the cards home for you" onclick={finishAll}>Finish</Button>
      {:else}<Button size="sm" variant="secondary" guardMs={0} disabled={over || finishing} tip="Shows a move you can make (H)" onclick={help}>Hint</Button>{/if}
      <Button size="sm" variant="secondary" disabled={finishing} tip="Starts a fresh deal" onclick={() => (asking = true)}>New deal</Button>
    </div>
  {/snippet}
</ArcadeShell>

{#if asking}
  <Popup title="New deal" onclose={() => { asking = false; draw = game.draw; }}>
    <div class="ask">
      <Segmented label="Cards turned from the stock" options={[{ value: 1 as Draw, label: 'Turn one' }, { value: 3 as Draw, label: 'Turn three' }]} bind:value={draw} />
      <p>{draw === 1 ? 'The easier one.' : 'Harder: you only get at every third card.'}{#if !over && past.length}{' '}This ends the game on the table.{/if}</p>
      <Button size="lg" onclick={deal}>Deal</Button>
    </div>
  </Popup>
{/if}
{#if over}<Confetti />{/if}

<style>
  .stat { flex: 1; min-width: 0; display: flex; align-items: baseline; justify-content: space-between; gap: 6px; padding: 5px 10px; border: 1.5px solid var(--line); border-radius: var(--r-md); background: var(--surface); }
  .stat span { font-size: 0.85rem; font-weight: 700; color: var(--text-dim); }
  .stat b { font-family: var(--font-display); font-size: 1.15rem; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .room { width: 100%; height: 100%; display: grid; place-items: start center; padding-top: 8px; }
  .cloth { position: relative; isolation: isolate; touch-action: none; user-select: none; -webkit-user-select: none; }
  /* The cloth reaches a little past the cards. */
  .cloth::before { content: ''; position: absolute; inset: -8px; border-radius: var(--r-md); background: radial-gradient(ellipse at 50% 30%, color-mix(in srgb, var(--felt-solitaire) 84%, white), var(--felt-solitaire) 55%, color-mix(in srgb, var(--felt-solitaire) 66%, black)); }
  .slot { position: absolute; top: 0; width: var(--card-w-own); aspect-ratio: 5 / 7; display: grid; place-items: center; padding: 0; border: 2px solid rgb(255 255 255 / 0.28); border-radius: calc(var(--card-w-own) * 0.12); background: rgb(0 0 0 / 0.16); color: rgb(255 255 255 / 0.4); font-size: calc(var(--card-w-own) * 0.55); }
  .faint { border-color: rgb(255 255 255 / 0.13); }
  /* Above its cards, so a tap on them turns the next. */
  .stock { z-index: 90; border-color: transparent; background: transparent; color: rgb(255 255 255 / 0.75); }
  .card { position: absolute; top: 0; left: 0; padding: 0; border: 0; background: none; color: inherit; opacity: 1; transition: translate 0.24s cubic-bezier(0.3, 0.75, 0.3, 1); perspective: 600px; touch-action: none; -webkit-tap-highlight-color: transparent; }
  .card:not(:disabled) { cursor: grab; }
  .card.held { transition: none; cursor: grabbing; }
  .card.held .turner { transform: scale(1.06); }
  .turner { display: block; position: relative; transform-style: preserve-3d; transform: rotateY(180deg); transition: transform 0.24s; }
  .up .turner { transform: none; }
  .front, .rear { display: block; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
  .rear { position: absolute; inset: 0; transform: rotateY(180deg); }
  .hinted { border-radius: calc(var(--card-w-own) * 0.12); animation: hint 0.8s ease-in-out infinite alternate; }
  .cover { position: absolute; inset: 0; z-index: 300; display: grid; place-items: center; }
  .done { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 18px 20px; text-align: center; border: 1.5px solid var(--line-strong); border-radius: var(--r-lg); background: var(--bg-raised); box-shadow: var(--shadow); }
  .done h3 { font-size: 1.5rem; }
  .done p { font-weight: 600; color: var(--text-dim); }
  .gold { color: var(--c-gold); }
  .said { min-height: 1.5em; margin-bottom: 4px; text-align: center; font-size: 0.9rem; font-weight: 700; color: var(--text-dim); }
  .tools { display: flex; justify-content: center; gap: 8px; }
  .ask { display: flex; flex-direction: column; gap: var(--s-3); }
  .ask p { font-weight: 600; color: var(--text-dim); text-align: center; }
  @keyframes hint { from { box-shadow: 0 0 0 2px var(--felt-turn); } to { box-shadow: 0 0 0 5px var(--felt-turn), 0 0 18px var(--felt-turn); } }
  @media (prefers-reduced-motion: reduce) { .card, .turner { transition: none; } .hinted { animation: none; box-shadow: 0 0 0 4px var(--felt-turn); } }
</style>
