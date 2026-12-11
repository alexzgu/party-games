<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Pass the phone — one player is out',
      note: 'Everyone secretly sees the same word except one hidden imposter.',
      art: stepCards,
    },
    {
      title: 'Give clues without giving it away',
      note: 'Say one careful word so the room trusts you — without handing the word over.',
      art: stepClues,
    },
    {
      title: 'Vote out the odd one',
      note: 'Caught? They still get one final guess at the word to steal the round.',
      art: stepVote,
    },
  ];
</script>

{#snippet stepCards()}
  <div class="cards-row">
    <div class="secret-card c1">
      <span class="role-dot">✓</span>
      <span class="secret-word">Pizza</span>
    </div>
    <div class="secret-card c2">
      <span class="role-dot">✓</span>
      <span class="secret-word">Pizza</span>
    </div>
    <div class="secret-card imposter">
      <span class="spy">🕵️</span>
      <span class="spy-label">Odd One Out</span>
    </div>
  </div>
{/snippet}

{#snippet stepClues()}
  <div class="clue-row">
    <span class="clue-chip k1">Slices</span>
    <span class="clue-chip k2">Oven</span>
    <span class="clue-chip sus">Food…?</span>
  </div>
{/snippet}

{#snippet stepVote()}
  <div class="vote-stage">
    <div class="accuse-row">
      <span class="vote-tag v1">👆 Vote</span>
      <div class="suspect">
        <span class="suspect-icon">🕵️</span>
        <span class="suspect-x">Out!</span>
      </div>
      <span class="vote-tag v2">👆 Vote</span>
    </div>
    <span class="kicker-pill">Last-chance word guess!</span>
  </div>
{/snippet}

<GuideSteps summary="Everyone shares a secret word except one player trying to blend in." {steps} />

<style>
  /* Step 1: 3 secret cards */
  .cards-row {
    width: 100%; height: 100%;
    padding: 8px 10px 8px 34px;
    display: flex; align-items: center; justify-content: center; gap: 7px;
  }
  .secret-card {
    flex: 1; min-width: 0; max-width: 72px; height: 74px;
    padding: 6px 5px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px;
    text-align: center;
  }
  .role-dot {
    width: 20px; height: 20px; border-radius: 50%;
    background: color-mix(in srgb, var(--c-good) 20%, var(--surface));
    color: var(--c-good);
    display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
  }
  .secret-word {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.76rem, 2.5vw, 0.86rem);
    color: var(--text); line-height: 1.1;
  }
  .secret-card.imposter {
    flex: 1.15; max-width: 84px;
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border-color: var(--accent);
    box-shadow: 0 0 16px color-mix(in srgb, var(--accent) calc(34% * var(--glow)), transparent);
    animation: oddPulse 2.6s ease-in-out infinite;
  }
  .spy { font-size: 1.15rem; line-height: 1; }
  .spy-label {
    font-family: var(--font-display); font-weight: 900; font-size: clamp(0.72rem, 2.4vw, 0.8rem);
    color: var(--text); line-height: 1.08;
  }

  /* Step 2: 1-word clue bubbles */
  .clue-row {
    width: 100%; height: 100%;
    padding: 8px 10px 8px 36px;
    display: flex; flex-wrap: wrap; align-items: center; align-content: center; justify-content: center;
    gap: clamp(5px, 2vw, 8px);
  }
  .clue-chip {
    max-width: 100%;
    padding: 5px 10px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 14%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-good) 45%, transparent);
    color: var(--text);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.76rem, 2.6vw, 0.86rem);
    line-height: 1.15;
    animation: clueStep 3.6s var(--ease-out) infinite;
  }
  .k1 { animation-delay: 0s; }
  .k2 { animation-delay: 0.6s; }
  .clue-chip.sus {
    background: color-mix(in srgb, var(--c-pass) 18%, var(--bg-sunk));
    border: 1.5px dashed var(--c-pass);
    color: var(--c-pass);
    animation: susWobble 3.6s ease-in-out infinite;
  }

  /* Step 3: Vote badges + last-chance kicker */
  .vote-stage {
    width: 100%; height: 100%;
    padding: 8px 10px 8px 36px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  }
  .accuse-row {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: clamp(4px, 1.6vw, 8px);
    max-width: 100%;
  }
  .vote-tag {
    padding: 3px 8px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: clamp(0.74rem, 2.4vw, 0.8rem);
    line-height: 1.15;
  }
  .v1 { animation: pointRight 2.8s ease-in-out infinite; }
  .v2 { animation: pointLeft 2.8s ease-in-out infinite; }
  .suspect {
    padding: 4px 9px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-bad) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-bad);
    display: flex; align-items: center; gap: 4px;
    animation: caughtPop 2.8s ease-in-out infinite;
  }
  .suspect-icon { font-size: 0.95rem; line-height: 1; }
  .suspect-x {
    font-family: var(--font-display); font-weight: 900; font-size: clamp(0.74rem, 2.4vw, 0.82rem);
    color: var(--c-bad); line-height: 1;
  }
  .kicker-pill {
    max-width: 100%;
    padding: 3px 10px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-gold) 55%, transparent);
    color: var(--text);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.74rem, 2.5vw, 0.8rem);
    line-height: 1.2; text-align: center;
    animation: kickerGlow 2.8s ease-in-out infinite;
  }

  @keyframes oddPulse {
    0%, 100% { transform: scale(1) rotate(0deg); }
    50% { transform: scale(1.06) rotate(-1.5deg); }
  }
  @keyframes clueStep {
    0%, 100% { transform: translateY(2px); opacity: 0.72; }
    25%, 55% { transform: translateY(-3px); opacity: 1; }
  }
  @keyframes susWobble {
    0%, 36%, 100% { transform: translateY(0) rotate(0deg); opacity: 0.75; }
    48% { transform: translateY(-3px) rotate(-3deg); opacity: 1; }
    58% { transform: translateY(-3px) rotate(3deg); opacity: 1; }
    68% { transform: translateY(-2px) rotate(-2deg); opacity: 1; }
    78% { transform: translateY(0) rotate(0deg); opacity: 0.9; }
  }
  @keyframes pointRight {
    0%, 100% { transform: translateX(0); }
    45% { transform: translateX(4px); border-color: var(--accent); }
  }
  @keyframes pointLeft {
    0%, 100% { transform: translateX(0); }
    45% { transform: translateX(-4px); border-color: var(--accent); }
  }
  @keyframes caughtPop {
    0%, 100% { transform: scale(1); }
    45% { transform: scale(1.07); }
  }
  @keyframes kickerGlow {
    0%, 40%, 100% { opacity: 0.82; transform: scale(1); }
    65% { opacity: 1; transform: scale(1.04); }
  }

  @media (prefers-reduced-motion: reduce) {
    .secret-card.imposter, .clue-chip, .clue-chip.sus, .v1, .v2, .suspect, .kicker-pill {
      animation: none;
    }
    .clue-chip, .clue-chip.sus, .kicker-pill { opacity: 1; transform: none; }
  }
</style>
