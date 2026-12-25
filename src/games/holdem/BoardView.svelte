<script lang="ts">
  import Face from '../../components/Face.svelte';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import type { View } from './view';

  // Community board, pot, street, and showdown results shared by table/spectator and player views.
  let { v, size = 'md' }: { v: View; size?: 'sm' | 'md' | 'lg' } = $props();
  const streetLabel = $derived(
    v.street === 'preflop' ? 'Pre-flop' : v.street === 'flop' ? 'Flop' : v.street === 'turn' ? 'Turn' : 'River',
  );
  const nameOf = (pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'Player';
</script>

<section class="board" aria-label="Poker table">
  <div class="meta">
    <span class="street">Hand #{v.handNum} · {streetLabel}</span>
    <span class="pot">Pot: <b>{v.pot}</b></span>
  </div>

  <div class="cards" aria-label="Community cards">
    {#each v.board as card (card)}
      <PlayingCard {card} {size} />
    {/each}
    {#each Array(Math.max(0, 5 - v.board.length)) as _, i (i)}
      <span class="slot {size}" aria-hidden="true"></span>
    {/each}
  </div>

  {#if v.phase === 'showdown' && v.showdown}
    <div class="showdown" role="status">
      {#each v.showdown.rows as row (row.pid)}
        <div class="srow" class:win={row.won > 0}>
          <div class="stxt">
            <b><Face name={nameOf(row.pid)} />{nameOf(row.pid)}</b>
            <span>{row.label}</span>
          </div>
          {#if row.cards}
            <div class="rev">
              <PlayingCard card={row.cards[0]} size="sm" />
              <PlayingCard card={row.cards[1]} size="sm" />
            </div>
          {/if}
          {#if row.won > 0}<span class="won">+{row.won}</span>{/if}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .board {
    display: grid; gap: var(--s-3); padding: var(--s-3); border-radius: var(--r-lg);
    background: color-mix(in srgb, var(--accent) 10%, var(--bg-raised));
    border: 1.5px solid color-mix(in srgb, var(--accent) 32%, var(--line));
  }
  .meta { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .street { color: var(--text-dim); font-weight: 700; font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.06em; }
  .pot { font-family: var(--font-display); font-size: 1.15rem; font-variant-numeric: tabular-nums; }
  .pot b { color: var(--accent); }
  .cards { display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap; min-height: 76px; }
  .slot {
    border-radius: var(--r-sm); border: 1.5px dashed color-mix(in srgb, var(--line-strong) 75%, transparent);
    background: color-mix(in srgb, var(--bg-sunk) 50%, transparent);
  }
  .slot.sm { width: 42px; height: 58px; }
  .slot.md { width: 54px; height: 76px; }
  .slot.lg { width: 68px; height: 96px; }
  .showdown { display: grid; gap: var(--s-2); padding-top: var(--s-2); border-top: 1px solid var(--line); }
  .srow { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); padding: var(--s-2) var(--s-3); border-radius: var(--r-md); background: var(--surface); }
  .srow.win { border: 1.5px solid var(--accent); background: color-mix(in srgb, var(--accent) 14%, var(--surface)); }
  .stxt { display: flex; flex-direction: column; min-width: 0; }
  .stxt span { color: var(--text-dim); font-size: 0.86rem; }
  .rev { display: flex; gap: 4px; flex: none; }
  .won { font-family: var(--font-display); font-weight: 800; color: var(--accent); font-variant-numeric: tabular-nums; flex: none; }
</style>
