<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Take an end each', note: 'Phone flat between you. Alone? The bot takes the far end.', art: endsStep },
    { title: 'Slide to hit', note: 'Your paddle follows your finger. Every hit makes the ball faster.', art: slideStep },
    { title: 'Aim with the edge', note: 'Hit it off centre for a sharp angle. First to 7 wins.', art: edgeStep },
  ];
</script>

{#snippet table()}<rect x="60" y="6" width="160" height="100" rx="8" fill="var(--pong-table)" /><path d="M140 8V104" stroke="var(--pong-line)" stroke-opacity="0.4" stroke-width="2" stroke-dasharray="5 5" />{/snippet}

{#snippet endsStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">{@render table()}
    <rect x="68" y="38" width="7" height="36" rx="3.5" fill="var(--pong-1)" /><rect x="205" y="38" width="7" height="36" rx="3.5" fill="var(--pong-2)" />
    <text x="30" y="66" text-anchor="middle" font-size="30">😤</text><text x="250" y="66" text-anchor="middle" font-size="30">😎</text>
    <circle class="across" r="5" cy="56" fill="var(--pong-ball)" />
  </svg>
{/snippet}
{#snippet slideStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">{@render table()}
    <g class="slide"><rect x="68" y="38" width="7" height="36" rx="3.5" fill="var(--pong-1)" /><text x="80" y="66" font-size="24">👈</text></g>
  </svg>
{/snippet}
{#snippet edgeStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">{@render table()}
    <rect x="68" y="50" width="7" height="40" rx="3.5" fill="var(--pong-1)" />
    <path d="M200 56 82 54 190 14" fill="none" stroke="var(--pong-ball)" stroke-width="2.5" stroke-dasharray="4 6" />
    <circle class="angle" r="5" fill="var(--pong-ball)" />
  </svg>
{/snippet}

<GuideSteps summary="Two paddles, one ball, first to 7. Play a friend or the bot." {steps} />

<style>
  .scene { width: 100%; height: 100%; max-width: 310px; display: block; }
  .across { transform: translateX(140px); animation: across 1.6s linear infinite alternate; }
  .slide { animation: slide 1.8s ease-in-out infinite alternate; }
  .angle { transform: translate(82px, 54px); animation: angle 2s linear infinite; }
  @keyframes across { from { transform: translateX(81px); } to { transform: translateX(199px); } }
  @keyframes slide { from { transform: translateY(-26px); } to { transform: translateY(26px); } }
  @keyframes angle { 0% { transform: translate(200px, 56px); } 50% { transform: translate(82px, 54px); } 100% { transform: translate(190px, 14px); } }
  @media (prefers-reduced-motion: reduce) { .scene * { animation: none; } }
</style>
