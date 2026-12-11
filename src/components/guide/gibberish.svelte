<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Read the weird phrase aloud',
      note: 'Say it out loud smoothly — ignore the strange spelling.',
      art: stepRead,
    },
    {
      title: 'Say it fast, hear the real words',
      note: 'Speed blurs the syllables until the real answer clicks.',
      art: stepMorph,
    },
    {
      title: 'Shout the answer first',
      note: 'Whoever nails it first gets the point.',
      art: stepShout,
    },
  ];
</script>

{#snippet stepRead()}
  <div class="read-row">
    <div class="phrase-card">
      <span class="phrase">Eye Scream Cone</span>
    </div>
    <svg class="waves" viewBox="0 0 36 52" width="36" height="52" fill="none">
      <path class="w w1" d="M6 17 Q14 26 6 35" stroke-linecap="round" />
      <path class="w w2" d="M14 11 Q26 26 14 41" stroke-linecap="round" />
      <path class="w w3" d="M22 5 Q37 26 22 47" stroke-linecap="round" />
    </svg>
  </div>
{/snippet}

{#snippet stepMorph()}
  <div class="morph-stage">
    <span class="morph-pill weird">Eye Scream Cone</span>
    <span class="morph-arrow" aria-hidden="true">→</span>
    <span class="morph-pill real">Ice Cream Cone</span>
  </div>
{/snippet}

{#snippet stepShout()}
  <div class="win-row">
    <span class="spark s1">✦</span>
    <div class="win-pill">Ice Cream Cone ✓</div>
    <span class="score-badge">+1</span>
    <span class="spark s2">✦</span>
  </div>
{/snippet}

<GuideSteps summary="Read gibberish aloud fast until someone hears the real phrase." {steps} />

<style>
  .read-row {
    width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: 8px;
  }
  .phrase-card {
    min-width: 0; max-width: 100%;
    padding: 9px 12px; border-radius: var(--r-md);
    background: var(--bg-sunk); border: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--accent) calc(18% * var(--glow)), transparent);
    text-align: center;
  }
  .phrase {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.84rem, 3vw, 1rem); color: var(--text);
    line-height: 1.2;
  }
  .waves { flex: none; width: 28px; height: 42px; }
  .w { stroke: var(--accent); stroke-width: 2.6; animation: waveOut 1.8s ease-out infinite; }
  .w2 { animation-delay: 0.25s; }
  .w3 { animation-delay: 0.5s; }

  .morph-stage {
    position: relative; width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: grid; place-items: center;
  }
  .morph-pill {
    grid-area: 1 / 1; max-width: 100%;
    padding: 8px 14px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.84rem, 3vw, 1rem);
    line-height: 1.2; text-align: center;
  }
  .morph-pill.weird {
    background: var(--bg-sunk); border: 1.5px dashed var(--line-strong); color: var(--text-dim);
    animation: flipOut 3.6s ease-in-out infinite;
  }
  .morph-pill.real {
    background: color-mix(in srgb, var(--accent) 20%, var(--bg-sunk));
    border: 1.5px solid var(--accent); color: var(--text);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--accent) calc(28% * var(--glow)), transparent);
    animation: flipIn 3.6s ease-in-out infinite;
  }
  .morph-arrow { display: none; color: var(--accent); font-weight: 900; font-size: 1rem; }

  .win-row {
    position: relative; width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .win-pill {
    min-width: 0; max-width: 100%;
    padding: 7px 11px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-good); color: var(--c-good);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.8rem, 2.8vw, 0.94rem);
    line-height: 1.2; text-align: center;
    animation: cheer 2.8s var(--ease-out) infinite;
  }
  .score-badge {
    flex: none; width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center;
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.86rem;
    animation: scorePop 2.8s var(--ease-spring) infinite;
  }
  .spark {
    flex: none; color: var(--c-gold); font-size: 0.92rem; line-height: 1;
    animation: twinkle 2.8s ease-in-out infinite;
  }
  .s2 { animation-delay: 0.45s; }

  @keyframes waveOut {
    0% { opacity: 0.2; }
    35% { opacity: 1; }
    100% { opacity: 0.15; }
  }
  @keyframes flipOut {
    0%, 36% { opacity: 1; transform: translateY(0) scale(1); }
    46%, 88% { opacity: 0; transform: translateY(-10px) scale(0.92); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }
  @keyframes flipIn {
    0%, 40% { opacity: 0; transform: translateY(10px) scale(0.92); }
    52%, 86% { opacity: 1; transform: translateY(0) scale(1.03); }
    100% { opacity: 0; transform: translateY(10px) scale(0.92); }
  }
  @keyframes cheer {
    0%, 100% { transform: scale(1); }
    30%, 55% { transform: scale(1.04); }
  }
  @keyframes scorePop {
    0%, 15% { transform: scale(0.8); opacity: 0.7; }
    35%, 70% { transform: scale(1.1); opacity: 1; }
    100% { transform: scale(0.8); opacity: 0.7; }
  }
  @keyframes twinkle {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1.15); }
  }

  @media (prefers-reduced-motion: reduce) {
    .w, .morph-pill, .win-pill, .score-badge, .spark { animation: none; }
    .morph-stage { display: flex; align-items: center; justify-content: center; gap: 6px; flex-wrap: wrap; }
    .morph-pill { grid-area: auto; padding: 6px 11px; font-size: 0.84rem; opacity: 1; transform: none; }
    .morph-arrow { display: inline; }
  }
</style>
