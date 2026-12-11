<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Read the two tough choices',
      note: 'Two tempting (or terrible) options — pick a side and defend it.',
      art: stepChoices,
    },
    {
      title: 'Pick by hand or by phone',
      note: 'One phone: show hands for each side. Own phones: tap your choice in secret.',
      art: stepPick,
    },
    {
      title: 'Score only on own phones',
      note: 'On own phones, everyone on the bigger side gets +1 pt. A tie scores nobody. With one phone, just debate your picks.',
      art: stepMajority,
    },
  ];
</script>

{#snippet stepChoices()}
  <div class="split-row">
    <div class="opt opt-a">
      <span class="letter">A</span>
      <span class="label">Fly</span>
    </div>
    <span class="vs">VS</span>
    <div class="opt opt-b">
      <span class="letter">B</span>
      <span class="label">Invisible</span>
    </div>
  </div>
{/snippet}

{#snippet stepPick()}
  <div class="pick-row">
    <div class="pick-card chosen">
      <span class="pick-title">A · Fly</span>
      <span class="lock-pill">✓ Picked</span>
    </div>
    <div class="pick-card dimmed">
      <span class="pick-title">B · Invisible</span>
    </div>
  </div>
{/snippet}

{#snippet stepMajority()}
  <div class="bar-stage">
    <div class="bar-top">
      <span class="win-group">
        <span class="side-win">Fly</span>
        <span class="pts-pill">+1 pt!</span>
      </span>
      <span class="side-lose">Invisible</span>
    </div>
    <div class="split-track">
      <div class="fill-a">68%</div>
      <div class="fill-b">32%</div>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Choose between two wild options, then defend your pick." {steps} />

<style>
  /* Step 1: Split A vs B */
  .split-row {
    width: 100%; height: 100%;
    padding: 4px;
    display: flex; align-items: center; justify-content: center; gap: 8px;
  }
  .opt {
    flex: 1; min-width: 0; max-width: 104px; height: 64px;
    padding: 6px 8px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
  }
  .opt-a {
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--accent) 65%, transparent);
    animation: tiltA 3.2s ease-in-out infinite;
  }
  .opt-b {
    background: color-mix(in srgb, var(--c-gold) 16%, var(--bg-sunk));
    border-color: color-mix(in srgb, var(--c-gold) 65%, transparent);
    animation: tiltB 3.2s ease-in-out infinite;
  }
  .letter {
    width: 22px; height: 22px; border-radius: 50%;
    display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
  }
  .opt-a .letter { background: var(--accent); color: var(--on-accent); }
  .opt-b .letter { background: var(--c-gold); color: var(--on-accent); }
  .label {
    font-family: var(--font-display); font-weight: 800; font-size: 0.86rem;
    color: var(--text); line-height: 1.1; white-space: nowrap;
  }
  .vs {
    width: 28px; height: 28px; border-radius: 50%;
    display: grid; place-items: center; flex: none;
    background: var(--surface); border: 1.5px solid var(--line-strong);
    color: var(--text-dim); font-family: var(--font-display); font-weight: 900; font-size: 0.8rem;
  }

  /* Step 2: Secretly locking in */
  .pick-row {
    width: 100%; height: 100%;
    padding: 4px;
    display: flex; align-items: center; justify-content: center; gap: 10px;
  }
  .pick-card {
    flex: 1; min-width: 0; max-width: 118px; min-height: 68px;
    padding: 8px 10px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
    text-align: center;
  }
  .pick-card.chosen {
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border-color: var(--accent);
    box-shadow: 0 0 16px color-mix(in srgb, var(--accent) calc(28% * var(--glow)), transparent);
    animation: tapSelect 3.2s var(--ease-out) infinite;
  }
  .pick-card.dimmed {
    opacity: 0.55;
    animation: otherDim 3.2s ease-in-out infinite;
  }
  .pick-title {
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
    color: var(--text); line-height: 1.15; white-space: nowrap;
  }
  .lock-pill {
    padding: 2px 8px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 20%, var(--bg-sunk));
    border: 1.5px solid var(--c-good); color: var(--c-good);
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    line-height: 1.15; white-space: nowrap;
    animation: lockPop 3.2s var(--ease-spring) infinite;
  }

  /* Step 3: Split progress bar */
  .bar-stage {
    width: 100%; height: 100%;
    padding: 4px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  }
  .bar-top {
    width: min(236px, 100%);
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .win-group {
    display: inline-flex; align-items: center; gap: 6px;
  }
  .side-win {
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
    color: var(--text); white-space: nowrap;
  }
  .side-lose {
    font-family: var(--font-display); font-weight: 700; font-size: 0.82rem;
    color: var(--text-dim); white-space: nowrap;
  }
  .pts-pill {
    padding: 2px 8px; border-radius: var(--r-pill);
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem;
    line-height: 1.2; white-space: nowrap;
    animation: winTag 3.6s var(--ease-spring) infinite;
  }
  .split-track {
    width: min(236px, 100%); height: 28px;
    border-radius: var(--r-pill); overflow: hidden;
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex;
  }
  .fill-a {
    width: 68%;
    background: var(--accent); color: var(--on-accent);
    display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 900; font-size: 0.82rem; line-height: 1;
    animation: barGrow 3.6s var(--ease-out) infinite;
  }
  .fill-b {
    flex: 1;
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    color: var(--text-dim);
    display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 800; font-size: 0.82rem; line-height: 1;
  }

  @keyframes tiltA {
    0%, 100% { transform: translateY(0); }
    30% { transform: translateY(-3px); }
  }
  @keyframes tiltB {
    0%, 50%, 100% { transform: translateY(0); }
    80% { transform: translateY(-3px); }
  }
  @keyframes tapSelect {
    0%, 18% { transform: scale(1); }
    28% { transform: scale(0.94); }
    42%, 86% { transform: scale(1.03); }
    100% { transform: scale(1); }
  }
  @keyframes otherDim {
    0%, 24%, 100% { opacity: 0.85; }
    42%, 86% { opacity: 0.45; }
  }
  @keyframes lockPop {
    0%, 28% { opacity: 0; transform: scale(0.75); }
    44%, 86% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(0.8); }
  }
  @keyframes barGrow {
    0%, 14% { width: 50%; }
    42%, 84% { width: 68%; }
    100% { width: 50%; }
  }
  @keyframes winTag {
    0%, 34% { opacity: 0; transform: translateY(5px) scale(0.8); }
    48%, 84% { opacity: 1; transform: translateY(0) scale(1); }
    96%, 100% { opacity: 0; transform: translateY(3px) scale(0.85); }
  }

  @media (prefers-reduced-motion: reduce) {
    .opt-a, .opt-b, .pick-card.chosen, .pick-card.dimmed, .lock-pill, .fill-a, .pts-pill {
      animation: none;
    }
    .lock-pill, .pts-pill { opacity: 1; transform: none; }
    .fill-a { width: 68%; }
  }
</style>
