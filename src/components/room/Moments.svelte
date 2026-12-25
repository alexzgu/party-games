<script lang="ts">
  import { untrack } from 'svelte';
  import { haptic } from '../../lib/haptics';
  import { marksFor, type Mine } from '../../lib/room/moments';
  import { sfx } from '../../lib/sound';

  // On a player's own phone, over the game and never in the way of a tap: a buzz when it is their
  // turn, a stamp when their move goes in, their points as they win them. The screen itself says
  // all of it in words, so this is hidden from screen readers.
  let { mine, said = 'Locked in', after = 450 }: { mine: Mine | null; /** The stamp for a move that is in. */ said?: string;
    /** How long the reveal takes to land (ms), so the points are read as what it brought. */ after?: number } = $props();

  let stamp = $state(0);
  let points = $state<{ n: number; key: number } | null>(null);
  let before: Mine | null = null;

  $effect(() => {
    const now = mine;
    untrack(() => {
      const { turn, sent, won } = marksFor(before, now);
      before = now;
      if (turn) haptic.correct();
      if (sent) { haptic.light(); stamp++; }
      if (won) {
        const key = Date.now();
        setTimeout(() => { points = { n: won, key }; haptic.correct(); sfx.correct(); }, after);
      }
    });
  });
</script>

{#key stamp}{#if stamp}<div class="stamp" aria-hidden="true"><span>✓ {said}</span></div>{/if}{/key}
{#key points?.key}{#if points}<div class="points" aria-hidden="true"><span>+{points.n.toLocaleString()}</span></div>{/if}{/key}

<style>
  div { position: fixed; inset: 0; z-index: var(--z-float); display: grid; place-items: center; pointer-events: none; }
  span { font-family: var(--font-display); font-weight: 800; opacity: 0; }
  .stamp { place-items: end center; padding-bottom: calc(var(--safe-bottom) + 14vh); }
  .stamp span {
    padding: var(--s-2) var(--s-4); border: 3px solid var(--c-good); border-radius: var(--r-md); color: var(--c-good);
    background: color-mix(in srgb, var(--bg) 88%, transparent); font-size: 1.3rem; animation: stamp 1.1s var(--ease-out);
  }
  .points span {
    color: var(--c-gold); font-size: clamp(3rem, 18vw, 5.5rem); animation: rise 1.5s var(--ease-out);
    text-shadow: 0 3px 0 color-mix(in srgb, var(--c-gold) 45%, black), 0 8px 26px var(--bg);
  }
  @keyframes stamp {
    0% { opacity: 0; transform: rotate(-7deg) scale(1.9); }
    18%, 72% { opacity: 1; transform: rotate(-4deg) scale(1); }
    100% { opacity: 0; transform: rotate(-4deg) scale(0.96); }
  }
  @keyframes rise {
    0% { opacity: 0; transform: translateY(30px) scale(0.6); }
    22% { opacity: 1; transform: scale(1.12); }
    34%, 70% { opacity: 1; transform: none; }
    100% { opacity: 0; transform: translateY(-70px); }
  }
  @media (prefers-reduced-motion: reduce) {
    .stamp span, .points span { animation: still 1.3s linear; }
    @keyframes still { 0%, 80% { opacity: 1; } 100% { opacity: 0; } }
  }
</style>
