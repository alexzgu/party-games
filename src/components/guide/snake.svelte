<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Swipe or tap arrows to steer',
      note: 'Guide your snake smoothly across the grid using swipes or the D-pad.',
      art: steerStep,
    },
    {
      title: 'Eat apples to grow & score',
      note: 'Red apples give +1 and grow your tail; timed golden apples award +3.',
      art: appleStep,
    },
    {
      title: 'Avoid your tail (and walls!)',
      note: 'A crash ends the run. For two: share the apples, or make the other crash first.',
      art: edgeStep,
    },
  ];
</script>

{#snippet steerStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <!-- Crisp mini grid (clear of top-left badge) -->
    <rect
      x="44"
      y="16"
      width="114"
      height="80"
      rx="9"
      fill="var(--bg-sunk)"
      stroke="var(--line-strong)"
      stroke-width="1.5"
    />
    <!-- Subtle grid lines -->
    <path
      d="M 63 17 V 95 M 82 17 V 95 M 101 17 V 95 M 120 17 V 95 M 139 17 V 95 M 45 36 H 157 M 45 56 H 157 M 45 76 H 157"
      stroke="var(--line)"
      stroke-width="1"
    />

    <!-- Segmented green snake gliding around the grid corners -->
    <g class="seg seg-4">
      <rect x="-5" y="-5" width="10" height="10" rx="3.5" fill="var(--c-good)" opacity="0.65" />
    </g>
    <g class="seg seg-3">
      <rect x="-5.5" y="-5.5" width="11" height="11" rx="3.5" fill="var(--c-good)" opacity="0.8" />
    </g>
    <g class="seg seg-2">
      <rect x="-6" y="-6" width="12" height="12" rx="4" fill="var(--c-good)" opacity="0.92" />
    </g>
    <g class="seg seg-1">
      <rect x="-6.5" y="-6.5" width="13" height="13" rx="4" fill="var(--c-good)" />
    </g>
    <g class="seg seg-head">
      <rect x="-7" y="-7" width="14" height="14" rx="4.5" fill="var(--accent)" stroke="var(--bg-sunk)" stroke-width="1" />
      <circle cx="3" cy="-2.6" r="1.5" fill="var(--on-accent)" />
      <circle cx="3" cy="2.6" r="1.5" fill="var(--on-accent)" />
    </g>

    <!-- Subtle mini D-pad on the right, lighting up in sync with snake direction -->
    <g transform="translate(182, 22)">
      <g class="dkey k-up">
        <rect x="24" y="0" width="22" height="20" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
        <text x="35" y="14" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-dim)">↑</text>
      </g>
      <g class="dkey k-left">
        <rect x="0" y="24" width="22" height="20" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
        <text x="11" y="38" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-dim)">←</text>
      </g>
      <g class="dkey k-down">
        <rect x="24" y="48" width="22" height="20" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
        <text x="35" y="62" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-dim)">↓</text>
      </g>
      <g class="dkey k-right">
        <rect x="48" y="24" width="22" height="20" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
        <text x="59" y="38" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-dim)">→</text>
      </g>
    </g>
  </svg>
{/snippet}

{#snippet appleStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <!-- Mini snake approaching the apples -->
    <g class="chomp-snake">
      <rect x="42" y="51" width="11" height="11" rx="3.5" fill="var(--c-good)" opacity="0.65" />
      <rect x="55" y="50" width="12" height="12" rx="4" fill="var(--c-good)" opacity="0.82" />
      <rect x="69" y="49.5" width="13" height="13" rx="4" fill="var(--c-good)" />
      <rect x="84" y="49" width="14" height="14" rx="4.5" fill="var(--accent)" />
      <circle cx="94" cy="53.5" r="1.5" fill="var(--on-accent)" />
      <circle cx="94" cy="58.5" r="1.5" fill="var(--on-accent)" />
    </g>

    <!-- Red +1 apple -->
    <g transform="translate(136, 56)">
      <g class="red-apple">
        <path d="M 0 -10 Q 3 -15 7 -13" fill="none" stroke="var(--c-good)" stroke-width="2" stroke-linecap="round" />
        <circle cx="0" cy="0" r="10.5" fill="var(--c-bad)" />
        <circle cx="-3.5" cy="-3.5" r="2.2" fill="var(--on-accent)" opacity="0.55" />
      </g>
      <text x="0" y="27" text-anchor="middle" font-size="11.5" font-weight="800" fill="var(--c-bad)">+1</text>
    </g>

    <!-- Divider dot -->
    <circle cx="176" cy="56" r="2" fill="var(--line-strong)" />

    <!-- Golden +3 bonus apple with animated countdown ring -->
    <g class="gold-apple" transform="translate(220, 56)">
      <circle cx="0" cy="0" r="17" fill="none" stroke="var(--line)" stroke-width="2.5" />
      <circle
        class="timer-ring"
        cx="0"
        cy="0"
        r="17"
        fill="none"
        stroke="var(--c-gold)"
        stroke-width="2.6"
        stroke-linecap="round"
        transform="rotate(-90)"
      />
      <path d="M 0 -10 Q 3 -15 7 -13" fill="none" stroke="var(--c-good)" stroke-width="2" stroke-linecap="round" />
      <circle class="gold-orb" cx="0" cy="0" r="10.5" fill="var(--c-gold)" />
      <circle cx="-3.5" cy="-3.5" r="2.2" fill="var(--on-accent)" opacity="0.6" />
      <text x="0" y="31" text-anchor="middle" font-size="11.5" font-weight="800" fill="var(--c-gold)">+3</text>
    </g>
  </svg>
{/snippet}

{#snippet edgeStep()}
  <div class="edge-wrap">
    <!-- Walls mode: bump & game over -->
    <div class="mode-card walls">
      <div class="mode-box walls-box">
        <span class="mini-s s-wall"></span>
        <span class="bump-x">✕</span>
      </div>
      <span class="mode-lbl bad">Walls · Game over</span>
    </div>

    <!-- Wrap mode: loop around -->
    <div class="mode-card wrap">
      <div class="mode-box wrap-box">
        <span class="mini-s s-wrap-a"></span>
        <span class="mini-s s-wrap-b"></span>
      </div>
      <span class="mode-lbl good">Wrap · Loop</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Steer across the grid, eat apples to grow and score, and avoid your tail." {steps} />

<style>
  .scene {
    width: 100%;
    height: 100%;
    max-width: 310px;
    display: block;
    font-family: var(--font-display);
  }

  /* Step 1: Segmented snake gliding smoothly around exact grid cell centers */
  .seg {
    animation: snakeLoop 4s linear infinite;
  }
  .seg-head {
    animation-name: snakeHeadLoop;
    animation-delay: -0.88s;
  }
  .seg-1 { animation-delay: -0.66s; }
  .seg-2 { animation-delay: -0.44s; }
  .seg-3 { animation-delay: -0.22s; }
  .seg-4 { animation-delay: 0s; }

  @keyframes snakeLoop {
    0% { transform: translate(53.5px, 86px); }
    27.94% { transform: translate(129.5px, 86px); }
    50% { transform: translate(129.5px, 26px); }
    77.94% { transform: translate(53.5px, 26px); }
    100% { transform: translate(53.5px, 86px); }
  }
  @keyframes snakeHeadLoop {
    0% { transform: translate(53.5px, 86px) rotate(0deg); }
    26.9% { transform: translate(126.5px, 86px) rotate(0deg); }
    28.9% { transform: translate(129.5px, 83px) rotate(-90deg); }
    49% { transform: translate(129.5px, 29px) rotate(-90deg); }
    51% { transform: translate(126.5px, 26px) rotate(-180deg); }
    76.9% { transform: translate(56.5px, 26px) rotate(-180deg); }
    78.9% { transform: translate(53.5px, 29px) rotate(-270deg); }
    99% { transform: translate(53.5px, 83px) rotate(-270deg); }
    100% { transform: translate(53.5px, 86px) rotate(-360deg); }
  }

  /* Synced D-pad keys */
  .dkey rect {
    animation-duration: 4s;
    animation-timing-function: ease-in-out;
    animation-iteration-count: infinite;
    animation-delay: -0.88s;
  }
  .k-right rect { animation-name: keyRight; }
  .k-up rect { animation-name: keyUp; }
  .k-left rect { animation-name: keyLeft; }
  .k-down rect { animation-name: keyDown; }

  @keyframes keyRight {
    0%, 26% { stroke: var(--accent); fill: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk)); }
    30%, 100% { stroke: var(--line-strong); fill: var(--bg-sunk); }
  }
  @keyframes keyUp {
    0%, 27% { stroke: var(--line-strong); fill: var(--bg-sunk); }
    30%, 48% { stroke: var(--accent); fill: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk)); }
    52%, 100% { stroke: var(--line-strong); fill: var(--bg-sunk); }
  }
  @keyframes keyLeft {
    0%, 49% { stroke: var(--line-strong); fill: var(--bg-sunk); }
    52%, 77% { stroke: var(--accent); fill: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk)); }
    81%, 100% { stroke: var(--line-strong); fill: var(--bg-sunk); }
  }
  @keyframes keyDown {
    0%, 78% { stroke: var(--line-strong); fill: var(--bg-sunk); }
    81%, 98% { stroke: var(--accent); fill: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk)); }
    100% { stroke: var(--line-strong); fill: var(--bg-sunk); }
  }

  /* Step 2: Apples + golden countdown ring */
  .chomp-snake {
    animation: nudgeEat 2.6s ease-in-out infinite;
  }
  .red-apple {
    transform-box: fill-box;
    transform-origin: center;
    animation: appleBob 2.6s ease-in-out infinite;
  }
  .gold-orb {
    transform-box: fill-box;
    transform-origin: center;
    animation: goldPulse 1.8s ease-in-out infinite;
  }
  .timer-ring {
    stroke-dasharray: 106.8;
    stroke-dashoffset: 0;
    animation: ringDrain 3.2s linear infinite;
  }

  @keyframes nudgeEat {
    0%, 100% { transform: translateX(0); }
    48% { transform: translateX(18px); }
    62% { transform: translateX(0); }
  }
  @keyframes appleBob {
    0%, 100% { transform: scale(1); }
    48% { transform: scale(1.14); }
    60% { transform: scale(0.92); }
  }
  @keyframes goldPulse {
    0%, 100% { transform: scale(1); opacity: 0.92; }
    50% { transform: scale(1.08); opacity: 1; }
  }
  @keyframes ringDrain {
    0% { stroke-dashoffset: 0; }
    85% { stroke-dashoffset: 106.8; }
    100% { stroke-dashoffset: 0; }
  }

  /* Step 3: Walls vs Wrap contrast badges */
  .edge-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 2.5vw, 14px);
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .mode-card {
    flex: 1 1 0;
    min-width: 0;
    max-width: 112px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .mode-box {
    position: relative;
    width: 100%;
    max-width: 96px;
    height: 44px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    overflow: hidden;
    display: flex;
    align-items: center;
  }
  .walls-box {
    border: 2px solid var(--c-bad);
  }
  .wrap-box {
    border: 2px dashed var(--accent);
  }
  .mini-s {
    position: absolute;
    width: 30px;
    height: 11px;
    border-radius: var(--r-pill);
    background: var(--c-good);
  }
  .s-wall {
    left: 10px;
    animation: hitWall 2.4s ease-in-out infinite;
  }
  .bump-x {
    position: absolute;
    right: 6px;
    color: var(--c-bad);
    font-size: 0.88rem;
    font-weight: 900;
    line-height: 1;
    animation: bumpFlash 2.4s ease-in-out infinite;
  }
  .s-wrap-a {
    animation: wrapPass 2.4s linear infinite;
  }
  .s-wrap-b {
    animation: wrapPass 2.4s linear infinite;
    animation-delay: -1.2s;
  }
  .mode-lbl {
    max-width: 100%;
    padding: 2px 7px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.4px solid var(--line-strong);
    font-size: clamp(0.72rem, 2.3vw, 0.8rem);
    font-weight: 800;
    line-height: 1.15;
    text-align: center;
  }
  .mode-lbl.bad {
    color: var(--c-bad);
    border-color: color-mix(in srgb, var(--c-bad) 50%, var(--line));
  }
  .mode-lbl.good {
    color: var(--accent);
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
  }

  @keyframes hitWall {
    0%, 15% { transform: translateX(0); }
    48% { transform: translateX(34px); }
    56% { transform: translateX(30px); }
    72%, 100% { transform: translateX(0); }
  }
  @keyframes bumpFlash {
    0%, 40%, 82%, 100% { opacity: 0.3; transform: scale(0.85); }
    52%, 68% { opacity: 1; transform: scale(1.15); }
  }
  @keyframes wrapPass {
    0% { transform: translateX(-36px); }
    100% { transform: translateX(100px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .seg, .dkey rect, .chomp-snake, .red-apple, .gold-orb,
    .timer-ring, .s-wall, .bump-x, .s-wrap-a, .s-wrap-b {
      animation: none;
    }
    .seg-4 { transform: translate(72.5px, 86px); }
    .seg-3 { transform: translate(91.5px, 86px); }
    .seg-2 { transform: translate(110.5px, 86px); }
    .seg-1 { transform: translate(129.5px, 86px); }
    .seg-head { transform: translate(129.5px, 66px) rotate(-90deg); }
    .k-up rect { stroke: var(--accent); fill: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk)); }
    .timer-ring { stroke-dashoffset: 32; }
    .s-wall { transform: translateX(34px); }
    .bump-x { opacity: 1; transform: none; }
    .s-wrap-a { transform: translateX(74px); }
    .s-wrap-b { transform: translateX(-14px); }
  }
</style>
