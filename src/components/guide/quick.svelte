<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Read the Name 3 prompt',
      note: 'Tap Start clock to reveal the prompt and start your 5-, 7-, or 10-second timer.',
      art: stepPrompt,
    },
    {
      title: 'Shout 3 before the buzzer',
      note: 'Say the first three things that pop into your head — no freezing up.',
      art: stepShout,
    },
    {
      title: 'The room makes the call',
      note: 'Tap All 3 to stop the clock early and score a point. If time runs out, tap Got 3 for a point or Didn’t for a miss. Steal is on by default, so the next player gets the same prompt and can steal with three different answers.',
      art: stepResult,
    },
  ];
</script>

{#snippet stepPrompt()}
  <div class="prompt-row">
    <div class="prompt-card">
      <span class="kicker">Name 3</span>
      <span class="topic">pizza toppings</span>
    </div>
    <svg class="clock" viewBox="0 0 56 56" width="54" height="54" fill="none">
      <circle class="ring-track" cx="28" cy="28" r="22" />
      <circle class="ring-arc" cx="28" cy="28" r="22" transform="rotate(-90 28 28)" />
      <path class="hands" d="M28 17v11l7 4" />
    </svg>
  </div>
{/snippet}

{#snippet stepShout()}
  <div class="bubbles">
    <span class="ans a1"><span class="idx">1</span>Pepperoni</span>
    <span class="ans a2"><span class="idx">2</span>Mushroom</span>
    <span class="ans a3"><span class="idx">3</span>Basil</span>
  </div>
{/snippet}

{#snippet stepResult()}
  <div class="result-row">
    <div class="outcome win">
      <span class="badge good-badge">✓ Got 3</span>
      <span class="sub good-sub">+1 pt</span>
    </div>
    <span class="divider"></span>
    <div class="outcome miss">
      <span class="badge pass-badge">✗ Didn’t</span>
      <span class="sub pass-sub">Steal if on</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Name three things before time runs out. Play out the round after someone reaches the target, and play another round if the lead is tied." {steps} />

<style>
  /* Step 1: Prompt card + countdown ring */
  .prompt-row {
    width: 100%; height: 100%;
    padding: 8px 4px;
    display: flex; align-items: center; justify-content: center; gap: 12px;
  }
  .prompt-card {
    padding: 9px 14px; border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--accent) calc(18% * var(--glow)), transparent);
    display: flex; flex-direction: column; gap: 2px;
  }
  .kicker {
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem;
    color: var(--accent); text-transform: uppercase; letter-spacing: 0.05em; line-height: 1.15;
  }
  .topic {
    font-family: var(--font-display); font-weight: 800; font-size: 0.96rem;
    color: var(--text); line-height: 1.2; white-space: nowrap;
  }
  .clock { flex: none; }
  .ring-track {
    stroke: var(--bg-sunk);
    stroke-width: 5.5;
  }
  .ring-arc {
    stroke: var(--accent);
    stroke-width: 5.5;
    stroke-linecap: round;
    stroke-dasharray: 138.2;
    stroke-dashoffset: 0;
    animation: countdown 3.6s linear infinite;
  }
  .hands {
    stroke: var(--text);
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Step 2: 3 staggered answer bubbles */
  .bubbles {
    width: 100%; height: 100%;
    padding: 6px 4px;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
    align-content: center; gap: 7px 8px;
  }
  .ans {
    padding: 5px 11px 5px 6px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--text);
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
    line-height: 1.15; white-space: nowrap;
    display: inline-flex; align-items: center; gap: 6px;
    animation: popBubble 3.6s var(--ease-spring) infinite;
  }
  .idx {
    width: 20px; height: 20px; border-radius: 50%;
    background: var(--accent); color: var(--on-accent);
    display: grid; place-items: center;
    font-size: 0.8rem; font-weight: 900; line-height: 1;
  }
  .a1 { animation-delay: 0s; }
  .a2 { animation-delay: 0.55s; }
  .a3 { animation-delay: 1.1s; }

  /* Step 3: The room judges the answer */
  .result-row {
    width: 100%; height: 100%;
    padding: 8px 4px;
    display: flex; align-items: center; justify-content: center; gap: clamp(6px, 4cqi, 12px);
  }
  .outcome {
    display: flex; flex-direction: column; align-items: center; gap: 5px;
  }
  .divider { width: 1.5px; height: 58px; background: var(--line); border-radius: 2px; }
  .badge {
    padding: 7px clamp(5px, 3cqi, 11px); border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
    line-height: 1.15; white-space: nowrap;
  }
  .good-badge {
    background: color-mix(in srgb, var(--c-good) 20%, var(--bg-sunk));
    border: 1.5px solid var(--c-good); color: var(--c-good);
    box-shadow: 0 0 14px color-mix(in srgb, var(--c-good) calc(30% * var(--glow)), transparent);
    animation: winPulse 3.2s ease-in-out infinite;
  }
  .pass-badge {
    background: color-mix(in srgb, var(--c-pass) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-pass); color: var(--c-pass);
    animation: buzzShake 3.2s ease-in-out infinite;
  }
  .sub {
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem; line-height: 1.1;
  }
  .good-sub { color: var(--c-good); }
  .pass-sub { color: var(--text-dim); }

  @keyframes countdown {
    0% { stroke-dashoffset: 0; stroke: var(--accent); }
    65% { stroke-dashoffset: 90; stroke: var(--c-pass); }
    92% { stroke-dashoffset: 132; stroke: var(--c-bad); }
    100% { stroke-dashoffset: 0; stroke: var(--accent); }
  }
  @keyframes popBubble {
    0%, 10% { transform: translateY(6px) scale(0.84); opacity: 0.35; }
    24%, 72% { transform: translateY(-2px) scale(1.03); opacity: 1; }
    88%, 100% { transform: translateY(2px) scale(0.95); opacity: 0.7; }
  }
  @keyframes winPulse {
    0%, 100% { transform: scale(1); }
    25%, 45% { transform: scale(1.07); }
    65% { transform: scale(1); }
  }
  @keyframes buzzShake {
    0%, 54%, 100% { transform: translateX(0); opacity: 0.8; }
    62% { transform: translateX(-3px); opacity: 1; }
    68% { transform: translateX(3px); opacity: 1; }
    74% { transform: translateX(-2px); opacity: 1; }
    80% { transform: translateX(0); opacity: 0.95; }
  }

  @media (prefers-reduced-motion: reduce) {
    .ring-arc, .ans, .good-badge, .pass-badge { animation: none; }
    .ring-arc { stroke-dashoffset: 44; }
    .ans, .pass-badge { opacity: 1; transform: none; }
  }
</style>
