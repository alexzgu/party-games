<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Judge reads the prompt',
      note: 'One player judges each round while everyone else fills the blank.',
      art: stepPrompt,
    },
    {
      title: 'Play your funniest card face down',
      note: 'Pick a card from your hand — nobody sees who played what.',
      art: stepPlay,
    },
    {
      title: 'Judge crowns the round winner',
      note: 'The judge reveals all plays and picks their favorite for the point.',
      art: stepCrown,
    },
  ];
</script>

{#snippet stepPrompt()}
  <div class="prompt-wrap">
    <div class="black-card">
      <span class="judge-chip">JUDGE</span>
      <p class="prompt-copy">My RA wrote me up for <span class="blank">___</span></p>
    </div>
  </div>
{/snippet}

{#snippet stepPlay()}
  <svg class="hand-svg" viewBox="0 0 280 112" aria-hidden="true">
    <!-- Center face-down drop slot -->
    <g class="drop-slot">
      <rect x="112" y="10" width="76" height="40" rx="8" fill="var(--bg-sunk)" stroke="var(--accent)" stroke-width="1.6" stroke-dasharray="4 3" />
      <text x="150" y="34" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-dim)">FACE DOWN</text>
    </g>

    <!-- Left answer card in hand -->
    <g transform="translate(56, 62) rotate(-8 34 22)">
      <rect width="68" height="44" rx="8" fill="var(--surface)" stroke="var(--line-strong)" stroke-width="1.6" />
      <text x="34" y="20" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text-dim)">3 raccoons</text>
      <text x="34" y="33" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text-dim)">in a coat</text>
    </g>

    <!-- Right answer card in hand -->
    <g transform="translate(176, 62) rotate(8 34 22)">
      <rect width="68" height="44" rx="8" fill="var(--surface)" stroke="var(--line-strong)" stroke-width="1.6" />
      <text x="34" y="20" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text-dim)">Questionable</text>
      <text x="34" y="33" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text-dim)">gas sushi</text>
    </g>

    <!-- Middle card sliding upward into center -->
    <g class="play-card">
      <rect x="114" y="58" width="72" height="44" rx="8" fill="var(--surface)" stroke="var(--accent)" stroke-width="2" />
      <text x="150" y="77" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text)">A giant</text>
      <text x="150" y="90" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text)">rice cooker</text>
    </g>
  </svg>
{/snippet}

{#snippet stepCrown()}
  <div class="crown-scene">
    <span class="star st1">✦</span>
    <div class="win-card">
      <span class="crown-pill">👑 Point!</span>
      <span class="win-text">A giant rice cooker</span>
    </div>
    <span class="star st2">✦</span>
  </div>
{/snippet}

<GuideSteps summary="Play your funniest answer card face down and win the judge's pick." {steps} />

<style>
  /* Step 1: Prompt card with pulsing blank */
  .prompt-wrap {
    width: 100%; height: 100%; padding: 8px 14px 8px 36px;
    display: grid; place-items: center;
  }
  .black-card {
    width: min(238px, 100%); padding: 9px 13px; border-radius: var(--r-sm);
    background: var(--accent); color: var(--on-accent);
    display: flex; flex-direction: column; gap: 4px;
    box-shadow: 0 6px 18px color-mix(in srgb, var(--accent) calc(30% * var(--glow)), transparent);
  }
  .judge-chip {
    align-self: flex-start;
    padding: 1px 8px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--on-accent) 18%, transparent);
    color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem;
    letter-spacing: 0.06em; line-height: 1.2;
  }
  .prompt-copy {
    margin: 0; font-family: var(--font-display); font-weight: 800; font-size: 0.9rem;
    line-height: 1.3; color: var(--on-accent);
  }
  .blank {
    display: inline-block; padding: 0 8px; border-radius: 6px;
    background: var(--bg-sunk); color: var(--accent);
    font-weight: 900; letter-spacing: 0.06em;
    animation: blankPulse 2.2s ease-in-out infinite;
  }

  /* Step 2: Mini hand of 3 cards, middle slides upward */
  .hand-svg {
    width: 100%; height: 100%; max-width: 300px; display: block;
    font-family: var(--font-display);
  }
  .play-card {
    transform-box: fill-box;
    transform-origin: center;
    animation: slideCardUp 3.2s var(--ease-out) infinite;
  }
  .drop-slot {
    animation: slotGlow 3.2s ease-in-out infinite;
  }

  /* Step 3: Revealed winning card glowing gold */
  .crown-scene {
    width: 100%; height: 100%; padding: 14px 10px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: 6px;
  }
  .win-card {
    position: relative; min-width: 0; max-width: 100%;
    padding: 14px 14px 10px; border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--c-gold) 14%, var(--bg-sunk));
    border: 2px solid var(--c-gold); text-align: center;
    box-shadow: 0 0 18px color-mix(in srgb, var(--c-gold) calc(38% * var(--glow)), transparent);
    animation: cardShine 2.8s ease-in-out infinite;
  }
  .crown-pill {
    position: absolute; top: -13px; right: 10px;
    padding: 2px 10px; border-radius: var(--r-pill);
    background: var(--c-gold); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1.2;
    white-space: nowrap;
    animation: crownBounce 2.8s var(--ease-spring) infinite;
  }
  .win-text {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.82rem, 2.8vw, 0.94rem);
    color: var(--text); line-height: 1.2;
  }
  .star {
    flex: none; color: var(--c-gold); font-size: 0.96rem; line-height: 1;
    animation: starTwinkle 2.8s ease-in-out infinite;
  }
  .st2 { animation-delay: 0.45s; }

  @keyframes blankPulse {
    0%, 100% { transform: scale(1); opacity: 0.88; }
    50% { transform: scale(1.08); opacity: 1; }
  }
  @keyframes slideCardUp {
    0%, 16% { transform: translateY(0) scale(1); opacity: 1; }
    46%, 72% { transform: translateY(-48px) scale(1.03); opacity: 1; }
    84%, 92% { transform: translateY(-48px) scale(0.95); opacity: 0; }
    100% { transform: translateY(0) scale(1); opacity: 1; }
  }
  @keyframes slotGlow {
    0%, 38% { opacity: 0.7; }
    48%, 74% { opacity: 1; }
    100% { opacity: 0.7; }
  }
  @keyframes cardShine {
    0%, 100% {
      transform: translateY(0);
      box-shadow: 0 0 12px color-mix(in srgb, var(--c-gold) calc(24% * var(--glow)), transparent);
    }
    50% {
      transform: translateY(-3px);
      box-shadow: 0 0 22px color-mix(in srgb, var(--c-gold) calc(46% * var(--glow)), transparent);
    }
  }
  @keyframes crownBounce {
    0%, 100% { transform: scale(1) rotate(0deg); }
    40% { transform: scale(1.1) rotate(-3deg); }
    65% { transform: scale(1) rotate(0deg); }
  }
  @keyframes starTwinkle {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1.2); }
  }

  @media (prefers-reduced-motion: reduce) {
    .blank, .play-card, .drop-slot, .win-card, .crown-pill, .star { animation: none; }
    .play-card { transform: translateY(-24px); }
    .drop-slot { opacity: 1; }
  }
</style>
