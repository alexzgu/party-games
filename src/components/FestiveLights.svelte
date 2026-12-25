<script lang="ts">
  // A string of small lights along the bottom edge of the main menu's header, glowing in turn.
  const COLORS = ['var(--c-bad)', 'var(--c-gold)', 'var(--c-good)', 'var(--c-trivia)'];
  const bulbs = Array.from({ length: 13 }, (_, i) => COLORS[i % COLORS.length]);
</script>

<div class="string" aria-hidden="true">
  {#each bulbs as color, i (i)}
    <span><i style:background={color} style:--c={color} style:animation-delay="{(i % 4) * -0.8}s"></i></span>
  {/each}
</div>

<style>
  .string { position: absolute; inset: auto 0 3px; display: flex; pointer-events: none; }
  /* Each stretch of wire sags to its bulb. */
  span { flex: 1; height: 7px; border-bottom: 1.5px solid var(--line-strong); border-radius: 0 0 50% 50%; display: flex; justify-content: center; }
  i { flex: none; width: 6px; height: 8px; margin-top: 5px; border-radius: 40% 40% 50% 50%; box-shadow: 0 0 7px var(--c); animation: twinkle 3.2s ease-in-out infinite; }
  @keyframes twinkle { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
  @media (prefers-reduced-motion: reduce) { i { animation: none; } }
</style>
