<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Answer the prompt on your phone',
      note: 'Write your funniest reply in secret before the timer runs out.',
      art: stepPrompt,
    },
    {
      title: 'Two answers go head-to-head',
      note: 'Quips face off side by side with the authors kept secret.',
      art: stepDuel,
    },
    {
      title: 'Room votes for the funniest',
      note: 'Votes rack up points — sweep the room for a big bonus.',
      art: stepVote,
    },
  ];
</script>

{#snippet stepPrompt()}
  <div class="prompt-scene">
    <div class="prompt-card">“A terrible name for a boat”</div>
    <div class="type-pill">
      <span class="typed-wrap">
        <span class="typed-text">S.S. Sinks-a-Lot</span>
      </span>
      <span class="caret"></span>
    </div>
  </div>
{/snippet}

{#snippet stepDuel()}
  <div class="duel-scene">
    <div class="quip-card left">
      <span class="quip-text">“S.S. Sinks-a-Lot”</span>
    </div>
    <span class="vs-badge">VS</span>
    <div class="quip-card right">
      <span class="quip-text">“Wet Regret”</span>
    </div>
  </div>
{/snippet}

{#snippet stepVote()}
  <div class="vote-scene">
    <div class="vote-winner">
      <div class="winner-top">
        <span class="winner-quip">“S.S. Sinks-a-Lot”</span>
        <span class="trophy-pill">🏆 +500</span>
      </div>
      <div class="vote-bar-row">
        <div class="vote-track"><span class="vote-fill win"></span></div>
        <span class="vote-pips">
          <span class="pip p1"></span>
          <span class="pip p2"></span>
          <span class="pip p3"></span>
          <span class="pip p4"></span>
        </span>
      </div>
    </div>
    <div class="vote-runner">
      <span class="runner-quip">“Wet Regret”</span>
      <div class="vote-track mini"><span class="vote-fill lose"></span></div>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Write funny answers on your own phone, then vote on the best quip." {steps} />

<style>
  /* Step 1: Prompt + animated typing pill */
  .prompt-scene {
    width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  }
  .prompt-card {
    max-width: 100%;
    padding: 6px 11px; border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: clamp(0.78rem, 2.7vw, 0.86rem);
    line-height: 1.2; text-align: center;
  }
  .type-pill {
    max-width: 100%;
    display: inline-flex; align-items: center; gap: 2px;
    padding: 5px 12px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) calc(16% * var(--glow)), transparent);
  }
  .typed-wrap {
    display: inline-block; overflow: hidden; white-space: nowrap;
    max-width: 16ch;
    animation: typeOut 3.6s steps(16, end) infinite;
  }
  .typed-text {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.8rem, 2.8vw, 0.88rem);
    color: var(--accent); line-height: 1.2;
  }
  .caret {
    display: inline-block; width: 2px; height: 15px; border-radius: 2px;
    background: var(--accent);
    animation: caretBlink 0.75s steps(2, start) infinite;
  }

  /* Step 2: Head-to-head quote cards + VS badge */
  .duel-scene {
    width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: clamp(4px, 1.6vw, 6px);
  }
  .quip-card {
    flex: 1 1 0; min-width: 0; max-width: 118px;
    padding: 8px 6px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: grid; place-items: center; text-align: center;
  }
  .quip-card.left {
    border-color: color-mix(in srgb, var(--accent) 55%, var(--line-strong));
    animation: clashLeft 3.2s var(--ease-out) infinite;
  }
  .quip-card.right {
    border-color: color-mix(in srgb, var(--c-gold) 50%, var(--line-strong));
    animation: clashRight 3.2s var(--ease-out) infinite;
  }
  .quip-text {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.74rem, 2.4vw, 0.82rem);
    color: var(--text); line-height: 1.2; overflow-wrap: anywhere;
  }
  .vs-badge {
    flex: none; width: 28px; height: 28px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(40% * var(--glow)), transparent);
    animation: vsPop 3.2s var(--ease-spring) infinite;
  }

  /* Step 3: Vote counters climbing on winning quip */
  .vote-scene {
    width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  }
  .vote-winner {
    width: min(244px, 100%); padding: 6px 10px; border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--c-gold) 14%, var(--bg-sunk));
    border: 1.5px solid var(--c-gold);
    box-shadow: 0 0 14px color-mix(in srgb, var(--c-gold) calc(28% * var(--glow)), transparent);
    display: flex; flex-direction: column; gap: 5px;
    animation: winGlow 3.6s ease-in-out infinite;
  }
  .winner-top {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .winner-quip {
    min-width: 0;
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.76rem, 2.5vw, 0.82rem);
    color: var(--text); line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .trophy-pill {
    flex: none; padding: 2px 8px; border-radius: var(--r-pill);
    background: var(--c-gold); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1.2;
    white-space: nowrap;
    animation: trophyPop 3.6s var(--ease-spring) infinite;
  }
  .vote-bar-row {
    display: flex; align-items: center; gap: 8px;
  }
  .vote-track {
    flex: 1; height: 7px; border-radius: var(--r-pill);
    background: var(--surface); border: 1px solid var(--line); overflow: hidden;
  }
  .vote-track.mini { flex: 0 1 84px; min-width: 44px; height: 6px; }
  .vote-fill {
    display: block; height: 100%; width: 100%; border-radius: var(--r-pill);
    transform-origin: left center;
  }
  .vote-fill.win {
    background: var(--c-gold);
    animation: barClimb 3.6s var(--ease-out) infinite;
  }
  .vote-fill.lose {
    background: var(--text-dim); opacity: 0.55;
    transform: scaleX(0.24);
  }
  .vote-pips {
    display: inline-flex; gap: 3px;
  }
  .pip {
    width: 7px; height: 7px; border-radius: 50%;
    background: var(--c-gold);
    animation: pipLight 3.6s ease-out infinite;
  }
  .pip.p1 { animation-delay: 0.2s; }
  .pip.p2 { animation-delay: 0.5s; }
  .pip.p3 { animation-delay: 0.8s; }
  .pip.p4 { animation-delay: 1.1s; }

  .vote-runner {
    width: min(244px, 100%); padding: 3px 10px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1px solid var(--line);
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
  }
  .runner-quip {
    min-width: 0;
    font-family: var(--font-display); font-weight: 700; font-size: clamp(0.74rem, 2.4vw, 0.8rem);
    color: var(--text-dim); line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  @keyframes typeOut {
    0%, 10% { max-width: 0ch; }
    52%, 86% { max-width: 16ch; }
    96%, 100% { max-width: 0ch; }
  }
  @keyframes caretBlink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0; }
  }
  @keyframes clashLeft {
    0%, 100% { transform: translateX(0) rotate(-1.5deg); }
    45%, 60% { transform: translateX(2px) rotate(0deg); }
  }
  @keyframes clashRight {
    0%, 100% { transform: translateX(0) rotate(1.5deg); }
    45%, 60% { transform: translateX(-2px) rotate(0deg); }
  }
  @keyframes vsPop {
    0%, 100% { transform: scale(1); }
    45% { transform: scale(1.14); }
    65% { transform: scale(1); }
  }
  @keyframes barClimb {
    0%, 10% { transform: scaleX(0.12); }
    55%, 88% { transform: scaleX(0.88); }
    100% { transform: scaleX(0.12); }
  }
  @keyframes pipLight {
    0%, 14% { opacity: 0.25; transform: scale(0.75); }
    24%, 85% { opacity: 1; transform: scale(1.1); }
    100% { opacity: 0.25; transform: scale(0.75); }
  }
  @keyframes trophyPop {
    0%, 40% { transform: scale(0.85); opacity: 0.7; }
    55%, 86% { transform: scale(1.06); opacity: 1; }
    100% { transform: scale(0.85); opacity: 0.7; }
  }
  @keyframes winGlow {
    0%, 42% { border-color: color-mix(in srgb, var(--c-gold) 55%, var(--line)); }
    56%, 88% { border-color: var(--c-gold); }
    100% { border-color: color-mix(in srgb, var(--c-gold) 55%, var(--line)); }
  }

  @media (prefers-reduced-motion: reduce) {
    .typed-wrap, .caret, .quip-card, .vs-badge,
    .vote-winner, .trophy-pill, .vote-fill, .pip {
      animation: none;
    }
    .typed-wrap { max-width: 16ch; }
    .caret { opacity: 0; }
    .vote-fill.win { transform: scaleX(0.85); }
    .trophy-pill, .pip { opacity: 1; transform: none; }
  }
</style>
