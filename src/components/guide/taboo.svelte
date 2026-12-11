<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const BANNED = ['Hot', 'Bean', 'Morning', 'Cup', 'Mug'];

  const steps: VisualStep[] = [
    {
      title: 'Get your team to say the word',
      note: 'Top word is the goal. Everything under it is off-limits.',
      art: stepCard,
    },
    {
      title: "Don't say any banned words",
      note: 'An opponent watches your card with their finger on Buzz.',
      art: stepWatch,
    },
    {
      title: 'Score fast before time runs out',
      note: 'Got it is +1, Skip moves on, and a Buzz costs −1.',
      art: stepScore,
    },
  ];
</script>

{#snippet stepCard()}
  <div class="card-wrap">
    <div class="taboo-card">
      <div class="target">COFFEE</div>
      <div class="bans">
        {#each BANNED as word, i (word)}
          <span class="ban" style:--i={i}>{word}</span>
        {/each}
      </div>
    </div>
  </div>
{/snippet}

{#snippet stepWatch()}
  <div class="watch-row">
    <div class="clue-pill">
      <span class="check">✓</span> “Starbucks fuel!”
    </div>
    <div class="buzzer-box">
      <svg class="watch-svg" viewBox="0 0 56 56" width="52" height="52" fill="none">
        <!-- Watchful eye peeking over -->
        <path class="eye-outline" d="M12 14 Q28 4 44 14 Q28 24 12 14 Z" />
        <circle class="eye-pupil" cx="28" cy="14" r="3.6" />
        <!-- Red buzzer dome -->
        <path class="dome" d="M14 44 C14 31 42 31 42 44 Z" />
        <rect class="base" x="10" y="44" width="36" height="6" rx="3" />
      </svg>
    </div>
  </div>
{/snippet}

{#snippet stepScore()}
  <div class="score-scene">
    <div class="timer-track"><span class="timer-fill"></span></div>
    <div class="actions">
      <span class="act good">✓ +1</span>
      <span class="act pass">Skip</span>
      <span class="act bad">✕ Buzz</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Describe the top word without letting a banned word slip." {steps} />

<style>
  .card-wrap {
    width: 100%; height: 100%; padding: 6px 12px 6px 38px;
    display: grid; place-items: center;
  }
  .taboo-card {
    width: min(232px, 100%); border-radius: 10px; overflow: hidden;
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
  }
  .target {
    padding: 4px 10px; text-align: center;
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.88rem;
    letter-spacing: 0.08em; line-height: 1.25;
  }
  .bans {
    padding: 6px 8px; display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 5px;
  }
  .ban {
    padding: 2px 7px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-bad) 15%, var(--surface));
    border: 1px solid color-mix(in srgb, var(--c-bad) 45%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 700; font-size: 0.8rem;
    line-height: 1.15; text-decoration: line-through;
    animation: banPulse 3.5s ease-in-out infinite;
    animation-delay: calc(var(--i) * 0.45s);
  }

  .watch-row {
    width: 100%; height: 100%; padding: 6px 10px 6px 36px;
    display: flex; align-items: center; justify-content: center; gap: clamp(8px, 2.5vw, 14px);
  }
  .clue-pill {
    min-width: 0; max-width: 100%;
    padding: 7px 11px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 16%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-good) 55%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: clamp(0.78rem, 2.6vw, 0.88rem);
    line-height: 1.2; text-align: center;
    animation: clueBob 2.8s ease-in-out infinite;
  }
  .check { color: var(--c-good); margin-right: 4px; }
  .buzzer-box {
    flex: none; width: 52px; height: 52px; border-radius: var(--r-md);
    display: grid; place-items: center;
    background: color-mix(in srgb, var(--c-bad) 14%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-bad) 50%, transparent);
    animation: buzzerAlert 2.8s ease-in-out infinite;
  }
  .eye-outline { fill: var(--surface); stroke: var(--text-dim); stroke-width: 1.8; }
  .eye-pupil { fill: var(--c-bad); animation: pupilScan 2.8s ease-in-out infinite; }
  .dome { fill: var(--c-bad); }
  .base { fill: var(--text-dim); }

  .score-scene {
    width: 100%; height: 100%; padding: 10px 10px 10px 36px;
    display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 12px;
  }
  .timer-track {
    width: min(210px, 100%); height: 6px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1px solid var(--line); overflow: hidden;
  }
  .timer-fill {
    display: block; height: 100%; width: 100%; border-radius: var(--r-pill);
    background: var(--accent); transform-origin: left center;
    animation: tickDown 4s linear infinite;
  }
  .actions {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: center;
    gap: clamp(5px, 2vw, 8px); max-width: 100%;
  }
  .act {
    padding: 5px 10px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: clamp(0.76rem, 2.5vw, 0.86rem); line-height: 1.15;
    color: var(--text); white-space: nowrap;
    animation: pillPulse 3.6s ease-in-out infinite;
  }
  .act.good {
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-good);
    animation-delay: 0s;
  }
  .act.pass {
    background: color-mix(in srgb, var(--c-pass) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-pass);
    animation-delay: 1.2s;
  }
  .act.bad {
    background: color-mix(in srgb, var(--c-bad) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-bad);
    animation-delay: 2.4s;
  }

  @keyframes banPulse {
    0%, 100% { opacity: 0.78; transform: scale(1); }
    20% { opacity: 1; transform: scale(1.06); }
    40% { opacity: 0.78; transform: scale(1); }
  }
  @keyframes clueBob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @keyframes buzzerAlert {
    0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--c-bad) 0%, transparent); }
    50% { box-shadow: 0 0 14px color-mix(in srgb, var(--c-bad) calc(35% * var(--glow)), transparent); }
  }
  @keyframes pupilScan {
    0%, 100% { transform: translateX(-2.5px); }
    50% { transform: translateX(1.5px); }
  }
  @keyframes tickDown {
    0% { transform: scaleX(1); }
    90% { transform: scaleX(0.15); }
    100% { transform: scaleX(1); }
  }
  @keyframes pillPulse {
    0%, 100% { transform: scale(1); }
    15% { transform: scale(1.08); }
    32% { transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .ban, .clue-pill, .buzzer-box, .eye-pupil, .timer-fill, .act { animation: none; }
    .timer-fill { transform: scaleX(0.65); }
  }
</style>
