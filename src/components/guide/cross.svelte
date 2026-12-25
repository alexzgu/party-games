<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Hop as high as you can', note: 'Dodge the cars, ride the logs, mind the trains. Every row is a point.', art: crossStep },
    { title: 'Don’t hang about', note: 'The screen climbs with you, and everything speeds up the higher you get.', art: climbStep },
    { title: 'Bring a friend', note: 'Together adds both climbs; in Versus the higher duck wins. Share a phone or use one each.', art: twoStep },
  ];
</script>

{#snippet duck(color: string)}
  <circle r="9" cy="2" fill={color} />
  <rect x="-3" y="-16" width="6" height="7" rx="2" fill="var(--cross-beak)" />
  <circle r="6" cy="-6" fill={color} />
  <circle cx="-2.6" cy="-8" r="1.4" fill="var(--ink-black)" /><circle cx="2.6" cy="-8" r="1.4" fill="var(--ink-black)" />
{/snippet}

{#snippet crossStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <rect x="44" y="4" width="200" height="34" rx="6" fill="var(--cross-water)" /><rect x="44" y="40" width="200" height="16" fill="var(--cross-grass)" />
    <rect x="44" y="58" width="200" height="34" rx="6" fill="var(--cross-road)" /><rect x="44" y="94" width="200" height="16" rx="6" fill="var(--cross-grass)" />
    <rect class="log" x="96" y="10" width="86" height="22" rx="11" fill="var(--cross-log)" />
    <rect class="car" x="60" y="64" width="40" height="22" rx="6" fill="var(--team-8)" />
    <g class="hopper">{@render duck('var(--cross-duck-1)')}</g>
  </svg>
{/snippet}

{#snippet climbStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <rect x="80" y="4" width="120" height="24" rx="6" fill="var(--cross-road)" /><rect x="80" y="30" width="120" height="24" fill="var(--cross-grass)" />
    <rect x="80" y="56" width="120" height="24" fill="var(--cross-road)" /><rect x="80" y="82" width="120" height="24" rx="6" fill="var(--cross-grass)" />
    <rect class="rising" x="80" y="84" width="120" height="24" rx="6" fill="var(--scrim)" />
    <path d="M 62 96 V 20 M 54 30 L 62 18 L 70 30" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
    <g class="there">{@render duck('var(--cross-duck-1)')}</g>
  </svg>
{/snippet}

{#snippet twoStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <rect x="44" y="26" width="94" height="60" rx="8" fill="var(--cross-grass)" /><rect x="146" y="26" width="94" height="60" rx="8" fill="var(--cross-road)" />
    <g transform="translate(70 70)">{@render duck('var(--cross-duck-2)')}</g>
    <g class="helper">{@render duck('var(--cross-duck-1)')}</g>
    <g class="shover">{@render duck('var(--cross-duck-1)')}</g><g class="shoved">{@render duck('var(--cross-duck-2)')}</g>
    <text x="91" y="104" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)">Together</text>
    <text x="193" y="104" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)">Versus</text>
  </svg>
{/snippet}

<GuideSteps summary="Hop up through traffic, rivers and trains as high as you can, alone or with a friend." {steps} />

<style>
  .scene { width: 100%; height: 100%; max-width: 310px; display: block; font-family: var(--font-display); }
  .log { animation: drift 3.6s ease-in-out infinite alternate; }
  .car { animation: drive 3.6s linear infinite; }
  .hopper { transform: translate(140px, 102px); animation: hopper 3.6s steps(1) infinite; }
  .there { transform: translate(140px, 69px); animation: there 4s steps(1) infinite; }
  .rising { animation: rising 4s linear infinite; }
  .helper { transform: translate(112px, 48px); animation: helper 2.4s ease-in-out infinite; }
  .shover { transform: translate(172px, 60px) rotate(90deg); animation: shover 2.4s ease-in-out infinite; }
  .shoved { transform: translate(200px, 60px); animation: shoved 2.4s ease-in-out infinite; }
  @keyframes drift { from { transform: translateX(-14px); } to { transform: translateX(14px); } }
  @keyframes drive { from { transform: translateX(-14px); } 60%, to { transform: translateX(142px); } }
  @keyframes hopper { 0% { transform: translate(140px, 102px); } 55% { transform: translate(140px, 76px); } 68% { transform: translate(140px, 48px); } 82% { transform: translate(140px, 22px); } }
  @keyframes there { 0% { transform: translate(140px, 95px); } 25% { transform: translate(140px, 69px); } 50% { transform: translate(140px, 43px); } 75% { transform: translate(140px, 17px); } }
  @keyframes rising { from { transform: translateY(20px); } to { transform: translateY(-34px); } }
  @keyframes helper { 0%, 20% { transform: translate(112px, 70px); } 55%, 100% { transform: translate(112px, 48px); } }
  @keyframes shover { 0%, 25% { transform: translate(164px, 60px) rotate(90deg); } 45%, 100% { transform: translate(184px, 60px) rotate(90deg); } }
  @keyframes shoved { 0%, 38% { transform: translate(196px, 60px); } 50%, 100% { transform: translate(218px, 60px); } }
  @media (prefers-reduced-motion: reduce) { .scene * { animation: none; } }
</style>
