<script lang="ts">
  import type { Season } from '../lib/festive';

  // Light holiday decoration behind the main menu: slow snow, or gold flecks at New Year. Never
  // over the text or the buttons, never taking a tap, and still when motion is reduced.
  let { season }: { season: Season } = $props();
  // Spread evenly with a little chance, so they never bunch up; each starts part-way down.
  const flakes = Array.from({ length: 18 }, (_, i) => ({
    x: ((i + Math.random()) / 18) * 100,
    y: Math.random() * 100,
    size: 3 + Math.random() * 5,
    dur: 14 + Math.random() * 14,
    drift: (Math.random() - 0.5) * 60,
  }));
</script>

<div class="sky {season}" aria-hidden="true">
  {#each flakes as f, i (i)}
    <i style:left="{f.x}%" style:--y="{f.y}vh" style:width="{f.size}px" style:height="{f.size}px"
      style:animation-duration="{f.dur}s" style:animation-delay="{(-f.y / 100) * f.dur}s" style:--drift="{f.drift}px"></i>
  {/each}
</div>

<style>
  .sky { position: fixed; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; }
  i { position: absolute; top: -10px; border-radius: 50%; background: var(--c-snow); opacity: 0.55; animation: snow linear infinite; }
  .newyear i { border-radius: 2px; background: var(--c-gold); }
  .newyear i:nth-child(3n) { background: var(--c-dial); }
  .newyear i:nth-child(3n + 1) { background: var(--c-taboo); }
  @keyframes snow {
    from { transform: translate(0, 0) rotate(0); }
    50% { transform: translate(var(--drift), 51vh) rotate(180deg); }
    to { transform: translate(0, 102vh) rotate(360deg); }
  }
  @media (prefers-reduced-motion: reduce) { i { animation: none; transform: translateY(var(--y)); } }
</style>
