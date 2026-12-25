<script lang="ts">
  import { haptic } from '../lib/haptics';

  // Who won a pass-the-phone game: the trophy drops in and lands with a thump, rays turn behind it,
  // then the name. `color`: the winner's. Lying on its side the phone puts the trophy beside the name.
  let { name, line, color }: { name: string; line: string; color: string } = $props();
  const spot = (deg: number) => `${(50 * Math.sin((deg * Math.PI) / 180)).toFixed(1)} ${(-50 * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  const RAYS = Array.from({ length: 12 }, (_, i) => `M0 0L${spot(i * 30 - 6)}L${spot(i * 30 + 6)}Z`).join('');
</script>

<div class="champ" class:long={name.length > 14} style:--c={color}>
  <span class="trophy" aria-hidden="true"><svg class="rays" viewBox="-50 -50 100 100"><path d={RAYS} /></svg><b onanimationend={() => haptic.light()}>🏆</b></span>
  <p class="name">{name}</p>
  <p class="line">{line}</p>
</div>

<style>
  .champ { display: flex; flex-direction: column; align-items: center; text-align: center; gap: var(--s-2); padding: var(--s-4) 0 var(--s-3); }
  .trophy { position: relative; isolation: isolate; display: grid; place-items: center; font-size: 5rem; line-height: 1; }
  .trophy b { font-weight: 400; animation: land 620ms cubic-bezier(0.3, 0, 0.3, 1) both; }
  .rays {
    position: absolute; z-index: -1; width: 3.4em; aspect-ratio: 1; opacity: calc(0.4 * var(--glow));
    fill: var(--c-gold);
    mask-image: radial-gradient(closest-side, black 30%, transparent);
    animation: rays-in 500ms 380ms var(--ease-out) backwards, turn 24s linear infinite;
  }
  .name { font: 800 clamp(2.6rem, calc(15vw * var(--text-scale)), 4.5rem) / 1.02 var(--font-display); color: var(--c); letter-spacing: -0.03em; overflow-wrap: anywhere; animation: pop-in var(--dur-slow) 420ms var(--ease-spring) both; }
  .long .name { font-size: clamp(1.9rem, calc(10vw * var(--text-scale)), 3.2rem); }
  .line { color: var(--text-dim); font-size: 1.05rem; animation: fade-in var(--dur) 640ms ease-out both; }
  @keyframes land {
    0% { opacity: 0; transform: translateY(-140%) rotate(-14deg); }
    55% { opacity: 1; transform: none; }
    66% { transform: scale(1.16, 0.84) translateY(8%); }
    82% { transform: scale(0.96, 1.05) translateY(-5%); }
    100% { transform: none; }
  }
  @keyframes rays-in { from { opacity: 0; scale: 0.3; } }
  @keyframes turn { to { rotate: 360deg; } }
  @media (prefers-reduced-motion: reduce) { .trophy b, .rays, .name, .line { animation: none; } }
  @media (orientation: landscape) and (max-height: 500px) {
    .champ { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--s-3); row-gap: var(--s-1); align-items: center; text-align: left; padding: 0; }
    .trophy { grid-row: 1 / 3; font-size: 3.2rem; }
    .rays { display: none; } /* they would be cut square by the column's edge */
    .name, .long .name { font-size: clamp(1.7rem, calc(6vw * var(--text-scale)), 3rem); }
    .line { font-size: 1rem; }
  }
</style>
