<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Question appears on screen',
      note: 'A category pops up and the countdown begins for everyone.',
      art: stepQuestion,
    },
    {
      title: 'Tap the right answer fast',
      note: 'Pick A, B, C, or D on your phone before time runs out.',
      art: stepChoices,
    },
    {
      title: 'Faster right answers score more',
      note: 'Quick correct locks earn speed bonuses and climb the board.',
      art: stepScore,
    },
  ];
</script>

{#snippet stepQuestion()}
  <div class="q-scene">
    <div class="q-card">
      <div class="q-head">
        <span class="cat-badge">Science</span>
        <span class="clock-pill">⏱ 20s</span>
      </div>
      <div class="q-text">What gas do plants breathe in?</div>
      <div class="timer-track"><span class="timer-bar"></span></div>
    </div>
  </div>
{/snippet}

{#snippet stepChoices()}
  <div class="grid-wrap">
    <div class="choices">
      <div class="choice">
        <span class="key k-a">A</span>
        <span class="ans">Oxygen</span>
      </div>
      <div class="choice right">
        <span class="key k-b">B</span>
        <span class="ans">CO₂</span>
        <span class="lock-mark">✓</span>
      </div>
      <div class="choice">
        <span class="key k-c">C</span>
        <span class="ans">Helium</span>
      </div>
      <div class="choice">
        <span class="key k-d">D</span>
        <span class="ans">Nitrogen</span>
      </div>
    </div>
  </div>
{/snippet}

{#snippet stepScore()}
  <div class="score-scene">
    <div class="bonus-col">
      <span class="ok-pill">✓ Correct!</span>
      <span class="speed-pill">⚡ +850 pts</span>
    </div>
    <div class="board">
      <div class="row climber">
        <span class="rank">1</span>
        <span class="who">You</span>
        <span class="bar-wrap"><span class="bar hi"></span></span>
      </div>
      <div class="row runner">
        <span class="rank">2</span>
        <span class="who">Sam</span>
        <span class="bar-wrap"><span class="bar lo"></span></span>
      </div>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Answer multiple-choice trivia on your phone — faster picks score bigger." {steps} />

<style>
  /* Step 1: Category badge + question strip + animated countdown bar */
  .q-scene {
    width: 100%; height: 100%; padding: 8px 12px 8px 36px;
    display: grid; place-items: center;
  }
  .q-card {
    width: min(244px, 100%); padding: 8px 12px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex; flex-direction: column; gap: 6px;
  }
  .q-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .cat-badge {
    padding: 1px 9px; border-radius: var(--r-pill);
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem; line-height: 1.25;
  }
  .clock-pill {
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    color: var(--text-dim); line-height: 1.2;
  }
  .q-text {
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.78rem, 2.6vw, 0.86rem);
    color: var(--text); line-height: 1.2;
  }
  .timer-track {
    width: 100%; height: 6px; border-radius: var(--r-pill);
    background: var(--surface); border: 1px solid var(--line); overflow: hidden;
  }
  .timer-bar {
    display: block; height: 100%; width: 100%; border-radius: var(--r-pill);
    background: var(--accent); transform-origin: left center;
    animation: countDown 3.6s linear infinite;
  }

  /* Step 2: 2x2 choices grid with one locking in */
  .grid-wrap {
    width: 100%; height: 100%; padding: 8px 12px 8px 36px;
    display: grid; place-items: center;
  }
  .choices {
    width: min(248px, 100%);
    display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
  }
  .choice {
    min-width: 0;
    display: flex; align-items: center; gap: 5px;
    padding: 5px 6px; border-radius: var(--r-sm);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
  }
  .choice.right {
    border-color: var(--c-good);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    animation: lockChoice 3s var(--ease-spring) infinite;
  }
  .key {
    flex: none; width: 20px; height: 20px; border-radius: 6px;
    display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
    color: var(--on-accent);
  }
  .k-a { background: var(--c-bad); }
  .k-b { background: var(--c-good); }
  .k-c { background: var(--c-gold); }
  .k-d { background: var(--accent); }
  .ans {
    min-width: 0;
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.72rem, 2.4vw, 0.82rem);
    color: var(--text); line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .lock-mark {
    flex: none; margin-left: auto;
    width: 18px; height: 18px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
    animation: checkPop 3s var(--ease-spring) infinite;
  }

  /* Step 3: Correct badge + speed bonus + leaderboard climb */
  .score-scene {
    width: 100%; height: 100%; padding: 8px 10px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: clamp(6px, 2vw, 10px);
  }
  .bonus-col {
    flex: none;
    display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  }
  .ok-pill {
    padding: 4px 10px; border-radius: var(--r-pill);
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: clamp(0.74rem, 2.4vw, 0.84rem); line-height: 1.15;
    white-space: nowrap;
    box-shadow: 0 4px 12px color-mix(in srgb, var(--c-good) calc(34% * var(--glow)), transparent);
  }
  .speed-pill {
    padding: 3px 9px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 20%, var(--bg-sunk));
    border: 1.5px solid var(--c-gold); color: var(--text);
    font-family: var(--font-display); font-weight: 900; font-size: clamp(0.74rem, 2.4vw, 0.82rem); line-height: 1.2;
    white-space: nowrap;
    animation: bonusPop 3.2s var(--ease-spring) infinite;
  }
  .board {
    flex: 1 1 0; min-width: 0; max-width: 126px;
    display: flex; flex-direction: column; gap: 6px;
  }
  .row {
    display: flex; align-items: center; gap: 4px;
    padding: 4px 6px; border-radius: 8px;
    background: var(--bg-sunk); border: 1.5px solid var(--line);
  }
  .row.climber {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    animation: climbUp 3.2s var(--ease-out) infinite;
  }
  .row.runner {
    animation: slideDown 3.2s var(--ease-out) infinite;
  }
  .rank {
    flex: none; width: 18px; height: 18px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--surface); color: var(--text-dim);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1;
  }
  .row.climber .rank { background: var(--c-gold); color: var(--on-accent); }
  .who {
    font-family: var(--font-display); font-weight: 800; font-size: 0.8rem;
    color: var(--text); line-height: 1.1;
  }
  .bar-wrap {
    flex: 1; height: 6px; border-radius: var(--r-pill);
    background: var(--surface); overflow: hidden;
  }
  .bar {
    display: block; height: 100%; border-radius: var(--r-pill); transform-origin: left center;
  }
  .bar.hi {
    width: 100%; background: var(--c-good);
    animation: growBar 3.2s var(--ease-out) infinite;
  }
  .bar.lo { width: 58%; background: var(--text-dim); opacity: 0.55; }

  @keyframes countDown {
    0% { transform: scaleX(1); background: var(--accent); }
    62% { background: var(--accent); }
    82% { transform: scaleX(0.16); background: var(--c-pass); }
    92% { transform: scaleX(0.08); background: var(--c-bad); }
    100% { transform: scaleX(1); background: var(--accent); }
  }
  @keyframes lockChoice {
    0%, 24% { transform: scale(1); box-shadow: 0 0 0 0 transparent; }
    38%, 82% {
      transform: scale(1.05);
      box-shadow: 0 0 14px color-mix(in srgb, var(--c-good) calc(38% * var(--glow)), transparent);
    }
    100% { transform: scale(1); box-shadow: 0 0 0 0 transparent; }
  }
  @keyframes checkPop {
    0%, 26% { opacity: 0; transform: scale(0.4); }
    42%, 82% { opacity: 1; transform: scale(1.1); }
    100% { opacity: 0; transform: scale(0.4); }
  }
  @keyframes bonusPop {
    0%, 18% { transform: scale(0.92); opacity: 0.7; }
    36%, 80% { transform: scale(1.06); opacity: 1; }
    100% { transform: scale(0.92); opacity: 0.7; }
  }
  @keyframes climbUp {
    0%, 24% { transform: translateY(34px); }
    48%, 86% { transform: translateY(0); }
    100% { transform: translateY(34px); }
  }
  @keyframes slideDown {
    0%, 24% { transform: translateY(-34px); }
    48%, 86% { transform: translateY(0); }
    100% { transform: translateY(-34px); }
  }
  @keyframes growBar {
    0%, 20% { transform: scaleX(0.35); }
    52%, 86% { transform: scaleX(0.96); }
    100% { transform: scaleX(0.35); }
  }

  @media (prefers-reduced-motion: reduce) {
    .timer-bar, .choice.right, .lock-mark, .speed-pill, .row, .bar.hi { animation: none; }
    .timer-bar { transform: scaleX(0.62); }
    .lock-mark, .speed-pill { opacity: 1; transform: none; }
    .bar.hi { transform: scaleX(0.95); }
  }
</style>
