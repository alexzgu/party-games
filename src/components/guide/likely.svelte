<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Read the prompt aloud',
      note: 'Anyone in the room is fair game — even yourself.',
      art: stepPrompt,
    },
    {
      title: 'Point or tap to vote',
      note: 'One phone: count to three, then point. Own phones: tap a player. Your last tap counts.',
      art: stepVote,
    },
    {
      title: 'Score only on own phones',
      note: 'One phone: tell the story, no score. Own phones: votes stay secret and anyone who picks a top-voted player gets +1 pt.',
      art: stepReveal,
    },
  ];
</script>

{#snippet stepPrompt()}
  <div class="prompt-wrap">
    <div class="prompt-card">
      <span class="eyebrow">Who's most likely to</span>
      <span class="question">sleep through a fire alarm?</span>
    </div>
  </div>
{/snippet}

{#snippet stepVote()}
  <div class="chips-row">
    <span class="chip">Sam</span>
    <span class="chip picked">
      <span class="chip-name">Maya</span>
      <span class="chip-check">✓</span>
    </span>
    <span class="chip">Alex</span>
  </div>
{/snippet}

{#snippet stepReveal()}
  <div class="bars-stage">
    <div class="col">
      <span class="count">1</span>
      <div class="bar b1"></div>
      <span class="pname">Sam</span>
    </div>
    <div class="col top">
      <span class="crown">👑</span>
      <span class="count top-count">4</span>
      <div class="bar b2"></div>
      <span class="pname top-name">Maya</span>
    </div>
    <div class="col">
      <span class="count">2</span>
      <div class="bar b3"></div>
      <span class="pname">Alex</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Vote for the friend who fits the prompt best." {steps} />

<style>
  /* Step 1: Prompt card */
  .prompt-wrap {
    width: 100%; height: 100%;
    padding: 4px;
    display: grid; place-items: center;
  }
  .prompt-card {
    width: min(232px, 100%);
    padding: 10px 14px; border-radius: var(--r-md);
    background: var(--bg-sunk);
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--accent) calc(20% * var(--glow)), transparent);
    display: flex; flex-direction: column; align-items: center; gap: 3px;
    text-align: center;
    animation: cardFloat 3s ease-in-out infinite;
  }
  .eyebrow {
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    color: var(--accent); line-height: 1.15;
  }
  .question {
    font-family: var(--font-display); font-weight: 800; font-size: 0.92rem;
    color: var(--text); line-height: 1.2;
  }

  /* Step 2: Player chips */
  .chips-row {
    width: 100%; height: 100%;
    padding: 4px;
    display: flex; align-items: center; justify-content: center; gap: clamp(4px, 3cqi, 9px);
  }
  .chip {
    padding: 8px clamp(4px, 3cqi, 14px); border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    color: var(--text-dim);
    font-family: var(--font-display); font-weight: 800; font-size: 0.88rem;
    line-height: 1.15; white-space: nowrap;
    display: inline-flex; align-items: center; gap: 6px;
  }
  .chip.picked {
    background: color-mix(in srgb, var(--accent) 20%, var(--bg-sunk));
    border-color: var(--accent); color: var(--text);
    box-shadow: 0 0 16px color-mix(in srgb, var(--accent) calc(34% * var(--glow)), transparent);
    animation: chipPick 3s var(--ease-out) infinite;
  }
  .chip-check {
    width: 20px; height: 20px; border-radius: 50%;
    background: var(--c-good); color: var(--on-accent);
    display: grid; place-items: center;
    font-size: 0.8rem; font-weight: 900; line-height: 1;
    animation: checkPop 3s var(--ease-spring) infinite;
  }

  /* Step 3: Vote bars + crown */
  .bars-stage {
    width: 100%; height: 100%;
    padding: 8px 4px;
    display: flex; align-items: flex-end; justify-content: center; gap: 22px;
  }
  .col {
    display: flex; flex-direction: column; align-items: center; gap: 2px;
  }
  .crown {
    font-size: 0.92rem; line-height: 1;
    animation: crownPop 3.6s var(--ease-spring) infinite;
  }
  .count {
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    color: var(--text-dim); line-height: 1;
  }
  .top-count { color: var(--c-gold); font-weight: 900; }
  .bar {
    width: 34px; border-radius: 7px 7px 3px 3px;
    background: color-mix(in srgb, var(--line-strong) 80%, var(--bg-sunk));
    border: 1.5px solid var(--line-strong);
    transform-origin: bottom center;
  }
  .b1 { height: 13px; animation: riseBar 3.6s var(--ease-out) infinite; }
  .b2 {
    height: 36px;
    background: color-mix(in srgb, var(--accent) 30%, var(--bg-sunk));
    border-color: var(--accent);
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(32% * var(--glow)), transparent);
    animation: riseTop 3.6s var(--ease-out) infinite;
  }
  .b3 { height: 22px; animation: riseBar 3.6s var(--ease-out) infinite 0.1s; }
  .pname {
    font-family: var(--font-display); font-weight: 700; font-size: 0.8rem;
    color: var(--text-dim); line-height: 1.15;
  }
  .top-name { color: var(--text); font-weight: 800; }

  @keyframes cardFloat {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @keyframes chipPick {
    0%, 20% { transform: scale(1); }
    30% { transform: scale(0.93); }
    44%, 84% { transform: scale(1.06); }
    100% { transform: scale(1); }
  }
  @keyframes checkPop {
    0%, 28% { opacity: 0; transform: scale(0.4); }
    44%, 84% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(0.5); }
  }
  @keyframes riseBar {
    0%, 12% { transform: scaleY(0.2); }
    40%, 84% { transform: scaleY(1); }
    100% { transform: scaleY(0.2); }
  }
  @keyframes riseTop {
    0%, 12% { transform: scaleY(0.15); }
    44%, 84% { transform: scaleY(1); }
    100% { transform: scaleY(0.15); }
  }
  @keyframes crownPop {
    0%, 38% { opacity: 0; transform: translateY(6px) scale(0.6); }
    52%, 84% { opacity: 1; transform: translateY(0) scale(1.08); }
    96%, 100% { opacity: 0; transform: translateY(4px) scale(0.7); }
  }

  @media (prefers-reduced-motion: reduce) {
    .prompt-card, .chip.picked, .chip-check, .bar, .crown { animation: none; }
    .chip-check, .crown { opacity: 1; transform: none; }
    .bar { transform: scaleY(1); }
  }
</style>
