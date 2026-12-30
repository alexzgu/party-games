<script lang="ts">
  import type { View } from './view';

  // Finished deal breakdown: who emptied their hand, each player's cards left, points awarded to
  // the winner, and running totals toward the target score.
  let { v, name, you, size = 'md' }: {
    v: View;
    name: (pid: string) => string;
    you?: string;
    size?: 'md' | 'lg';
  } = $props();

  const total = (pid: string) => v.players.find((p) => p.pid === pid)?.points ?? 0;
</script>

{#if v.result}
  <div class="deal {size}">
    <h2>
      {#if v.result.deadlock && v.result.out}
        {name(v.result.out)} had the lowest hand!
      {:else if v.result.out}
        {name(v.result.out)} went out!
      {:else}
        Deal over
      {/if}
    </h2>
    <table>
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">Cards</th>
          <th scope="col">Hand pts</th>
          <th scope="col">Scored</th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        {#each v.result.rows as r (r.pid)}
          <tr class:you={r.pid === you}>
            <th scope="row">{name(r.pid)}</th>
            <td>{r.cards}</td>
            <td>{r.leftPoints}</td>
            <td class:won={r.points > 0}>{r.points ? `+${r.points}` : '0'}</td>
            <td><b>{total(r.pid)}{v.target > 0 ? ` / ${v.target}` : ''}</b></td>
          </tr>
        {/each}
      </tbody>
    </table>
    {#if v.result.out}
      <p>
        {name(v.result.out)} scores every card left in opponents’ hands (8 = 50, A/J/Q/K = 10, 2–10 = face value).
      </p>
    {/if}
  </div>
{/if}

<style>
  .deal { display: grid; gap: var(--s-2); width: 100%; }
  h2 { color: var(--accent); overflow-wrap: anywhere; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: var(--s-1) var(--s-2); text-align: right; border-bottom: 1px solid var(--line); }
  th[scope='row'], thead th:first-child { text-align: left; overflow-wrap: anywhere; }
  thead th { color: var(--text-dim); font-size: 0.85rem; font-weight: 600; }
  .won { color: var(--c-good); font-weight: 800; }
  p { color: var(--text-dim); font-weight: 600; }
  .lg p { text-align: center; font-size: clamp(0.95rem, calc(1.4vw * var(--text-scale)), 1.2rem); }
  .you th, .you td { color: var(--accent); }
  .lg { width: min(100%, 920px); margin-inline: auto; }
  .lg h2 { text-align: center; font-size: clamp(1.6rem, calc(3.6vw * var(--text-scale)), 3rem); }
  .lg table { font-size: clamp(0.95rem, calc(1.6vw * var(--text-scale)), 1.35rem); }
</style>
