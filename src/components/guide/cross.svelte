<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Hop across the road and river', note: 'Dodge the cars and ride the logs with the arrows under the board.', art: crossStep },
    { title: 'Turn round and go back', note: 'Each side you reach is a crossing, and traffic speeds up every time.', art: backStep },
    { title: 'Team up or shove', note: 'Together: help a squashed friend up. Versus: first to five crossings.', art: twoStep },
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

{#snippet backStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <rect x="60" y="6" width="160" height="22" rx="6" fill="var(--cross-grass)" /><rect x="60" y="30" width="160" height="52" fill="var(--cross-road)" />
    <rect x="60" y="84" width="160" height="22" rx="6" fill="var(--cross-grass)" />
    <path d="M 168 88 V 24" stroke="var(--text)" stroke-width="2.5" stroke-dasharray="5 5" /><path d="M 196 24 V 88" stroke="var(--accent)" stroke-width="2.5" stroke-dasharray="5 5" />
    <g class="there">{@render duck('var(--cross-duck-1)')}</g>
    <text x="182" y="61" text-anchor="middle" font-size="16" font-weight="800" fill="var(--ink-paper)">+1</text>
  </svg>
{/snippet}

{#snippet twoStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <rect x="44" y="26" width="94" height="60" rx="8" fill="var(--cross-grass)" /><rect x="146" y="26" width="94" height="60" rx="8" fill="var(--cross-road)" />
    <g transform="translate(72 62) scale(1.25 0.7)">{@render duck('var(--cross-duck-2)')}</g>
    <g class="helper">{@render duck('var(--cross-duck-1)')}</g>
    <g class="shover">{@render duck('var(--cross-duck-1)')}</g><g class="shoved">{@render duck('var(--cross-duck-2)')}</g>
    <text x="91" y="104" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)">Together</text>
    <text x="193" y="104" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)">Versus</text>
  </svg>
{/snippet}

<GuideSteps summary="Hop across the road and river, turn round, and do it again, alone or with a friend." {steps} />

<style>
  .scene { width: 100%; height: 100%; max-width: 310px; display: block; font-family: var(--font-display); }
  .log { animation: drift 3.6s ease-in-out infinite alternate; }
  .car { animation: drive 3.6s linear infinite; }
  .hopper { transform: translate(140px, 102px); animation: hopper 3.6s steps(1) infinite; }
  .there { transform: translate(168px, 95px); animation: there 4s steps(1) infinite; }
  .helper { transform: translate(116px, 60px); animation: helper 2.4s ease-in-out infinite; }
  .shover { transform: translate(172px, 60px) rotate(90deg); animation: shover 2.4s ease-in-out infinite; }
  .shoved { transform: translate(200px, 60px); animation: shoved 2.4s ease-in-out infinite; }
  @keyframes drift { from { transform: translateX(-14px); } to { transform: translateX(14px); } }
  @keyframes drive { from { transform: translateX(-14px); } 60%, to { transform: translateX(142px); } }
  @keyframes hopper { 0% { transform: translate(140px, 102px); } 55% { transform: translate(140px, 76px); } 68% { transform: translate(140px, 48px); } 82% { transform: translate(140px, 22px); } }
  @keyframes there { 0% { transform: translate(168px, 95px); } 20% { transform: translate(168px, 56px); } 40% { transform: translate(168px, 20px); } 60% { transform: translate(196px, 17px) rotate(180deg); } 75% { transform: translate(196px, 56px) rotate(180deg); } 90% { transform: translate(196px, 92px) rotate(180deg); } }
  @keyframes helper { 0%, 20% { transform: translate(120px, 60px); } 55%, 100% { transform: translate(100px, 60px); } }
  @keyframes shover { 0%, 25% { transform: translate(164px, 60px) rotate(90deg); } 45%, 100% { transform: translate(184px, 60px) rotate(90deg); } }
  @keyframes shoved { 0%, 38% { transform: translate(196px, 60px); } 50%, 100% { transform: translate(218px, 60px); } }
  @media (prefers-reduced-motion: reduce) { .scene * { animation: none; } }
</style>
