<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Picture reveals step by step',
      note: 'Your chosen style (tiles, blur, or zoom) clears over 5 stages.',
      art: sharpenStep,
    },
    {
      title: 'Shout or type your guess',
      note: 'Play on one shared screen or send guesses straight from your phone.',
      art: guessStep,
    },
    {
      title: 'Guess earlier for more points',
      note: 'In own-phones mode, earlier stages score 500 → 100 pts (+50 first-solve bonus).',
      art: pointsStep,
    },
  ];
</script>

{#snippet lighthouseArt()}
  <svg class="art-svg" viewBox="0 0 120 90" aria-hidden="true">
    <!-- Sky -->
    <rect width="120" height="90" fill="var(--bg-sunk)" />
    <!-- Moon -->
    <circle cx="24" cy="22" r="9" fill="var(--c-gold)" />
    <!-- Beacon beam -->
    <polygon class="beam" points="78,24 120,10 120,38" fill="var(--c-gold)" opacity="0.32" />
    <!-- Distant mountain silhouette -->
    <path d="M0 64 L26 40 L52 60 L74 46 L120 64 L120 90 L0 90 Z" fill="var(--surface)" />
    <!-- Rocky cliff -->
    <path d="M56 70 Q76 54 98 68 L120 72 L120 90 L50 90 Z" fill="var(--line-strong)" />
    <!-- Lighthouse tower -->
    <polygon points="71,62 74,28 82,28 85,62" fill="var(--text)" />
    <!-- Accent stripes -->
    <polygon points="72.6,46 83.4,46 84.1,53 71.9,53" fill="var(--accent)" />
    <polygon points="73.6,34 82.4,34 82.9,39 73.1,39" fill="var(--accent)" />
    <!-- Lantern room & cap -->
    <rect x="74" y="21" width="8" height="7" rx="1" fill="var(--c-gold)" />
    <polygon points="72,21 78,15 84,21" fill="var(--accent)" />
    <!-- Water & wave lines -->
    <rect class="water" x="0" y="70" width="120" height="20" />
    <path d="M8 77 Q18 74 28 77 T48 77 M66 83 Q78 80 90 83 T112 83" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" opacity="0.7" />
  </svg>
{/snippet}

{#snippet sharpenStep()}
  <div class="sharpen-wrap">
    <div class="frame">
      <div class="pic-layer">
        {@render lighthouseArt()}
      </div>
      <div class="tiles">
        <span class="tile t1"></span>
        <span class="tile t2"></span>
        <span class="tile t3"></span>
        <span class="tile t4"></span>
        <span class="tile t5"></span>
        <span class="tile t6"></span>
      </div>
    </div>
    <div class="stage-dots">
      <span class="sdot d1">1</span>
      <span class="sdot d2">3</span>
      <span class="sdot d3">5</span>
    </div>
  </div>
{/snippet}

{#snippet guessStep()}
  <div class="guess-wrap">
    <div class="mini-frame">
      {@render lighthouseArt()}
    </div>
    <div class="phone-bubble">
      <div class="bubble">
        <span class="guess-text">Lighthouse!</span>
        <span class="check">✓</span>
      </div>
      <span class="sub-hint">Phone guess</span>
    </div>
  </div>
{/snippet}

{#snippet pointsStep()}
  <div class="tiers">
    <div class="tier best">
      <span class="stage-name">Stage 1 ·</span>
      <span class="pts">+500</span>
    </div>
    <div class="tier mid">
      <span class="stage-name">Stage 2 ·</span>
      <span class="pts">+400</span>
    </div>
    <div class="tier low">
      <span class="stage-name">Stage 3 ·</span>
      <span class="pts">+300</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Guess the hidden picture as it clears across five stages — earlier solves score more on phones." {steps} />

<style>
  /* Step 1: Picture reveals step by step (tiles style) */
  .sharpen-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 10px 4px 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 2.5vw, 12px);
  }
  .frame {
    position: relative;
    width: 112px;
    height: 84px;
    border-radius: var(--r-sm);
    overflow: hidden;
    border: 1.8px solid var(--line-strong);
    background: var(--bg-sunk);
  }
  .art-svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .water {
    fill: color-mix(in srgb, var(--accent) 24%, var(--bg-sunk));
  }
  .pic-layer {
    width: 100%;
    height: 100%;
  }
  .tiles {
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(2, 1fr);
    gap: 2px;
    padding: 2px;
  }
  .tile {
    border-radius: 3px;
    background: color-mix(in srgb, var(--surface) 88%, var(--accent));
    border: 1px solid var(--line-strong);
  }
  .t1, .t4, .t6 { animation: tileEarly 4.2s ease-in-out infinite; }
  .t2, .t3, .t5 { animation: tileLate 4.2s ease-in-out infinite; }

  .stage-dots {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-family: var(--font-display);
  }
  .sdot {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }
  .d1 { animation: dot1 4.2s ease-in-out infinite; }
  .d2 { animation: dot2 4.2s ease-in-out infinite; }
  .d3 { animation: dot3 4.2s ease-in-out infinite; }

  @keyframes tileEarly {
    0%, 22% { opacity: 0.96; transform: scale(1); }
    38%, 90% { opacity: 0; transform: scale(0.75); }
    100% { opacity: 0.96; transform: scale(1); }
  }
  @keyframes tileLate {
    0%, 48% { opacity: 0.96; transform: scale(1); }
    66%, 90% { opacity: 0; transform: scale(0.75); }
    100% { opacity: 0.96; transform: scale(1); }
  }
  @keyframes dot1 {
    0%, 30% { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    36%, 100% { background: var(--bg-sunk); border-color: var(--line-strong); color: var(--text-dim); }
  }
  @keyframes dot2 {
    0%, 32% { background: var(--bg-sunk); border-color: var(--line-strong); color: var(--text-dim); }
    38%, 62% { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    68%, 100% { background: var(--bg-sunk); border-color: var(--line-strong); color: var(--text-dim); }
  }
  @keyframes dot3 {
    0%, 64% { background: var(--bg-sunk); border-color: var(--line-strong); color: var(--text-dim); }
    70%, 92% { background: var(--c-good); border-color: var(--c-good); color: var(--on-accent); }
    100% { background: var(--bg-sunk); border-color: var(--line-strong); color: var(--text-dim); }
  }

  /* Step 2: Guess bubble */
  .guess-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 10px 4px 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 2.5vw, 12px);
    font-family: var(--font-display);
  }
  .mini-frame {
    width: clamp(68px, 22vw, 84px);
    aspect-ratio: 4 / 3;
    border-radius: var(--r-sm);
    overflow: hidden;
    border: 1.6px solid var(--line-strong);
    flex: none;
  }
  .phone-bubble {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }
  .bubble {
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: var(--r-md) var(--r-md) var(--r-md) 4px;
    background: color-mix(in srgb, var(--c-good) 16%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    font-size: clamp(0.78rem, 2.7vw, 0.88rem);
    font-weight: 800;
    line-height: 1.2;
    animation: popGuess 2.8s var(--ease-spring) infinite;
  }
  .check {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--c-good);
    color: var(--on-accent);
    display: grid;
    place-items: center;
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }
  .sub-hint {
    color: var(--text-dim);
    font-size: 0.8rem;
    font-weight: 600;
    padding-left: 4px;
  }

  @keyframes popGuess {
    0%, 14% { transform: scale(0.84) translateY(4px); opacity: 0.45; }
    30%, 82% { transform: scale(1) translateY(0); opacity: 1; }
    94%, 100% { transform: scale(0.84) translateY(4px); opacity: 0.45; }
  }

  /* Step 3: Tiered score pills */
  .tiers {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 4px 12px 4px 36px;
    font-family: var(--font-display);
  }
  .tier {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 3px 12px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line);
    color: var(--text-dim);
    font-size: 0.82rem;
    font-weight: 800;
    line-height: 1.2;
  }
  .tier.best {
    width: min(176px, 100%);
    background: color-mix(in srgb, var(--accent) 20%, var(--bg-sunk));
    border-color: var(--accent);
    color: var(--text);
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(32% * var(--glow)), transparent);
    animation: tierGlow 2.4s ease-in-out infinite;
  }
  .tier.best .pts { color: var(--c-gold); }
  .tier.mid { width: min(158px, 100%); border-color: var(--line-strong); color: var(--text); }
  .tier.low { width: min(140px, 100%); }

  @keyframes tierGlow {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.05); }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile, .sdot, .bubble, .tier.best {
      animation: none;
    }
    .t1, .t4, .t6 { opacity: 0; }
    .t2, .t3, .t5 { opacity: 0.7; }
    .d2 { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
    .bubble { opacity: 1; transform: none; }
  }
</style>
