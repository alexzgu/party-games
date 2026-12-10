<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Pick a category & value',
      note: 'Bigger numbers mean tougher clues — tap any tile to open it.',
      art: stepBoard,
    },
    {
      title: 'Host reads the clue aloud',
      note: 'Teams race to buzz in or shout out the right answer.',
      art: stepClue,
    },
    {
      title: 'Award points to the winning team',
      note: 'Tap the team that nailed it to add the tile value to their score.',
      art: stepAward,
    },
  ];
</script>

{#snippet stepBoard()}
  <svg class="board-svg" viewBox="0 0 280 104" width="280" height="104" fill="none">
    <!-- Category headers -->
    <text class="cat" x="80" y="16" text-anchor="middle">FILM</text>
    <text class="cat" x="150" y="16" text-anchor="middle">MUSIC</text>
    <text class="cat" x="220" y="16" text-anchor="middle">FOOD</text>

    <!-- Row 1: 100 -->
    <rect class="tile" x="50" y="23" width="60" height="21" rx="5" />
    <text class="val" x="80" y="37" text-anchor="middle">100</text>
    <rect class="tile used" x="120" y="23" width="60" height="21" rx="5" />
    <text class="val used-txt" x="150" y="37" text-anchor="middle">100</text>
    <rect class="tile" x="190" y="23" width="60" height="21" rx="5" />
    <text class="val" x="220" y="37" text-anchor="middle">100</text>

    <!-- Row 2: 200 -->
    <rect class="tile" x="50" y="49" width="60" height="21" rx="5" />
    <text class="val" x="80" y="63" text-anchor="middle">200</text>
    <rect class="tile" x="120" y="49" width="60" height="21" rx="5" />
    <text class="val" x="150" y="63" text-anchor="middle">200</text>
    <rect class="tile" x="190" y="49" width="60" height="21" rx="5" />
    <text class="val" x="220" y="63" text-anchor="middle">200</text>

    <!-- Row 3: 300 (center tile tapped) -->
    <rect class="tile" x="50" y="75" width="60" height="21" rx="5" />
    <text class="val" x="80" y="89" text-anchor="middle">300</text>
    <rect class="tile" x="190" y="75" width="60" height="21" rx="5" />
    <text class="val" x="220" y="89" text-anchor="middle">300</text>

    <g class="picked-tile">
      <rect class="tile hot" x="120" y="75" width="60" height="21" rx="5" />
      <text class="val hot-txt" x="150" y="89" text-anchor="middle">300</text>
    </g>

    <!-- Expanding tap ripple over the 300 tile -->
    <circle class="tap-ring" cx="150" cy="85.5" r="8" />
    <circle class="tap-dot" cx="150" cy="85.5" r="3.2" />
  </svg>
{/snippet}

{#snippet stepClue()}
  <div class="clue-stage">
    <div class="clue-card">
      <span class="clue-val">300</span>
      <span class="clue-text">Purple Titan who snapped half of life.</span>
    </div>
    <div class="buzz-col">
      <span class="buzz-pill">🔔 Buzz!</span>
      <span class="shout-pill">“Thanos!”</span>
    </div>
  </div>
{/snippet}

{#snippet stepAward()}
  <div class="award-stage">
    <div class="team-pill winner">
      <span class="check-dot">✓</span>
      <span class="team-name">Team 1</span>
      <span class="team-pts">600</span>
      <span class="bump">+300</span>
    </div>
    <div class="team-pill">
      <span class="team-name">Team 2</span>
      <span class="team-pts">200</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Pick clues from the board, read them aloud, and award points to the fastest team." {steps} />

<style>
  /* Step 1: 3x3 board */
  .board-svg { width: 100%; height: 100%; max-width: 280px; display: block; }
  .cat {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 9.5px;
    letter-spacing: 0.08em;
    fill: var(--text-dim);
  }
  .tile {
    fill: var(--bg-sunk);
    stroke: var(--line-strong);
    stroke-width: 1.4;
  }
  .tile.used {
    opacity: 0.35;
    stroke: var(--line);
  }
  .val {
    font-family: var(--font-display);
    font-weight: 800;
    font-size: 11px;
    fill: var(--accent);
  }
  .used-txt { fill: var(--text-dim); opacity: 0.55; }

  .picked-tile {
    transform-box: fill-box;
    transform-origin: center;
    animation: tileTap 3s var(--ease-out) infinite;
  }
  .tile.hot {
    fill: color-mix(in srgb, var(--accent) 26%, var(--bg-sunk));
    stroke: var(--accent);
    stroke-width: 2;
  }
  .hot-txt { fill: var(--text); }

  .tap-ring {
    stroke: var(--accent);
    stroke-width: 2;
    transform-box: fill-box;
    transform-origin: center;
    animation: tapRipple 3s var(--ease-out) infinite;
  }
  .tap-dot {
    fill: var(--accent);
    transform-box: fill-box;
    transform-origin: center;
    animation: tapDot 3s var(--ease-out) infinite;
  }

  /* Step 2: Clue card + buzz/shout */
  .clue-stage {
    width: 100%; height: 100%;
    padding: 8px 12px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: 10px;
  }
  .clue-card {
    flex: 1; min-width: 0; max-width: 158px;
    padding: 8px 10px; border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    box-shadow: 0 4px 16px color-mix(in srgb, var(--accent) calc(20% * var(--glow)), transparent);
    display: flex; flex-direction: column; gap: 3px;
    animation: cluePop 3.4s var(--ease-out) infinite;
  }
  .clue-val {
    align-self: flex-start;
    padding: 1px 7px; border-radius: var(--r-pill);
    background: var(--accent); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1.2;
  }
  .clue-text {
    font-family: var(--font-display); font-weight: 700; font-size: 0.8rem;
    color: var(--text); line-height: 1.22;
  }
  .buzz-col {
    display: flex; flex-direction: column; align-items: flex-start; gap: 6px;
  }
  .buzz-pill, .shout-pill {
    padding: 4px 10px; border-radius: var(--r-pill);
    font-family: var(--font-display); font-weight: 800; font-size: 0.82rem;
    line-height: 1.15; white-space: nowrap;
  }
  .buzz-pill {
    background: color-mix(in srgb, var(--c-pass) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-pass) 55%, transparent);
    color: var(--c-pass);
    animation: buzzBounce 3.4s var(--ease-spring) infinite;
  }
  .shout-pill {
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-good) 55%, transparent);
    color: var(--text);
    animation: shoutIn 3.4s var(--ease-out) infinite;
  }

  /* Step 3: Team score bump */
  .award-stage {
    width: 100%; height: 100%;
    padding: 18px 14px 8px 36px;
    display: flex; align-items: center; justify-content: center; gap: 10px;
  }
  .team-pill {
    position: relative;
    padding: 9px 12px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    display: flex; align-items: center; gap: 7px;
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
    color: var(--text-dim); white-space: nowrap;
  }
  .team-pill.winner {
    background: color-mix(in srgb, var(--c-good) 16%, var(--bg-sunk));
    border-color: var(--c-good); color: var(--text);
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-good) calc(30% * var(--glow)), transparent);
    animation: winnerPulse 3s var(--ease-out) infinite;
  }
  .check-dot {
    width: 20px; height: 20px; border-radius: 50%;
    display: grid; place-items: center;
    background: var(--c-good); color: var(--on-accent);
    font-size: 0.8rem; font-weight: 900; line-height: 1;
  }
  .team-pts { color: var(--accent); font-weight: 900; }
  .team-pill.winner .team-pts { color: var(--c-good); }
  .bump {
    position: absolute; top: -18px; right: 6px;
    padding: 2px 8px; border-radius: var(--r-pill);
    background: var(--c-good); color: var(--on-accent);
    font-family: var(--font-display); font-weight: 900; font-size: 0.8rem; line-height: 1.2;
    animation: bumpUp 3s var(--ease-out) infinite;
  }

  @keyframes tileTap {
    0%, 24%, 100% { transform: scale(1); }
    34% { transform: scale(0.92); }
    48%, 74% { transform: scale(1.05); }
    88% { transform: scale(1); }
  }
  @keyframes tapRipple {
    0%, 26% { opacity: 0; transform: scale(0.4); }
    36% { opacity: 0.9; transform: scale(1); }
    64%, 100% { opacity: 0; transform: scale(2.4); }
  }
  @keyframes tapDot {
    0%, 24%, 66%, 100% { opacity: 0; transform: scale(0.5); }
    34%, 52% { opacity: 1; transform: scale(1); }
  }
  @keyframes cluePop {
    0%, 10% { transform: scale(0.92) translateY(4px); opacity: 0.75; }
    24%, 86% { transform: scale(1) translateY(0); opacity: 1; }
    100% { transform: scale(0.92) translateY(4px); opacity: 0.75; }
  }
  @keyframes buzzBounce {
    0%, 28% { transform: scale(0.82); opacity: 0.35; }
    42%, 82% { transform: scale(1); opacity: 1; }
    96%, 100% { transform: scale(0.82); opacity: 0.35; }
  }
  @keyframes shoutIn {
    0%, 44% { transform: translateY(5px) scale(0.86); opacity: 0.25; }
    58%, 84% { transform: translateY(0) scale(1); opacity: 1; }
    96%, 100% { transform: translateY(5px) scale(0.86); opacity: 0.25; }
  }
  @keyframes winnerPulse {
    0%, 100% { transform: scale(1); }
    35%, 65% { transform: scale(1.04); }
  }
  @keyframes bumpUp {
    0%, 18% { opacity: 0; transform: translateY(8px) scale(0.8); }
    36%, 72% { opacity: 1; transform: translateY(-2px) scale(1.05); }
    92%, 100% { opacity: 0; transform: translateY(-8px) scale(0.95); }
  }

  @media (prefers-reduced-motion: reduce) {
    .picked-tile, .tap-ring, .tap-dot, .clue-card, .buzz-pill, .shout-pill, .team-pill.winner, .bump {
      animation: none;
    }
    .tap-ring { opacity: 0.55; transform: scale(1.5); }
    .tap-dot { opacity: 0; }
    .bump { opacity: 1; transform: translateY(-2px); }
  }
</style>
