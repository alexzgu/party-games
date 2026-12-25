<script lang="ts">
  import Flight from '../../components/cards/Flight.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import { spot } from '../../lib/cards/fly';
  import { nextLine, said } from './labels';
  import type { View } from './view';

  // The middle of the table: the pool, and what came of the ask in play, with the cards changing
  // hands. What `you` get lands in your hand by itself (CardFan).
  let { v, name, you, size = 'md' }: { v: View; name: (pid: string) => string; you?: string; size?: 'md' | 'lg' } = $props();
  const shown = $derived(v.phase === 'show' ? v.shown ?? [] : []);
  const missed = $derived(shown.some((e) => e.k === 'asked' && !e.got));
  const next = $derived(nextLine(v, name));
</script>

<div class="pond {size}">
  <div class="pool">
    {#if v.pool}
      <span class="stack" use:spot={'pool'} role="img" aria-label="{v.pool} cards in the pool">{#each Array.from({ length: Math.min(5, Math.ceil(v.pool / 5)) }) as _, i (i)}<span style:--i={i}><PlayingCard {size} /></span>{/each}</span>
    {:else}<span class="empty">Empty</span>{/if}
    <span class="count"><b>{v.pool}</b> in the pool</span>
    {#key v.at}
      {#each shown as e (e.n)}
        {#if e.k === 'asked' && e.got && e.by !== you}<Flight from="seat:{e.from}" to="seat:{e.by}" n={e.got} />
        {:else if e.k === 'drew' && e.by !== you}<Flight from="pool" to="seat:{e.by}" />{/if}
      {/each}
    {/key}
  </div>
  {#if shown.length}
    {#key v.at}
      <div class="said pop-in" role="status">
        {#if missed}<strong>Go fish! 🎣</strong>{/if}
        {#each shown as e (e.n)}<p>{said(e, name)}</p>{/each}
        {#if next}<small>{next}</small>{/if}
      </div>
    {/key}
  {/if}
</div>

<style>
  .pond { display: flex; align-items: center; justify-content: center; gap: var(--s-4); min-width: 0; color: var(--felt-text); }
  @media (max-height: 640px) { .pond.md { --card-w-md: 38px; } .md .pool { gap: 2px; } }
  .pond.lg { flex-direction: column; gap: var(--s-3); text-align: center; --card-w-lg: clamp(64px, 6vw, 92px); }
  .pool { position: relative; flex: none; display: grid; justify-items: center; gap: var(--s-2); }
  .stack { display: grid; padding: 0 8px 8px 0; }
  .stack > span { grid-area: 1 / 1; translate: calc(var(--i) * 2px) calc(var(--i) * 2px); }
  .empty { display: grid; place-items: center; width: var(--card-w-md); aspect-ratio: 5 / 7; border: 2px dashed color-mix(in srgb, var(--felt-text) 40%, transparent); border-radius: 8px; font-size: 0.8rem; }
  .count { font-size: 0.85rem; font-weight: 700; color: var(--felt-dim); }
  .count b { color: var(--felt-text); font: 800 1.1rem/1 var(--font-display); }
  .said { min-width: 0; display: grid; gap: 3px; padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--felt-chip); }
  .said p { margin: 0; font-weight: 700; line-height: 1.25; overflow-wrap: anywhere; }
  .said strong { color: var(--felt-turn); font: 800 1.2rem/1.2 var(--font-display); }
  .said small { color: var(--felt-dim); font-weight: 600; }
  .lg .said { font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.4rem); }
</style>
