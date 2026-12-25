<script lang="ts">
  import Flight from '../../components/cards/Flight.svelte';
  import { spot } from '../../lib/cards/fly';
  import { keepPlaces } from '../../lib/cards/places.svelte';
  import type { View } from './view';

  // The spoons in the middle of the table: each lies there until somebody has it. In the grab they
  // jump about.
  let { v, pid, size = 'md' }: { v: View; pid?: string; size?: 'md' | 'lg' } = $props();
  const slots = $derived(Array.from({ length: v.spoons }, (_, i) => ({ rank: i + 1, holder: v.players.find((p) => p.grabOrder === i + 1) ?? null })));
  keepPlaces(() => v);
  const seats = $derived(v.players.filter((p) => !p.out && !p.watching));
  // svelte-ignore state_referenced_locally
  const began = `${v.deal}:${v.beat}`;
  /** Everyone's card goes to the next player at once; the last one's leaves the round. `pid`'s own arrives in their hand by itself. */
  const passes = $derived(v.phase !== 'result' && v.beat > 0 && `${v.deal}:${v.beat}` !== began ? seats.slice(1).map((p, i) => ({ from: seats[i].pid, to: p.pid })).filter((x) => x.to !== pid) : []);
  const LEAN = [-38, 12, 54, -8, 33, -60, 78];
</script>

<div class="round">{#key `${v.deal}:${v.beat}`}{#each passes as x (x.to)}<Flight from="seat:{x.from}" to="seat:{x.to}" />{/each}{/key}
{#each slots as s (s.rank)}{#if s.holder}<Flight from="spoon:{s.rank}" to="seat:{s.holder.pid}">{#snippet what()}<span class="flying">🥄</span>{/snippet}</Flight>{/if}{/each}</div>
<ul class="spoons {size}" class:hot={v.phase === 'grab'} aria-label="Spoons on the table">
  {#each slots as s, i (s.rank)}
    <li class:gone={!!s.holder} class:mine={!!pid && s.holder?.pid === pid}>
      <span class="spoon" use:spot={`spoon:${s.rank}`} style:--lean="{LEAN[i % 7]}deg" style:--i={i} aria-hidden="true">🥄</span>
      <span class="who">{s.holder ? s.holder.name : v.phase === 'grab' ? 'Free!' : ''}</span>
    </li>
  {/each}
</ul>

<style>
  .round { position: relative; justify-self: center; width: 1px; height: 0; }
  .flying { font-size: 2.4rem; line-height: 1; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 10px; color: var(--felt-text); }
  li { display: grid; justify-items: center; align-content: start; min-width: 52px; max-width: 84px; }
  .spoon { font-size: 2.3rem; line-height: 1.15; rotate: var(--lean); filter: drop-shadow(0 3px 3px rgb(0 0 0 / 0.5)); transition: opacity var(--dur) ease, scale var(--dur) var(--ease-out); }
  .who { max-width: 100%; min-height: 1.1em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8rem; font-weight: 700; color: var(--felt-dim); }
  .hot .spoon { animation: jump 0.42s ease-in-out infinite alternate; animation-delay: calc(var(--i) * -0.13s); }
  .hot .who { color: var(--felt-turn); }
  .gone .spoon { animation: none; opacity: 0.28; scale: 0.8; }
  .gone .who { color: var(--felt-text); }
  .mine .who { color: var(--felt-turn); }
  @keyframes jump { to { transform: translateY(-7px) rotate(14deg); } }
  .lg { gap: 10px 22px; }
  .lg li { max-width: 130px; min-width: 84px; }
  .lg .spoon { font-size: clamp(3rem, 5vw, 4.8rem); }
  .lg .who { font-size: 1.05rem; }
  @media (prefers-reduced-motion: reduce) { .hot .spoon { animation: none; } }
</style>
