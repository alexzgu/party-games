<script lang="ts">
  import Sweet from '../../games/sweet/Sweet.svelte';
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    { title: 'Swap two neighbours', note: 'Swipe a sweet. Line up three alike and they pop.', art: swapStep },
    { title: 'Four or more is better', note: 'Arrows clear a line, sparklers blow up, a rainbow takes every sweet of one kind.', art: specialStep },
    { title: 'Beat the moves, the clock or a friend', note: 'In a Duel you take turns on one board. Make a special sweet to go again.', art: modeStep },
  ];
</script>

{#snippet swapStep()}
  <div class="art"><div class="row">
    <span class="gone"><Sweet kind={0} /></span><span class="gone"><Sweet kind={0} /></span>
    <span class="pair"><i class="up"><Sweet kind={0} /></i><i class="down"><Sweet kind={4} /></i></span>
  </div></div>
{/snippet}
{#snippet specialStep()}
  <div class="art"><div class="row"><span><Sweet kind={3} special="row" /></span><span class="pulse"><Sweet kind={5} special="burst" /></span><span><Sweet kind={0} special="rainbow" /></span></div></div>
{/snippet}
{#snippet modeStep()}
  <div class="art"><div class="row words"><b>25 moves</b><b>90 seconds</b><b>2 players</b></div></div>
{/snippet}

<GuideSteps summary="Swap sweets to line up three, set off chains, chase a high score or a friend." {steps} />

<style>
  .art { width: 100%; height: 100%; display: grid; place-items: center; }
  .row { display: flex; align-items: center; justify-content: center; gap: 8px; }
  .row > span { position: relative; width: 48px; height: 48px; }
  .pair i { position: absolute; inset: 0; }
  .up { transform: translateY(-14px); animation: up 3s infinite; }
  .down { opacity: 0; animation: down 3s infinite; }
  .gone { animation: gone 3s infinite; }
  .pulse { animation: pulse 1.2s ease-in-out infinite alternate; }
  .words b { padding: 10px 8px; border-radius: var(--r-md); background: var(--surface); font-family: var(--font-display); font-size: 0.95rem; }
  @keyframes up { 0%, 25% { transform: translateY(-48px); } 40%, 62% { transform: none; opacity: 1; } 72%, 100% { transform: scale(0); opacity: 0; } }
  @keyframes down { 0%, 25% { transform: none; opacity: 1; } 40%, 100% { transform: translateY(-48px); opacity: 1; } }
  @keyframes gone { 0%, 62% { transform: none; } 72%, 100% { transform: scale(0); } }
  @keyframes pulse { to { transform: scale(1.12); } }
  @media (prefers-reduced-motion: reduce) { .art * { animation: none !important; } }
</style>
