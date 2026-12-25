<script lang="ts">
  import Face from '../../components/Face.svelte';
  import Button from '../../components/Button.svelte';
  import Timer from '../../components/room/Timer.svelte';
  import BoardView from './BoardView.svelte';
  import type { View } from './view';

  // Read-only table / spectator view for Texas Hold'em (zero private hole cards).
  let { v, onnext, onagain, onclose, isController = false }: {
    v: View;
    onnext?: () => void;
    onagain?: () => void;
    onclose?: () => void;
    isController?: boolean;
  } = $props();
</script>

<main class="stage">
  <div class="top">
    <p class="status">{v.phase === 'over' ? 'Game over' : v.phase === 'showdown' ? 'Showdown' : v.turn ? `${v.players.find((p) => p.pid === v.turn)?.name ?? 'Player'}'s turn` : ''}</p>
    <Timer left={v.left} total={v.total} paused={v.paused} size={46} />
  </div>

  {#if v.phase === 'over'}
    <section class="standings">
      <h2>Final stacks</h2>
      <ol>
        {#each v.players as p, i (p.pid)}
          <li><span>{i + 1}. <Face name={p.name} />{p.name}</span><b>{p.chips}</b></li>
        {/each}
      </ol>
      {#if isController && onagain}
        <div class="end">
          <Button size="lg" onclick={onagain}>Play again</Button>
          {#if onclose}<Button variant="ghost" onclick={onclose}>Close room</Button>{/if}
        </div>
      {/if}
    </section>
  {:else}
    <BoardView {v} size="lg" />
    <ul class="seats">
      {#each v.players as p (p.pid)}
        <li class:acting={v.turn === p.pid} class:folded={p.folded || p.out}>
          <span class="name">{#if p.dealer}<em class="d">D</em>{/if}<Face name={p.name} />{p.name}</span>
          <span class="chips">{p.chips} chips{#if p.bet} · bet {p.bet}{/if}{#if p.allin} · ALL-IN{:else if p.folded} · Folded{/if}</span>
        </li>
      {/each}
    </ul>
    {#if isController && v.phase === 'showdown' && onnext}
      <Button size="lg" onclick={onnext}>Deal next hand</Button>
    {/if}
  {/if}
</main>

<style>
  .stage { width: min(100%, 900px); margin: 0 auto; display: grid; gap: var(--s-4); }
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); }
  .status { margin: 0; font-family: var(--font-display); font-weight: 800; font-size: 1.3rem; }
  .seats { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: var(--s-2); }
  .seats li { display: flex; flex-direction: column; gap: 2px; padding: var(--s-3); border-radius: var(--r-md); background: var(--surface); border: 1.5px solid var(--line); }
  .seats li.acting { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, var(--surface)); }
  .seats li.folded { opacity: 0.5; }
  .name { font-weight: 800; display: flex; align-items: center; gap: 6px; }
  .chips { color: var(--text-dim); font-variant-numeric: tabular-nums; font-size: 0.92rem; }
  .d { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; background: var(--accent); color: var(--on-accent); font-style: normal; font-size: max(min(var(--text-floor), calc(0.72rem / var(--text-scale))), 0.72rem); font-weight: 800; }
  .standings { display: grid; gap: var(--s-3); }
  .standings ol { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s-2); }
  .standings li { display: flex; justify-content: space-between; padding: var(--s-3) var(--s-4); border-radius: var(--r-md); background: var(--surface); font-weight: 700; }
  .end { display: flex; flex-direction: column; gap: var(--s-2); }
</style>
