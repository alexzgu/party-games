<script lang="ts">
  import Flight from '../../components/cards/Flight.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName, rankOf, suitOf, SYMBOLS } from '../../lib/cards/deck';
  import { comeFrom, spot } from '../../lib/cards/fly';
  import { isRedSuit, SUIT_NAMES } from './labels';
  import type { View } from './view';

  // Middle of the Last Card table: face-down stock pile (with count & draw flights), face-up
  // discard pile (last 3 cards with flip animation), active suit badge, direction indicator, and
  // any active +N draw stack badge.
  let { v, name, you, size = 'md' }: {
    v: View;
    name: (pid: string) => string;
    you?: string;
    size?: 'md' | 'lg';
  } = $props();

  /** Recent discard entries paired with their event numbers so duplicate cards never collide in keys. */
  const stack = $derived.by(() => {
    const cards = v.pile ?? (v.top !== undefined ? [v.top] : []);
    if (!cards.length) return [];
    const playLogs = v.log.filter((e): e is Extract<typeof e, { k: 'play' }> => e.k === 'play');
    return cards.map((card, i) => {
      const fromEnd = cards.length - 1 - i;
      const logEntry = playLogs[playLogs.length - 1 - fromEnd];
      const matchesLog = logEntry && logEntry.card === card;
      return {
        key: matchesLog ? `play:${logEntry.n}` : `init:${v.deal}:${i}:${card}`,
        card,
        by: matchesLog ? logEntry.by : undefined,
      };
    });
  });

  const latestDraw = $derived.by(() => {
    const e = v.log.at(-1);
    return e && e.k === 'draw' && e.by !== you ? e : null;
  });

  const suitChanged = $derived(v.top !== undefined && v.suit !== undefined && (rankOf(v.top) === 8 || suitOf(v.top) !== v.suit));
  const activePlayers = $derived(v.players.filter((p) => !p.out && !p.watching).length);
  const LEAN = [-7, 6, -4];
</script>

<div class="center {size}">
  <div class="piles">
    <div class="stock-wrap">
      {#if v.stock > 0}
        <span class="stock-stack" use:spot={'stock'} role="img" aria-label="{v.stock} {v.stock === 1 ? 'card' : 'cards'} in stock">
          {#each Array.from({ length: Math.min(4, Math.ceil(v.stock / 10)) }) as _, i (i)}
            <span style:--i={i}><PlayingCard {size} /></span>
          {/each}
        </span>
      {:else}
        <span class="empty" use:spot={'stock'} aria-label="Stock empty">0</span>
      {/if}
      <span class="stock-count"><b>{v.stock}</b> stock</span>
      {#if latestDraw}
        {#key latestDraw.n}
          <Flight from="stock" to="seat:{latestDraw.by}" n={latestDraw.count} />
        {/key}
      {/if}
    </div>

    <div class="discard-wrap">
      {#if stack.length}
        <div class="discard-pile">
          {#each stack as entry, i (entry.key)}
            {@const under = stack.length - 1 - i}
            <div
              class="dcard"
              class:under={under > 0}
              aria-hidden={under > 0 ? 'true' : undefined}
              style:--lean="{under ? LEAN[i % 3] : 0}deg"
              style:--shift="{under * (i % 2 ? 7 : -7)}px"
              style:--lift="{under * -5}px"
              use:comeFrom={{
                from: entry.by
                  ? entry.by === you
                    ? [`card:${entry.card}`, `card:${entry.card}:0`, `card:${entry.card}:1`, `seat:${entry.by}`]
                    : [`seat:${entry.by}`]
                  : ['stock'],
              }}
            >
              <span class="turner">
                <PlayingCard card={entry.card} {size} named={!under} />
                <span class="back"><PlayingCard {size} /></span>
              </span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty" aria-hidden="true"></div>
      {/if}
      <span class="discard-lbl">{v.lastBy ? name(v.lastBy) : 'Opening card'}</span>
    </div>
  </div>

  <div class="badges" role="status">
    {#if v.suit}
      <span class="suit-pill" class:wild={suitChanged} class:red={isRedSuit(v.suit)} aria-label="Active suit: {SUIT_NAMES[v.suit]}">
        <i aria-hidden="true">{SYMBOLS[v.suit]}</i>
        <b>{SUIT_NAMES[v.suit]}</b>
        {#if suitChanged}<small>Wild</small>{/if}
      </span>
    {/if}
    {#if v.pendingDraw > 0}
      <span class="penalty-pill pop-in" aria-label="Draw penalty: plus {v.pendingDraw}">
        +{v.pendingDraw} Draw!
      </span>
    {/if}
    {#if v.specials && activePlayers >= 3}
      <span class="dir-pill" aria-label="Direction: {v.dir === 1 ? 'clockwise' : 'counter-clockwise'}">
        {v.dir === 1 ? '↻' : '↺'} {v.dir === 1 ? 'Clockwise' : 'Reversed'}
      </span>
    {/if}
  </div>

  {#if v.top !== undefined}
    <p class="caption">
      {#if v.lastBy}<b>{name(v.lastBy)}</b> played {cardName(v.top)}{suitChanged && v.suit ? ` → ${SUIT_NAMES[v.suit]}` : ''}
      {:else}Opened with {cardName(v.top)}{/if}
    </p>
  {/if}
</div>

<style>
  .center {
    display: grid;
    justify-items: center;
    gap: var(--s-2);
    min-width: 0;
    text-align: center;
    color: var(--felt-text);
  }
  .center.md { --card-w-md: 56px; }
  .center.lg { --card-w-lg: clamp(68px, 6.8vw, 102px); }

  .piles {
    display: flex;
    align-items: flex-start;
    justify-content: center;
    gap: clamp(var(--s-4), 4vw, var(--s-6));
  }
  .stock-wrap, .discard-wrap {
    position: relative;
    display: grid;
    justify-items: center;
    gap: var(--s-1);
  }
  .stock-stack {
    display: grid;
    padding: 0 6px 6px 0;
  }
  .stock-stack > span {
    grid-area: 1 / 1;
    translate: calc(var(--i) * 2px) calc(var(--i) * 2px);
  }
  .stock-count, .discard-lbl {
    font-size: 0.84rem;
    font-weight: 700;
    color: var(--felt-dim);
    max-width: 110px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stock-count b {
    color: var(--felt-text);
    font: 800 1rem/1 var(--font-display);
  }

  .discard-pile {
    display: grid;
    place-items: center;
    padding-top: 6px;
  }
  .dcard {
    grid-area: 1 / 1;
    z-index: 2;
    rotate: var(--lean);
    translate: var(--shift) var(--lift);
    transition: rotate var(--dur) ease, translate var(--dur) ease, filter var(--dur) ease, scale var(--dur) ease;
  }
  .dcard.under {
    z-index: 1;
    filter: brightness(0.6);
    scale: 0.93;
  }
  .turner {
    display: block;
    position: relative;
    transform-style: preserve-3d;
  }
  .turner > :global(.card) {
    backface-visibility: hidden;
  }
  .back {
    position: absolute;
    inset: 0;
    transform: rotateY(180deg);
    backface-visibility: hidden;
  }
  .empty {
    display: grid;
    place-items: center;
    width: var(--card-w-md);
    aspect-ratio: 5 / 7;
    border: 2px dashed color-mix(in srgb, var(--felt-text) 35%, transparent);
    border-radius: 8px;
    font-weight: 800;
    color: var(--felt-dim);
  }
  .lg .empty {
    width: var(--card-w-lg);
  }

  .badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: var(--s-2);
  }
  .suit-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 12px;
    border-radius: var(--r-pill);
    background: var(--card-face);
    color: var(--card-black);
    border: 2px solid var(--card-edge);
    font-family: var(--font-display);
    font-size: 0.92rem;
    line-height: 1.1;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }
  .suit-pill.red { color: var(--card-red); }
  .suit-pill.wild {
    border-color: var(--felt-turn);
    box-shadow: 0 0 14px color-mix(in srgb, var(--felt-turn) 55%, transparent);
  }
  .suit-pill i { font-style: normal; font-size: 1.15rem; }
  .suit-pill small {
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: var(--felt-turn);
    color: var(--card-black);
    font-size: max(min(var(--text-floor), calc(0.74rem / var(--text-scale))), 0.74rem);
    font-weight: 800;
    text-transform: uppercase;
  }

  .penalty-pill {
    display: inline-flex;
    align-items: center;
    padding: 4px 12px;
    border-radius: var(--r-pill);
    background: var(--c-bad);
    color: #fff;
    font: 800 0.95rem/1.1 var(--font-display);
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-bad) 55%, transparent);
  }

  .dir-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--felt-chip);
    color: var(--felt-dim);
    font-size: 0.84rem;
    font-weight: 700;
    line-height: 1.1;
  }

  .caption {
    margin: 0;
    color: var(--felt-dim);
    font-size: 0.9rem;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .caption b { color: var(--felt-text); }
  .lg .caption { font-size: clamp(0.95rem, calc(1.4vw * var(--text-scale)), 1.25rem); }

  @media (max-height: 640px) {
    .center.md { --card-w-md: 44px; gap: 4px; }
    .md .caption { font-size: 0.8rem; }
  }
  @media (prefers-reduced-motion: reduce) {
    .dcard { transition: none; }
  }
</style>
