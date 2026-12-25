<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Confetti from '../../components/room/Confetti.svelte';
  import { ordinal } from '../../lib/room/look';
  import { compareStandings } from './labels';
  import type { View } from './view';

  // Final standings: most spoons wins, fewest misses breaks ties; ties share a place.
  let { v, you, size = 'md' }: { v: View; you?: string; size?: 'md' | 'lg' } = $props();
  const top = $derived(v.players[0] ?? null);
  const winners = $derived(top ? v.players.filter((p) => compareStandings(p, top) === 0).map((p) => p.name) : []);
</script>

<Confetti colors={['var(--c-spoons)', 'var(--c-gold)', 'var(--card-red)']} />
<div class="end {size}">
  <h2 class="headline">{winners.length ? `${winners.join(' & ')} win${winners.length === 1 ? 's' : ''}!` : 'Game over'}</h2>
  <p class="muted">Most spoons wins, after {v.round} {v.round === 1 ? 'round' : 'rounds'}.</p>
  <ol class="table">
    {#each v.players as p (p.pid)}
      {@const place = 1 + v.players.filter((x) => compareStandings(x, p) < 0).length}
      <li class:you={p.pid === you}>
        <span class="place">{ordinal(place)}</span>
        <strong><Face name={p.name} />{p.name}</strong>
        {#if p.letters}<span class="letters" aria-label="Letters {p.letters}">{p.letters}</span>{/if}
        <b>🥄 {p.score}</b>
      </li>
    {/each}
  </ol>
</div>

<style>
  .end { display: grid; gap: var(--s-2); width: 100%; }
  .headline { color: var(--accent); overflow-wrap: anywhere; }
  .lg { width: min(100%, 900px); margin-inline: auto; }
  .lg .headline { font-size: clamp(1.8rem, calc(4.5vw * var(--text-scale)), 3.6rem); text-align: center; }
  .lg > p { text-align: center; font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.3rem); }
  ol { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-1); }
  .table li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--surface); }
  .table strong { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .place { color: var(--text-dim); min-width: 2.5em; }
  .letters { font-family: var(--font-display); font-weight: 800; letter-spacing: 0.12em; color: var(--bad-ink); font-size: 0.9rem; }
  .table b { font: 800 1.1rem / 1 var(--font-display); font-variant-numeric: tabular-nums; }
  .lg .table li { font-size: clamp(1rem, calc(1.8vw * var(--text-scale)), 1.5rem); }
  .you { outline: 2px solid var(--accent); }
</style>
