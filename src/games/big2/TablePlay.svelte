<script lang="ts">
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { cardName } from '../../lib/cards/deck';
  import { playName } from './labels';
  import type { View } from './view';

  // The middle of the table: the play to beat, face up, flown in from whoever made it (`way`), on top
  // of what it beat; or, with the table clear, who leads.
  let { v, name, way, size = 'md' }: { v: View; name: (pid: string) => string; way: (pid: string) => { x: number; y: number }; size?: 'md' | 'lg' } = $props();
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
  {#if v.table}
    <div class="pile">
      {#each pile as p, i (p.n)}
        {@const under = pile.length - 1 - i}
        {@const from = way(p.by)}
        <ul class="cards" class:under={under > 0} class:tight={p.cards.length > 3} aria-label={under ? undefined : `On the table: ${what}`} aria-hidden={under ? 'true' : undefined}
          style:--fx="{from.x}px" style:--fy="{from.y}px" style:--lean="{under ? LEAN[p.n % 3] : 0}deg" style:--up="{under * -13}px" style:--side="{under * (p.n % 2 ? 16 : -16)}px">
          {#each p.cards as c, k (c)}<li style:--k={k}><PlayingCard card={c} {size} named={!under} /></li>{/each}
        </ul>
      {/each}
    </div>
    <p><b>{name(v.table.by)}</b> played {what}</p>
  {:else if v.turn}
    <div class="empty" aria-hidden="true"></div>
    <p class="clear">{name(v.turn)} leads{v.first !== undefined ? ` and must play the ${cardName(v.first)}` : ': anything goes'}</p>
  {/if}
</div>

<style>
  .play { display: grid; justify-items: center; gap: var(--s-2); min-width: 0; text-align: center; color: var(--felt-text); }
  .play.lg { --card-w-lg: clamp(72px, 7.2vw, 108px); }
  .play.md { --card-w-md: 58px; }
  .pile { display: grid; place-items: center; padding-top: 26px; }
  .cards { grid-area: 1 / 1; list-style: none; margin: 0; padding: 0; display: flex; gap: var(--s-1); animation: thrown 340ms var(--ease-out); rotate: var(--lean); translate: var(--side) var(--up); transition: rotate var(--dur) ease, translate var(--dur) ease, filter var(--dur) ease, scale var(--dur) ease; }
  .under { filter: brightness(0.55); scale: 0.92; }
  .tight { gap: 0; }
  .tight li + li { margin-left: calc(var(--card-w-md) * -0.42); }
  .lg .tight li + li { margin-left: calc(var(--card-w-lg) * -0.25); }
  li { animation: spread 260ms var(--ease-out) backwards; animation-delay: calc(var(--k) * 26ms); }
  @keyframes thrown { from { transform: translate(var(--fx), var(--fy)) rotate(-24deg) scale(1.25); opacity: 0; } 40% { opacity: 1; } }
  @keyframes spread { from { margin-left: calc(var(--card-w-md) * -0.8); } }
  .empty { width: 58px; aspect-ratio: 5 / 7; margin-top: 26px; border: 2px dashed color-mix(in srgb, var(--felt-text) 35%, transparent); border-radius: 8px; }
  .lg .empty { width: clamp(72px, 7.2vw, 108px); }
  p { color: var(--felt-dim); overflow-wrap: anywhere; line-height: 1.25; margin: 0; font-size: 0.92rem; }
  p b { color: var(--felt-text); }
  .clear { font-weight: 700; }
  .lg p { font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.4rem); }
  @media (max-height: 640px) { .play.md { --card-w-md: 46px; gap: 2px; } .md .pile { padding-top: 18px; } .md p { font-size: 0.82rem; } }
  @media (prefers-reduced-motion: reduce) { .cards, li { animation: none; transition: none; } }
</style>
