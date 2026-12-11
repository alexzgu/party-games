<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Telephone (default): pass the chain',
      note: 'Write a prompt, pass it to draw, then pass the drawing to describe.',
      art: chainStep,
    },
    {
      title: 'Draw what you are given',
      note: 'Sketch a handed-off line in Telephone, or a secret word in Draw & guess.',
      art: drawStep,
    },
    {
      title: 'Or play Draw & guess for points',
      note: 'In Draw & guess mode, friends race to type the word while strokes appear.',
      art: guessStep,
    },
  ];
</script>

{#snippet rocketSvg(animated: boolean)}
  <svg class="rocket-svg" class:live={animated} viewBox="0 0 86 72" aria-hidden="true">
    <!-- Stars -->
    <circle class="star st1" cx="16" cy="18" r="2" fill="var(--c-gold)" />
    <circle class="star st2" cx="72" cy="16" r="1.8" fill="var(--c-gold)" />
    <circle class="star st3" cx="68" cy="54" r="1.6" fill="var(--accent)" />

    <!-- Rocket body -->
    <path
      class="r-stroke r-body"
      pathLength="100"
      d="M 43 10 C 53 18 55 34 52 48 L 34 48 C 31 34 33 18 43 10 Z"
      fill="none"
      stroke="var(--text)"
      stroke-width="2.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <!-- Fins -->
    <path
      class="r-stroke r-fins"
      pathLength="100"
      d="M 33 38 L 22 49 L 34 48 M 53 38 L 64 49 L 52 48"
      fill="none"
      stroke="var(--accent)"
      stroke-width="2.4"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <!-- Porthole window -->
    <circle
      class="r-stroke r-win"
      pathLength="100"
      cx="43"
      cy="28"
      r="5.5"
      fill="none"
      stroke="var(--accent)"
      stroke-width="2.3"
    />
    <!-- Exhaust flame -->
    <path
      class="r-stroke r-flame"
      pathLength="100"
      d="M 38 51 Q 43 65 48 51"
      fill="none"
      stroke="var(--c-pass)"
      stroke-width="2.6"
      stroke-linecap="round"
    />
  </svg>
{/snippet}

{#snippet drawStep()}
  <div class="phone-wrap">
    <div class="phone-shell">
      <div class="phone-bar">
        <span class="secret-chip">Rocket</span>
      </div>
      <div class="phone-canvas">
        {@render rocketSvg(true)}
      </div>
    </div>
  </div>
{/snippet}

{#snippet guessStep()}
  <div class="guess-wrap">
    <div class="mini-canvas">
      {@render rocketSvg(false)}
    </div>
    <div class="chat-feed">
      <div class="pill wrong">Space?</div>
      <div class="pill right">
        <span>Rocket!</span>
        <span class="ok-dot">✓</span>
      </div>
    </div>
  </div>
{/snippet}

{#snippet chainStep()}
  <div class="chain-wrap">
    <div class="node n1">📝 Write</div>
    <span class="arrow a1">→</span>
    <div class="node n2">✏️ Draw</div>
    <span class="arrow a2">→</span>
    <div class="node n3">💬 Describe</div>
  </div>
{/snippet}

<GuideSteps summary="Pass prompts through Write → Draw → Describe chains in Telephone, or race in Draw & guess." {steps} />

<style>
  /* Step 1: Mini phone canvas drawing a rocket */
  .phone-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 10px 4px 36px;
    display: grid;
    place-items: center;
  }
  .phone-shell {
    width: 146px;
    height: 94px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 2px solid var(--line-strong);
    display: flex;
    flex-direction: column;
    align-items: center;
    overflow: hidden;
  }
  .phone-bar {
    width: 100%;
    padding: 3px 6px 2px;
    display: flex;
    justify-content: center;
    border-bottom: 1px solid var(--line);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  }
  .secret-chip {
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.15;
    color: var(--accent);
  }
  .phone-canvas {
    width: 86px;
    height: 68px;
    display: grid;
    place-items: center;
  }
  .rocket-svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .rocket-svg.live .r-stroke {
    stroke-dasharray: 100;
    stroke-dashoffset: 100;
    animation: sketchLine 3.6s ease-in-out infinite;
  }
  .rocket-svg.live .r-body { animation-delay: 0s; }
  .rocket-svg.live .r-fins { animation-delay: 0.45s; }
  .rocket-svg.live .r-win { animation-delay: 0.8s; }
  .rocket-svg.live .r-flame { animation-delay: 1.1s; }

  .rocket-svg.live .star {
    opacity: 0;
    animation: twinkle 3.6s ease-in-out infinite;
  }
  .rocket-svg.live .st2 { animation-delay: 0.2s; }
  .rocket-svg.live .st3 { animation-delay: 0.4s; }

  @keyframes sketchLine {
    0%, 8% { stroke-dashoffset: 100; }
    48%, 86% { stroke-dashoffset: 0; }
    96%, 100% { stroke-dashoffset: 100; }
  }
  @keyframes twinkle {
    0%, 40% { opacity: 0; }
    56%, 84% { opacity: 1; }
    96%, 100% { opacity: 0; }
  }

  /* Step 2: Chat guess pills beside drawing */
  .guess-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 2.5vw, 12px);
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .mini-canvas {
    width: clamp(64px, 20vw, 76px);
    height: 64px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    padding: 4px;
    flex: none;
  }
  .chat-feed {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 7px;
  }
  .pill {
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: var(--r-md) var(--r-md) var(--r-md) 4px;
    font-size: clamp(0.76rem, 2.6vw, 0.84rem);
    font-weight: 800;
    line-height: 1.2;
  }
  .pill.wrong {
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    color: var(--text-dim);
    animation: popFirst 3.2s var(--ease-spring) infinite;
  }
  .pill.right {
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    box-shadow: 0 0 12px color-mix(in srgb, var(--c-good) calc(28% * var(--glow)), transparent);
    animation: popSecond 3.2s var(--ease-spring) infinite;
  }
  .ok-dot {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--c-good);
    color: var(--on-accent);
    display: grid;
    place-items: center;
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }

  @keyframes popFirst {
    0%, 10% { opacity: 0; transform: translateY(5px) scale(0.88); }
    22%, 86% { opacity: 1; transform: translateY(0) scale(1); }
    96%, 100% { opacity: 0; transform: translateY(-2px) scale(0.95); }
  }
  @keyframes popSecond {
    0%, 34% { opacity: 0; transform: translateY(6px) scale(0.82); }
    48%, 86% { opacity: 1; transform: translateY(0) scale(1); }
    96%, 100% { opacity: 0; transform: translateY(-2px) scale(0.95); }
  }

  /* Step 3: Telephone relay chain */
  .chain-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    align-content: center;
    justify-content: center;
    gap: 5px 4px;
    padding: 6px 10px 6px 36px;
    font-family: var(--font-display);
  }
  .node {
    padding: 6px 8px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    color: var(--text);
    font-size: clamp(0.75rem, 2.5vw, 0.82rem);
    font-weight: 800;
    line-height: 1.1;
    white-space: nowrap;
    animation: relayPulse 3s ease-in-out infinite;
  }
  .n1 { animation-delay: 0s; }
  .n2 { animation-delay: 0.9s; }
  .n3 { animation-delay: 1.8s; }

  .arrow {
    color: var(--text-dim);
    font-size: 0.92rem;
    font-weight: 800;
    line-height: 1;
    animation: arrowGlow 3s ease-in-out infinite;
  }
  .a1 { animation-delay: 0.45s; }
  .a2 { animation-delay: 1.35s; }

  @keyframes relayPulse {
    0%, 62%, 100% {
      transform: scale(1);
      border-color: var(--line-strong);
      background: var(--bg-sunk);
      box-shadow: none;
    }
    20%, 36% {
      transform: translateY(-3px) scale(1.06);
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
      box-shadow: 0 0 12px color-mix(in srgb, var(--accent) calc(30% * var(--glow)), transparent);
    }
  }
  @keyframes arrowGlow {
    0%, 50%, 100% { color: var(--text-dim); transform: translateX(0); }
    25% { color: var(--accent); transform: translateX(2px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .rocket-svg.live .r-stroke, .rocket-svg.live .star,
    .pill.wrong, .pill.right, .node, .arrow {
      animation: none;
    }
    .rocket-svg.live .r-stroke { stroke-dashoffset: 0; }
    .rocket-svg.live .star, .pill.wrong, .pill.right { opacity: 1; transform: none; }
    .n2 {
      border-color: var(--accent);
      background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    }
  }
</style>
