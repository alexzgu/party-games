<script lang="ts">
  import PlayingCard from './PlayingCard.svelte';

  // Cards handed over, face down: they fly once from one place at the table to another, both given
  // from its middle in px (lib/cards/table.ts), and are gone. Put it in a positioned, centred box.
  let { from, to, n = 1 }: { from: { x: number; y: number }; to: { x: number; y: number }; n?: number } = $props();
</script>

<span class="flight" aria-hidden="true" style:--ax="{from.x}px" style:--ay="{from.y}px" style:--bx="{to.x}px" style:--by="{to.y}px">
  {#each Array.from({ length: Math.min(n, 3) }) as _, i (i)}<span style:--i={i}><PlayingCard size="sm" /></span>{/each}
</span>

<style>
  .flight { position: absolute; left: 50%; top: 50%; pointer-events: none; z-index: 2; }
  .flight > span { position: absolute; opacity: 0; animation: fly 620ms cubic-bezier(0.45, 0, 0.3, 1); animation-delay: calc(var(--i) * 80ms); }
  @keyframes fly {
    from { transform: translate(calc(var(--ax) - 50%), calc(var(--ay) - 50%)) rotate(-20deg); opacity: 0; }
    15%, 80% { opacity: 1; }
    to { transform: translate(calc(var(--bx) - 50%), calc(var(--by) - 50%)) rotate(20deg) scale(0.8); opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) { .flight { display: none; } }
</style>
