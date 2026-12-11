<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Fill blanks to describe your secret',
      note: 'Tap words from your bank to build a clue without giving it away.',
      art: stepFill,
    },
    {
      title: 'Friends guess from your clue',
      note: 'Your clue pops onto everyone’s phone while guesses roll in.',
      art: stepGuess,
    },
    {
      title: 'First correct guess scores',
      note: 'The first correct guess ends the turn. Guesser and presenter earn the same points, with a base payout falling from 1,000 toward 200.',
      art: stepScore,
    },
  ];
</script>

{#snippet stepFill()}
  <div class="fill-scene">
    <div class="secret-tag">🔒 Taco</div>
    <div class="clue-line">
      <span class="plain">A</span>
      <span class="slot s1"><span class="chip c1">crunchy</span></span>
      <span class="slot s2"><span class="chip c2">shell</span></span>
    </div>
    <div class="bank-row">
      <span class="bank-ghost g1">crunchy</span>
      <span class="bank-word">spicy</span>
      <span class="bank-ghost g2">shell</span>
    </div>
  </div>
{/snippet}

{#snippet stepGuess()}
  <div class="guess-scene">
    <div class="sent-clue">“A <strong>crunchy</strong> <strong>shell</strong>”</div>
    <div class="bubbles">
      <span class="bubble miss">Nacho?</span>
      <span class="bubble hit">Taco!</span>
    </div>
  </div>
{/snippet}

{#snippet stepScore()}
  <div class="score-scene">
    <div class="got-badge">
      <span class="spark sp1">✦</span>
      <span class="got-pill">✓ Got it!</span>
      <span class="spark sp2">✦</span>
    </div>
    <div class="duo-scores">
      <span class="pts clue">Presenter +800</span>
      <span class="pts guesser">Guesser +800</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Build a fill-in-the-blank clue for your secret so friends guess fast." {steps} />

<style>
  /* Step 1: Secret tag + chips snapping into blanks */
  .fill-scene {
    width: 100%; height: 100%; padding: 4px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  }
  .secret-tag {
    padding: 2px 10px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-gold) 70%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    line-height: 1.2;
  }
  .clue-line {
    display: flex; align-items: center; justify-content: center; gap: 6px;
    padding: 4px 10px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
  }
  .plain {
    font-family: var(--font-display); font-weight: 800; font-size: 0.86rem; color: var(--text-dim);
  }
  .slot {
    display: inline-grid; place-items: center; min-width: 62px; height: 26px;
    border-radius: var(--r-pill);
    border: 1.5px dashed color-mix(in srgb, var(--accent) 55%, var(--line-strong));
    background: var(--surface);
  }
  .slot.s2 { min-width: 52px; }
  .chip {
    display: inline-block; padding: 2px 9px; border-radius: var(--r-pill);
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 800; font-size: 0.82rem; line-height: 1.2;
    white-space: nowrap;
    box-shadow: 0 3px 10px color-mix(in srgb, var(--accent) calc(35% * var(--glow)), transparent);
  }
  .chip.c1 { animation: snapIn 3.6s var(--ease-spring) infinite; }
  .chip.c2 { animation: snapInSecond 3.6s var(--ease-spring) infinite; }

  .bank-row {
    display: flex; align-items: center; gap: 6px;
  }
  .bank-word, .bank-ghost {
    padding: 1px 8px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 700; font-size: 0.8rem; line-height: 1.15;
    border: 1px solid var(--line);
    background: var(--bg-sunk); color: var(--text-dim);
  }
  .bank-ghost.g1 { animation: ghostFade1 3.6s ease-in-out infinite; }
  .bank-ghost.g2 { animation: ghostFade2 3.6s ease-in-out infinite; }

  /* Step 2: Clue displayed + guess bubbles popping in */
  .guess-scene {
    width: 100%; height: 100%; padding: 4px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  }
  .sent-clue {
    padding: 6px 14px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid color-mix(in srgb, var(--accent) 55%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 700; font-size: 0.88rem;
    line-height: 1.2; white-space: nowrap;
  }
  .sent-clue strong { color: var(--accent); font-weight: 900; }
  .bubbles {
    display: flex; align-items: center; justify-content: center; gap: 10px;
  }
  .bubble {
    padding: 5px 13px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: 0.86rem; line-height: 1.2;
    white-space: nowrap;
  }
  .bubble.miss {
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong); color: var(--text-dim);
    animation: popMiss 3.4s var(--ease-out) infinite;
  }
  .bubble.hit {
    background: color-mix(in srgb, var(--c-good) 20%, var(--bg-sunk));
    border: 1.5px solid var(--c-good); color: var(--c-good);
    box-shadow: 0 4px 14px color-mix(in srgb, var(--c-good) calc(32% * var(--glow)), transparent);
    animation: popHit 3.4s var(--ease-spring) infinite;
  }

  /* Step 3: Green Got it badge + both players score */
  .score-scene {
    width: 100%; height: 100%; padding: 4px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px;
  }
  .got-badge {
    display: flex; align-items: center; gap: 8px;
  }
  .got-pill {
    padding: 6px 16px; border-radius: var(--r-pill);
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.94rem; line-height: 1.15;
    box-shadow: 0 4px 16px color-mix(in srgb, var(--c-good) calc(36% * var(--glow)), transparent);
    animation: badgeCheer 2.8s var(--ease-spring) infinite;
  }
  .spark {
    color: var(--c-gold); font-size: 0.92rem; line-height: 1;
    animation: sparkle 2.8s ease-in-out infinite;
  }
  .sp2 { animation-delay: 0.4s; }
  .duo-scores {
    display: flex; align-items: center; justify-content: center; gap: 8px;
  }
  .pts {
    padding: 4px clamp(4px, 3cqi, 11px); border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: 0.82rem; line-height: 1.2;
    white-space: nowrap;
  }
  .pts.clue {
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    color: var(--accent);
    animation: scoreLift 2.8s ease-in-out infinite;
  }
  .pts.guesser {
    background: color-mix(in srgb, var(--c-good) 16%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-good) 60%, transparent);
    color: var(--c-good);
    animation: scoreLift 2.8s ease-in-out infinite 0.25s;
  }

  @keyframes snapIn {
    0%, 10% { transform: translateY(24px) scale(0.82); opacity: 0; }
    24%, 84% { transform: translateY(0) scale(1); opacity: 1; }
    94%, 100% { transform: translateY(0) scale(0.9); opacity: 0; }
  }
  @keyframes snapInSecond {
    0%, 30% { transform: translateY(24px) scale(0.82); opacity: 0; }
    46%, 84% { transform: translateY(0) scale(1); opacity: 1; }
    94%, 100% { transform: translateY(0) scale(0.9); opacity: 0; }
  }
  @keyframes ghostFade1 {
    0%, 14% { opacity: 1; }
    24%, 84% { opacity: 0.3; }
    94%, 100% { opacity: 1; }
  }
  @keyframes ghostFade2 {
    0%, 34% { opacity: 1; }
    46%, 84% { opacity: 0.3; }
    94%, 100% { opacity: 1; }
  }
  @keyframes popMiss {
    0%, 10% { transform: translateY(8px) scale(0.85); opacity: 0; }
    24%, 82% { transform: translateY(0) scale(1); opacity: 0.85; }
    95%, 100% { transform: translateY(4px) scale(0.9); opacity: 0; }
  }
  @keyframes popHit {
    0%, 36% { transform: translateY(10px) scale(0.8); opacity: 0; }
    52%, 86% { transform: translateY(0) scale(1.06); opacity: 1; }
    96%, 100% { transform: translateY(4px) scale(0.9); opacity: 0; }
  }
  @keyframes badgeCheer {
    0%, 100% { transform: scale(1); }
    35% { transform: scale(1.07); }
  }
  @keyframes sparkle {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1.2); }
  }
  @keyframes scoreLift {
    0%, 100% { transform: translateY(0); }
    40% { transform: translateY(-3px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .chip, .bank-ghost, .bubble, .got-pill, .spark, .pts { animation: none; }
    .chip, .bubble.hit { opacity: 1; transform: none; }
    .bubble.miss { opacity: 0.85; transform: none; }
    .bank-ghost { opacity: 0.35; }
  }
</style>
