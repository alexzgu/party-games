<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Confetti from '../../components/room/Confetti.svelte';
  import { ordinal } from '../../lib/room/look';
  import type { View } from './view';

  // The end: who won (ties share a place) and the standings.
  let { v, you, size = 'md' }: { v: View; you?: string; size?: 'md' | 'lg' } = $props();
  const top = $derived(v.players[0]?.score ?? 0);
  const winners = $derived(v.players.filter((p) => p.score === top && top > 0).map((p) => p.name));
</script>

<Confetti colors={['var(--c-answer-1)', 'var(--c-answer-2)', 'var(--c-answer-3)', 'var(--c-answer-4)']} />
<div class="end {size}">
  <h2 class="headline">{winners.length ? `${winners.join(' & ')} win${winners.length === 1 ? 's' : ''}!` : 'Game over'}</h2>
  <p class="muted">Points for each right answer, more the faster, over {v.count} {v.count === 1 ? 'question' : 'questions'}.</p>
  <ol class="climb table">
    {#each v.players as p, i (p.pid)}
      <li style:--n={v.players.length - 1 - i} class:you={p.pid === you}><span>{ordinal(1 + v.players.filter((x) => x.score > p.score).length)}</span><strong><Face name={p.name} />{p.name}</strong><b>{p.score}</b></li>
    {/each}
  </ol>
</div>

<style>
  .end { display: grid; gap: var(--s-3); width: 100%; }
  .headline { color: var(--accent); overflow-wrap: anywhere; }
  .lg { width: min(100%, 900px); margin-inline: auto; }
  .lg .headline { font-size: clamp(1.8rem, calc(4.5vw * var(--text-scale)), 3.6rem); text-align: center; }
  .lg > p { text-align: center; font-size: clamp(1rem, calc(1.6vw * var(--text-scale)), 1.3rem); }
  ol { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); }
  .table li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2) var(--s-4); border-radius: var(--r-md); background: var(--surface); }
  .table strong { flex: 1; overflow-wrap: anywhere; }
  .table span { color: var(--text-dim); min-width: 2.5em; }
  .table b { font: 800 1.3rem / 1 var(--font-display); }
  .lg .table li { font-size: clamp(1rem, calc(1.8vw * var(--text-scale)), 1.5rem); }
  .you { outline: 2px solid var(--accent); }
</style>
