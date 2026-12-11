<script lang="ts">
  import { untrack } from 'svelte';
  import { gameName } from '../../app.config';
  import Button from '../../components/Button.svelte';
  import HowTo from '../../components/HowTo.svelte';
  import Screen from '../../components/Screen.svelte';
  import { albums } from '../../lib/pictures/albums.svelte';
  import { BUILTIN_DECKS, builtinDeck, builtinItems } from '../../lib/pictures/builtin';
  import { REVEAL_STAGES, type PictureItem, type RevealStyle } from '../../lib/pictures/types';
  import { back, go } from '../../lib/router.svelte';
  import { sfx, unlockAudio } from '../../lib/sound';
  import { holdAwake } from '../../lib/wakelock';
  import * as L from './logic';
  import RevealCanvas from './RevealCanvas.svelte';
  import Rules from './Rules.svelte';

  let source = $state<'builtin' | 'photos'>('builtin');
  let decks = $state<string[]>(BUILTIN_DECKS.map((d) => d.id));
  let albumId = $state('');
  let style = $state<RevealStyle>('tiles');
  let rounds = $state<number>(6);
  let game = $state<L.Game | null>(null);
  let runNum = $state(0);

  $effect(() => {
    untrack(() => {
      void albums.load().then((list) => {
        if (!albumId && list.length) albumId = list[0].id;
      });
    });
  });

  const awake = $derived(!!game && game.phase !== 'over');
  $effect(() => {
    if (awake) return holdAwake();
  });

  const selectedAlbum = $derived(albums.list.find((a) => a.id === albumId) ?? albums.list[0] ?? null);
  const availableItems = $derived<PictureItem[]>(
    source === 'builtin'
      ? builtinItems(decks)
      : selectedAlbum ? albums.toItems(selectedAlbum.id) : [],
  );
  const effectiveRounds = $derived(Math.min(rounds, availableItems.length));
  const canPlay = $derived(availableItems.length >= 1);

  const currentItem = $derived(game ? L.pictureAt(game) : undefined);
  const displayStage = $derived(
    !game ? 0 : game.phase === 'roundEnd' || game.phase === 'over' ? REVEAL_STAGES - 1 : game.stage,
  );
  const isLastRound = $derived(!!game && game.round >= game.items.length);

  function toggleDeck(id: string) {
    if (decks.includes(id)) {
      if (decks.length > 1) decks = decks.filter((d) => d !== id);
    } else {
      decks = [...decks, id];
    }
  }

  function startShout() {
    if (!canPlay) return;
    unlockAudio();
    runNum++;
    const count = Math.max(1, effectiveRounds);
    const settings: L.Settings = {
      rounds: count,
      style,
      stepSec: 10,
      source,
      decks: [...decks],
      ...(selectedAlbum ? { albumId: selectedAlbum.id } : {}),
    };
    const base = {
      ...L.newGame(`solo-${Date.now()}-${runNum}`, '', settings),
      settings,
    };
    game = L.startSolo(base, availableItems, Date.now());
  }

  function sharpen() {
    if (!game || game.phase !== 'reveal') return;
    unlockAudio();
    sfx.tap();
    game = L.sharpen(game, Date.now());
  }

  function showAnswer() {
    if (!game || game.phase !== 'reveal') return;
    unlockAudio();
    sfx.reveal();
    game = L.revealAnswer(game, Date.now());
  }

  function nextPicture() {
    if (!game) return;
    unlockAudio();
    sfx.tap();
    game = L.step(game, Date.now());
    if (game.phase === 'over') sfx.win();
  }
</script>

<Screen title={gameName('reveal')} onback={() => game ? (game = null) : back('/reveal')}>
  {#snippet trailing()}<HowTo><Rules /></HowTo>{/snippet}

  {#if !game}
    <div class="setup">
      <section class="group">
        <h2>Pictures</h2>
        <div class="seg">
          <button type="button" class:on={source === 'builtin'} onclick={() => (source = 'builtin')}>Built-in scenes</button>
          <button type="button" class:on={source === 'photos'} onclick={() => (source = 'photos')}>My Photos</button>
        </div>

        {#if source === 'builtin'}
          <div class="chips">
            {#each BUILTIN_DECKS as d (d.id)}
              <button
                type="button"
                class="chip"
                aria-pressed={decks.includes(d.id)}
                onclick={() => toggleDeck(d.id)}
              >
                {d.name} <small>({builtinDeck(d.id).length})</small>
              </button>
            {/each}
          </div>
        {:else}
          <p class="privacy">🔒 Photos stay on this phone only — never uploaded or sent to other phones</p>
          {#if albums.list.length}
            <div class="chips">
              {#each albums.list as alb (alb.id)}
                <button
                  type="button"
                  class="chip"
                  aria-pressed={(selectedAlbum?.id ?? '') === alb.id}
                  onclick={() => (albumId = alb.id)}
                >
                  {alb.name} <small>({alb.items.length})</small>
                </button>
              {/each}
            </div>
            {#if selectedAlbum && selectedAlbum.items.length < 1}
              <p class="warn">This album has no photos yet. Add at least 1 photo to play.</p>
            {/if}
          {:else}
            <p class="warn">No photo albums yet. Create one first to play with your own photos.</p>
          {/if}
          <Button size="sm" variant="secondary" onclick={() => go('/reveal/albums')}>Manage photo albums</Button>
        {/if}
      </section>

      <section class="group">
        <h2>Reveal style</h2>
        <div class="seg">
          <button type="button" class:on={style === 'tiles'} onclick={() => (style = 'tiles')}>Tiles</button>
          <button type="button" class:on={style === 'blur'} onclick={() => (style = 'blur')}>Blur</button>
          <button type="button" class:on={style === 'zoom'} onclick={() => (style = 'zoom')}>Zoom</button>
        </div>
      </section>

      <section class="group">
        <h2>Pictures per game</h2>
        <div class="seg">
          {#each L.ROUND_CHOICES as count}
            <button type="button" class:on={rounds === count} onclick={() => (rounds = count)}>{count}</button>
          {/each}
        </div>
        {#if canPlay && effectiveRounds < rounds}
          <p class="muted">Playing all {effectiveRounds} {effectiveRounds === 1 ? 'photo' : 'photos'} in this album.</p>
        {/if}
      </section>

      <Button size="lg" disabled={!canPlay} onclick={startShout}>
        {canPlay ? `Start (${effectiveRounds} ${effectiveRounds === 1 ? 'picture' : 'pictures'})` : 'Add photos to play'}
      </Button>
    </div>
  {:else if game.phase === 'over'}
    <div class="over">
      <h2>All {game.items.length} pictures done!</h2>
      <p class="muted">Great shouting. Shuffle another set or change settings below.</p>
      <div class="over-acts">
        <Button size="lg" onclick={startShout}>Play again</Button>
        <Button size="lg" variant="secondary" onclick={() => (game = null)}>Change setup</Button>
      </div>
    </div>
  {:else}
    <div class="play">
      <div class="top">
        <span class="round">Picture {game.round} of {game.items.length}</span>
        <span class="stage" aria-live="polite">
          {#if game.phase === 'roundEnd'}Answer{:else}Stage {game.stage + 1} / {REVEAL_STAGES}{/if}
        </span>
      </div>

      <div class="dots" aria-hidden="true">
        {#each Array(REVEAL_STAGES) as _, i}
          <span class="dot" class:done={i <= displayStage}></span>
        {/each}
      </div>

      <RevealCanvas
        picture={currentItem?.ref}
        style={game.settings.style}
        stage={displayStage}
        seed={game.roundSeed}
        label="Picture {game.round} of {game.items.length}"
      />

      {#if game.phase === 'reveal' && game.stage >= 1 && currentItem?.hint}
        <p class="hint-chip">Hint: <strong>{currentItem.hint}</strong></p>
      {/if}

      {#if game.phase === 'roundEnd'}
        <div class="answer-box pop-in">
          <span class="muted">Answer</span>
          <h2>{currentItem?.answer}</h2>
        </div>
      {/if}
    </div>
  {/if}

  {#snippet actions()}
    {#if game && game.phase === 'reveal'}
      <div class="nav">
        <Button
          size="lg"
          variant="secondary"
          disabled={game.stage >= REVEAL_STAGES - 1}
          onclick={sharpen}
        >
          {game.stage >= REVEAL_STAGES - 1 ? 'Fully clear' : 'Sharpen'}
        </Button>
        <Button size="lg" onclick={showAnswer}>Show answer</Button>
      </div>
    {:else if game && game.phase === 'roundEnd'}
      <Button size="lg" onclick={nextPicture}>{isLastRound ? 'Finish' : 'Next picture'}</Button>
    {/if}
  {/snippet}
</Screen>

<style>
  .setup, .play, .over { display: grid; gap: var(--s-4); padding-bottom: var(--s-4); }
  .group { display: grid; gap: var(--s-2); }
  .group h2 { margin: 0; font-size: 1rem; color: var(--text-dim); }
  .seg { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: var(--s-2); }
  .seg button {
    min-height: var(--tap-md); border-radius: var(--r-md);
    background: var(--surface); border: 2px solid var(--line); font-weight: 700;
  }
  .seg button.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip {
    min-height: var(--tap-min); padding: 0 var(--s-3); border-radius: var(--r-pill);
    background: var(--surface); border: 2px solid var(--line); font-weight: 700;
  }
  .chip[aria-pressed='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .chip small { color: var(--text-dim); font-size: 0.85rem; }
  .privacy { margin: 0; font-size: 0.9rem; color: var(--text-dim); }
  .warn { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.92rem; }
  .top { display: flex; justify-content: space-between; align-items: center; font-weight: 700; }
  .round { color: var(--text-dim); }
  .stage { color: var(--accent); font-family: var(--font-display); }
  .dots { display: grid; grid-template-columns: repeat(5, 1fr); gap: var(--s-2); }
  .dot { height: 6px; border-radius: var(--r-pill); background: var(--overlay-strong); transition: background var(--dur); }
  .dot.done { background: var(--accent); }
  .hint-chip {
    margin: 0; justify-self: center; padding: var(--s-1) var(--s-3);
    border-radius: var(--r-pill); background: var(--surface); border: 1px solid var(--line);
  }
  .answer-box {
    text-align: center; padding: var(--s-4); border-radius: var(--r-lg);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
    border: 2px solid var(--accent);
  }
  .answer-box h2 { margin: var(--s-1) 0 0; font-size: clamp(1.5rem, 5vw, 2.2rem); color: var(--accent); overflow-wrap: anywhere; }
  .nav { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s-3); }
  .over { text-align: center; padding-block: var(--s-5); }
  .over-acts { display: grid; gap: var(--s-3); }
</style>
