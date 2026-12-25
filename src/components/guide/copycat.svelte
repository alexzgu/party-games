<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Tap the whole pattern', note: 'Start from the first tap. You saw it. Probably.', art: repeatStep },
    { title: 'Add one, pass it on', note: 'Any pad you like. The next player has one more to remember.', art: addStep },
    { title: 'Wrong pad? You’re out', note: 'Last one left wins. Solo: see how long you can go.', art: outStep },
  ];
  const XY = [[-20, -20], [20, -20], [-20, 20], [20, 20]];
</script>

{#snippet pads(cls: string)}
  {#each XY as [x, y], i (i)}
    <g transform="translate({x} {y})">
      <rect x="-18" y="-18" width="36" height="36" rx="9" fill="color-mix(in srgb, var(--pad-{i + 1}) 48%, var(--pad-ink))" />
      <rect class="{cls} l{i}" x="-18" y="-18" width="36" height="36" rx="9" fill="var(--pad-{i + 1})" stroke="var(--text)" stroke-width="2.5" />
    </g>
  {/each}
{/snippet}

{#snippet repeatStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <g transform="translate(140 56) scale(1.2)">{@render pads('pat')}</g>
  </svg>
{/snippet}

{#snippet addStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <g transform="translate(76 56)">{@render pads('add')}</g>
    <path d="M128 56H156M147 46l10 10-10 10" fill="none" stroke="var(--accent)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
    <g transform="translate(206 56)">{@render pads('off')}</g>
    <text x="206" y="63" text-anchor="middle" font-size="20" font-weight="800" fill="var(--text)" stroke="var(--bg)" stroke-width="5" paint-order="stroke">You!</text>
  </svg>
{/snippet}

{#snippet outStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <text x="84" y="66" text-anchor="middle" font-size="36">😵</text><text x="140" y="66" text-anchor="middle" font-size="36">😵</text>
    <g class="champ"><text x="196" y="66" text-anchor="middle" font-size="36">😎</text><text x="196" y="32" text-anchor="middle" font-size="22">👑</text></g>
    <path d="M66 82h36M122 82h36" stroke="var(--c-bad)" stroke-width="4" stroke-linecap="round" /><path d="M178 82h36" stroke="var(--c-good)" stroke-width="4" stroke-linecap="round" />
  </svg>
{/snippet}

<GuideSteps summary="Repeat the pattern, add a tap, pass the phone. Forget it and you’re out." {steps} />

<style>
  .scene { width: 100%; height: 100%; max-width: 310px; display: block; font-family: var(--font-display); }
  .pat, .add, .off { opacity: 0; }
  .pat { animation: glow 3.6s infinite backwards; }
  .pat.l1 { animation-delay: 0.6s; } .pat.l3 { animation-delay: 1.2s; } .pat.l2 { animation-delay: 1.8s; }
  .add.l2 { animation: glow 2.4s infinite; }
  .champ { animation: hop 1.2s ease-in-out infinite alternate; }
  @keyframes glow { 0%, 13% { opacity: 1; } 16%, 100% { opacity: 0; } }
  @keyframes hop { to { transform: translateY(-6px); } }
  @media (prefers-reduced-motion: reduce) { .scene * { animation: none; } .pat.l0, .add.l2 { opacity: 1; } }
</style>
