<script lang="ts">
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { comeFrom, swept } from '../../lib/cards/fly';
  import { cardName } from '../../lib/cards/deck';
  import { playName } from './labels';
  import type { View } from './view';

  // The middle of the table: the play to beat, face up, come from the hand of whoever made it, on top
  // of what it beat; or, with the table clear, who leads.
  let { v, name, size = 'md' }: { v: View; name: (pid: string) => string; size?: 'md' | 'lg' } = $props();
  const what = $derived(v.table ? playName(v.table.kind, v.table.cards) : '');
  /** This trick's plays as far back as the log goes, the one to beat last. */
  const pile = $derived.by(() => {
    if (!v.table) return [];
    const from = v.log.findLastIndex((e) => e.k === 'lead');
    const plays = v.log.slice(from + 1).flatMap((e) => (e.k === 'play' ? [{ n: e.n, by: e.by, cards: e.cards }] : []));
    const top = v.table.cards;
    return plays.at(-1)?.cards.join() === [...top].join() ? plays.slice(-3) : [{ n: 0, by: v.table.by, cards: top }];
  });
  const LEAN = [-7, 6, -4];
</script>

<div class="play {size}">
  <div class="spot">
    {#if v.table}
      <div class="pile" out:swept>
        {#each pile as p, i (p.n)}
          {@const under = pile.length - 1 - i}
          <ul class="cards" class:under={under > 0} class:tight={p.cards.length > 3} aria-label={under ? undefined : `On the table: ${what}`} aria-hidden={under ? 'true' : undefined}
            style:--lean="{under ? LEAN[p.n % 3] : 0}deg" style:--up="{under * -13}px" style:--side="{under * (p.n % 2 ? 16 : -16)}px">
            {#each p.cards as c, k (c)}
              <!-- Out of this player's own hand, or face down from the seat of whoever played it. -->
              <li use:comeFrom={{ from: [`card:${c}`, `seat:${p.by}`], i: k }}><span class="turner"><PlayingCard card={c} {size} named={!under} /><span class="back"><PlayingCard {size} /></span></span></li>
            {/each}
          </ul>
        {/each}
      </div>
    {:else}<div class="empty" aria-hidden="true"></div>{/if}
  </div>
  {#if v.table}<p><b>{name(v.table.by)}</b> played {what}</p>
  {:else if v.turn}<p class="clear">{name(v.turn)} leads{v.first !== undefined ? ` and must play the ${cardName(v.first)}` : ': anything goes'}</p>{/if}
</div>

<style>
  .play { display: grid; justify-items: center; gap: var(--s-2); min-width: 0; text-align: center; color: var(--felt-text); }
  .play.lg { --card-w-lg: clamp(72px, 7.2vw, 108px); }
  .play.md { --card-w-md: 58px; }
  .spot { display: grid; place-items: center; }
  .spot > * { grid-area: 1 / 1; }
  .pile { display: grid; place-items: center; padding-top: 26px; }
  .turner { display: block; position: relative; transform-style: preserve-3d; }
  .turner > :global(.card) { backface-visibility: hidden; }
  .back { position: absolute; inset: 0; transform: rotateY(180deg); backface-visibility: hidden; }
  .cards { grid-area: 1 / 1; list-style: none; margin: 0; padding: 0; display: flex; gap: var(--s-1); z-index: 2; rotate: var(--lean); translate: var(--side) var(--up); transition: rotate var(--dur) ease, translate var(--dur) ease, filter var(--dur) ease, scale var(--dur) ease; }
  .under { z-index: 1; filter: brightness(0.55); scale: 0.92; }
  .tight { gap: 0; }
  .tight li + li { margin-left: calc(var(--card-w-md) * -0.42); }
  .lg .tight li + li { margin-left: calc(var(--card-w-lg) * -0.25); }
  .empty { width: 58px; aspect-ratio: 5 / 7; margin-top: 26px; border: 2px dashed color-mix(in srgb, var(--felt-text) 35%, transparent); border-radius: 8px; }
  .lg .empty { width: clamp(72px, 7.2vw, 108px); }
  p { color: var(--felt-dim); overflow-wrap: anywhere; line-height: 1.25; margin: 0; font-size: 0.92rem; }
  p b { color: var(--felt-text); }
  .clear { font-weight: 700; }
  .lg p { font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.4rem); }
  @media (max-height: 640px) { .play.md { --card-w-md: 46px; gap: 2px; } .md .pile { padding-top: 18px; } .md p { font-size: 0.82rem; } }
  @media (prefers-reduced-motion: reduce) { .cards { transition: none; } }
</style>
