<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Phone on your forehead',
      note: 'Hold it sideways facing out so everyone else sees the word.',
      art: stepForehead,
    },
    {
      title: 'Friends shout clues',
      note: 'Describe it any way you want — just never say the word itself.',
      art: stepClues,
    },
    {
      title: 'Tilt or tap to score or pass',
      note: 'Tilt down or tap right for Got it; tilt up or tap left to Pass (choose Tilt, Tap, or Both in Round).',
      art: stepTilt,
    },
  ];
</script>

{#snippet stepForehead()}
  <svg class="art" viewBox="0 0 280 104" width="280" height="104" fill="none">
    <!-- Stylized player silhouette -->
    <path class="body" d="M52 104 C52 80 116 80 116 104" />
    <circle class="head" cx="84" cy="54" r="22" />
    <circle class="eye" cx="93" cy="52" r="2.2" />
    <path class="smile" d="M88 61 Q94 65 99 60" stroke-linecap="round" />

    <!-- Phone lifting up to forehead, facing outward -->
    <g class="phone-lift">
      <rect class="phone-shell" x="102" y="18" width="114" height="50" rx="11" />
      <rect class="phone-screen" x="108" y="24" width="102" height="38" rx="6" />
      <text class="word" x="159" y="49" text-anchor="middle">PIZZA</text>
      <!-- Outward visibility rays -->
      <g class="rays">
        <line x1="224" y1="30" x2="236" y2="24" stroke-linecap="round" />
        <line x1="226" y1="43" x2="242" y2="43" stroke-linecap="round" />
        <line x1="224" y1="56" x2="236" y2="62" stroke-linecap="round" />
      </g>
    </g>
  </svg>
{/snippet}

{#snippet stepClues()}
  <div class="clues">
    <span class="bubble b1">Cheese!</span>
    <span class="mystery">???</span>
    <span class="bubble b2">Slices!</span>
    <span class="bubble b3">Delivery!</span>
  </div>
{/snippet}

{#snippet stepTilt()}
  <div class="tilts">
    <div class="tilt good">
      <div class="mini-phone down">
        <span class="arrow">↓</span>
      </div>
      <span class="pill good-pill">✓ Got it</span>
    </div>
    <span class="divider"></span>
    <div class="tilt pass">
      <div class="mini-phone up">
        <span class="arrow">↑</span>
      </div>
      <span class="pill pass-pill">→ Pass</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Guess as many words as you can before the timer runs out." {steps} />

<style>
  .art { width: 100%; height: 100%; max-width: 280px; }
  .body, .head { fill: var(--bg-sunk); stroke: var(--line-strong); stroke-width: 2; }
  .eye { fill: var(--text-dim); }
  .smile { stroke: var(--text-dim); stroke-width: 2; }

  .phone-lift {
    animation: liftUp 3.4s var(--ease-out) infinite;
    transform-origin: 159px 43px;
  }
  .phone-shell { fill: var(--bg-sunk); stroke: var(--accent); stroke-width: 2.4; }
  .phone-screen { fill: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
  .word {
    font-family: var(--font-display); font-weight: 900; font-size: 20px;
    letter-spacing: 1.5px; fill: var(--text);
  }
  .rays line {
    stroke: var(--accent); stroke-width: 2.5;
    animation: rayFlash 3.4s ease-in-out infinite;
  }

  .clues {
    position: relative; width: 100%; height: 100%;
    padding: 8px 10px 8px 34px;
    display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); grid-template-rows: 1fr 1fr;
    align-items: center; justify-items: center; gap: 4px 5px;
  }
  .mystery {
    grid-column: 2; grid-row: 1 / span 2;
    padding: 5px 9px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px dashed var(--line-strong);
    color: var(--text-dim); font-family: var(--font-display); font-weight: 800; font-size: clamp(0.82rem, 2.8vw, 0.95rem);
  }
  .bubble {
    max-width: 100%;
    padding: 4px 8px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: clamp(0.74rem, 2.5vw, 0.84rem);
    line-height: 1.15; text-align: center;
    animation: bubblePop 3.6s var(--ease-out) infinite;
  }
  .b1 { grid-column: 1; grid-row: 1; animation-delay: 0s; }
  .b2 { grid-column: 3; grid-row: 1; animation-delay: 0.55s; }
  .b3 { grid-column: 3; grid-row: 2; animation-delay: 1.1s; }

  .tilts {
    width: 100%; height: 100%; padding: 0 10px 0 34px;
    display: flex; align-items: center; justify-content: center; gap: clamp(10px, 3vw, 16px);
  }
  .tilt { display: flex; flex-direction: column; align-items: center; gap: 8px; min-width: 0; }
  .divider { flex: none; width: 1.5px; height: 64px; background: var(--line); border-radius: 2px; }
  .mini-phone {
    width: 58px; height: 32px; border-radius: 8px;
    display: grid; place-items: center;
    background: var(--bg-sunk); border: 2px solid var(--line-strong);
    font-weight: 900; font-size: 1rem; line-height: 1;
  }
  .mini-phone.down {
    border-color: var(--c-good); color: var(--c-good);
    box-shadow: 0 4px 14px color-mix(in srgb, var(--c-good) calc(35% * var(--glow)), transparent);
    animation: tiltDown 2.6s ease-in-out infinite;
  }
  .mini-phone.up {
    border-color: var(--c-pass); color: var(--c-pass);
    box-shadow: 0 -4px 14px color-mix(in srgb, var(--c-pass) calc(35% * var(--glow)), transparent);
    animation: tiltUp 2.6s ease-in-out infinite;
  }
  .pill {
    max-width: 100%;
    padding: 3px 9px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.76rem, 2.5vw, 0.82rem); line-height: 1.2;
    text-align: center;
  }
  .good-pill {
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-good) 55%, transparent);
    color: var(--c-good);
  }
  .pass-pill {
    background: color-mix(in srgb, var(--c-pass) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-pass) 55%, transparent);
    color: var(--c-pass);
  }

  @keyframes liftUp {
    0%, 10% { transform: translateY(14px) rotate(-6deg); }
    32%, 82% { transform: translateY(0px) rotate(0deg); }
    100% { transform: translateY(14px) rotate(-6deg); }
  }
  @keyframes rayFlash {
    0%, 28%, 88%, 100% { opacity: 0.15; }
    42%, 75% { opacity: 1; }
  }
  @keyframes bubblePop {
    0%, 100% { transform: translateY(2px) scale(0.92); opacity: 0.65; }
    20%, 60% { transform: translateY(-2px) scale(1.04); opacity: 1; }
    80% { transform: translateY(0px) scale(0.98); opacity: 0.85; }
  }
  @keyframes tiltDown {
    0%, 100% { transform: rotate(0deg) translateY(0); }
    35%, 65% { transform: rotate(-14deg) translateY(4px); }
  }
  @keyframes tiltUp {
    0%, 100% { transform: rotate(0deg) translateY(0); }
    35%, 65% { transform: rotate(14deg) translateY(-4px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .phone-lift, .rays line, .bubble, .mini-phone.down, .mini-phone.up { animation: none; }
    .mini-phone.down { transform: rotate(-10deg); }
    .mini-phone.up { transform: rotate(10deg); }
  }
</style>
