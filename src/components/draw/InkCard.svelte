<script lang="ts">
  import { paint, upTo, type Drawing } from '../../lib/ink';
  let { drawing, label = 'Fighter drawing', empty = 'Awaiting drawing', replay = false }: { drawing?: Drawing; label?: string; empty?: string; /** Draws itself, line by line, when it first shows. */ replay?: boolean } = $props();
  const REPLAY_MS = 1600;
  let played = false;
  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0);
  $effect(() => {
    if (!canvas || !width || !drawing) return;
    const el = canvas, d = drawing, pixels = Math.round(width * devicePixelRatio);
    if (!replay || played || matchMedia('(prefers-reduced-motion: reduce)').matches) { paint(el, d, pixels); return; }
    let start = 0;
    let frame = requestAnimationFrame(function next(t) {
      start ||= t;
      const share = Math.min(1, (t - start) / REPLAY_MS);
      paint(el, share < 1 ? upTo(d, share) : d, pixels);
      if (share < 1) frame = requestAnimationFrame(next);
      else played = true;
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

{#if drawing}
  <canvas bind:this={canvas} bind:clientWidth={width} aria-label={label}></canvas>
{:else}
  <div class="empty">{empty}</div>
{/if}

<style>
  canvas, .empty { display: block; width: 100%; aspect-ratio: 1; border-radius: var(--r-md); background: var(--ink-paper); }
  .empty { display: grid; place-items: center; color: var(--ink-black); text-align: center; padding: var(--s-2); }
</style>
