<script lang="ts">
  import SeatChip from '../../components/cards/SeatChip.svelte';
  import { shortNames } from '../../lib/room/names';
  import PlayingCard from '../../components/cards/PlayingCard.svelte';
  import type { Seat, View } from './view';

  // A player at the poker table: their stack, their bet in front of them, the dealer's button and
  // how they stand. On the big screen a showdown turns their cards over here, with what they made.
  let { v, p, size = 'md', away = false }: { v: View; p: Seat; size?: 'md' | 'lg'; away?: boolean } = $props();
  const short = $derived(size === 'lg' ? p.name : shortNames(v.players).get(p.pid));
  const row = $derived(size === 'lg' && v.phase === 'showdown' ? v.showdown?.rows.find((r) => r.pid === p.pid) : undefined);
  const note = $derived(row ? row.label : p.out ? 'Out' : p.watching ? 'Next hand' : p.allin ? 'All in!' : p.folded ? 'Folded' : v.turn === p.pid ? 'Thinking…' : '');
</script>

<SeatChip {size} pid={p.pid} name={p.name} {short} color={v.players.indexOf(p)} turn={v.turn === p.pid || !!row?.won} dim={!!(p.folded || p.out || p.watching)} {away} {note}>
  {#snippet extra()}
    <span class="money {size}">{#if row?.cards}<span class="shown">{#each row.cards as card (card)}<PlayingCard {card} size="sm" />{/each}</span>{/if}{#if p.dealer}<em aria-label="Dealer">D</em>{/if}<b>{p.chips}</b>{#if row?.won}<span class="bet">+{row.won}</span>{:else if p.bet && v.phase === 'bet'}{#key p.bet}<span class="bet">+{p.bet}<span class="vh"> bet</span></span>{/key}{/if}</span>
  {/snippet}
</SeatChip>

<style>
  .money { display: inline-flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 4px; font: 800 0.95rem/1.2 var(--font-display); font-variant-numeric: tabular-nums; }
  .shown { display: flex; gap: 4px; --card-w-sm: 38px; }
  .lg { font-size: 1.3rem; gap: 8px; }
  em { display: inline-grid; place-items: center; width: 1.45em; height: 1.45em; border-radius: 50%; background: var(--card-face); color: var(--card-black); font-style: normal; font-size: 0.78em; }
  .bet { padding: 0 7px; border-radius: var(--r-pill); background: var(--felt-turn); color: var(--card-black); font-size: 0.85em; animation: bet 300ms var(--ease-spring); }
  @keyframes bet { from { transform: translateY(-14px) scale(0.6); opacity: 0; } }
  .vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @media (prefers-reduced-motion: reduce) { .bet { animation: none; } }
</style>
