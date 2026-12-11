<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Pass 1 card right each beat',
      note: 'Pick a card before the beat — everyone rotates clockwise together.',
      art: passStep,
    },
    {
      title: 'Hit four of a kind',
      note: 'Match 4 of the same rank to unlock the spoon scramble.',
      art: matchStep,
    },
    {
      title: 'Race to grab a spoon',
      note: 'N − 1 spoons in the middle — last player takes a letter of S‑P‑O‑O‑N.',
      art: grabStep,
    },
  ];
</script>

{#snippet passStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <!-- Clockwise pass arc -->
    <path
      class="arc"
      d="M 154 28 C 178 12, 214 14, 232 34"
      fill="none"
      stroke="var(--accent)"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-dasharray="4 4"
    />
    <path
      class="arrow-head"
      d="M 225 33 L 234 36 L 233 26"
      fill="none"
      stroke="var(--accent)"
      stroke-width="2.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <!-- Fresh incoming card sliding into slot 1 -->
    <g class="card-in">
      <rect x="20" y="44" width="36" height="50" rx="7" fill="var(--bg-sunk)" stroke="var(--c-good)" stroke-width="1.8" />
      <text x="38" y="65" text-anchor="middle" font-size="13" font-weight="800" fill="var(--text)">7</text>
      <text x="38" y="83" text-anchor="middle" font-size="14" fill="var(--text)">♣</text>
    </g>

    <!-- 7♠ and 7♥ shift right one slot as 4♣ passes out -->
    <g class="shift-right">
      <g transform="translate(62, 44)">
        <rect width="36" height="50" rx="7" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.6" />
        <text x="18" y="21" text-anchor="middle" font-size="13" font-weight="800" fill="var(--text)">7</text>
        <text x="18" y="39" text-anchor="middle" font-size="14" fill="var(--text)">♠</text>
      </g>
      <g transform="translate(104, 44)">
        <rect width="36" height="50" rx="7" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.6" />
        <text x="18" y="21" text-anchor="middle" font-size="13" font-weight="800" fill="var(--c-bad)">7</text>
        <text x="18" y="39" text-anchor="middle" font-size="14" fill="var(--c-bad)">♥</text>
      </g>
    </g>

    <!-- 7♦ holds rightmost slot -->
    <g transform="translate(188, 44)">
      <rect width="36" height="50" rx="7" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.6" />
      <text x="18" y="21" text-anchor="middle" font-size="13" font-weight="800" fill="var(--c-bad)">7</text>
      <text x="18" y="39" text-anchor="middle" font-size="14" fill="var(--c-bad)">♦</text>
    </g>

    <!-- 4♣ lifting and sliding smoothly right along the clockwise arc -->
    <g class="card-out">
      <rect x="146" y="44" width="36" height="50" rx="7" fill="var(--bg-sunk)" stroke="var(--accent)" stroke-width="2" />
      <text x="164" y="65" text-anchor="middle" font-size="13" font-weight="800" fill="var(--text)">4</text>
      <text x="164" y="83" text-anchor="middle" font-size="14" fill="var(--text)">♣</text>
    </g>
  </svg>
{/snippet}

{#snippet matchStep()}
  <div class="match-wrap">
    <div class="spark-pill">✨ 4 of a kind!</div>
    <div class="quad">
      <span class="mini-card c1"><b>7</b><span>♠</span></span>
      <span class="mini-card red c2"><b>7</b><span>♥</span></span>
      <span class="mini-card red c3"><b>7</b><span>♦</span></span>
      <span class="mini-card c4"><b>7</b><span>♣</span></span>
    </div>
  </div>
{/snippet}

{#snippet grabStep()}
  <div class="grab-wrap">
    <div class="spoons-row">
      <div class="spoon-slot s1">
        <span class="spoon-icon">🥄</span>
      </div>
      <div class="spoon-slot s2 hot">
        <span class="grab-pill">GRAB!</span>
        <span class="spoon-icon">🥄</span>
      </div>
      <div class="spoon-slot s3">
        <span class="spoon-icon">🥄</span>
      </div>
    </div>
    <div class="letters">
      <span class="letter hit">S</span>
      <span class="letter">P</span>
      <span class="letter">O</span>
      <span class="letter">O</span>
      <span class="letter">N</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Pass one card per beat until you hit four of a kind, then race to grab a spoon." {steps} />

<style>
  .scene {
    width: 100%;
    height: 100%;
    max-width: 310px;
    display: block;
    font-family: var(--font-display);
  }

  /* Step 1: Pass 1 card right */
  .arc {
    animation: dashFlow 3.2s linear infinite;
  }
  .card-out {
    transform-box: fill-box;
    transform-origin: center;
    animation: passRight 3.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  .card-in {
    transform-box: fill-box;
    transform-origin: center;
    animation: slideFresh 3.2s var(--ease-out) infinite;
  }
  .shift-right {
    animation: shiftOver 3.2s var(--ease-out) infinite;
  }

  @keyframes dashFlow {
    to { stroke-dashoffset: -32; }
  }
  @keyframes passRight {
    0%, 14% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
    30% { transform: translate(12px, -16px) rotate(6deg); opacity: 1; }
    58% { transform: translate(98px, -10px) rotate(14deg); opacity: 0; }
    60%, 84% { transform: translate(0, 6px) rotate(0deg); opacity: 0; }
    94%, 100% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
  }
  @keyframes slideFresh {
    0%, 30% { transform: translate(0, 0) rotate(-6deg); opacity: 0; }
    52%, 78% { transform: translate(42px, 0) rotate(0deg); opacity: 1; }
    88%, 100% { transform: translate(42px, 0) rotate(0deg); opacity: 0; }
  }
  @keyframes shiftOver {
    0%, 28% { transform: translateX(0); }
    50%, 78% { transform: translateX(42px); }
    92%, 100% { transform: translateX(0); }
  }

  /* Step 2: Four of a kind */
  .match-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 4px 10px 4px 36px;
  }
  .spark-pill {
    padding: 2px 10px;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.25;
    animation: sparkPulse 2.4s ease-in-out infinite;
  }
  .quad {
    display: flex;
    gap: 6px;
  }
  .mini-card {
    width: 36px;
    height: 48px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--c-gold) 14%, var(--bg-sunk));
    border: 1.8px solid var(--c-gold);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-family: var(--font-display);
    font-size: 0.88rem;
    box-shadow: 0 0 12px color-mix(in srgb, var(--c-gold) calc(28% * var(--glow)), transparent);
    animation: cardPop 2.4s ease-in-out infinite;
  }
  .mini-card.red { color: var(--c-bad); }
  .mini-card.c1 { animation-delay: 0s; }
  .mini-card.c2 { animation-delay: 0.12s; }
  .mini-card.c3 { animation-delay: 0.24s; }
  .mini-card.c4 { animation-delay: 0.36s; }

  @keyframes sparkPulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.07); }
  }
  @keyframes cardPop {
    0%, 100% { transform: translateY(0); }
    35% { transform: translateY(-5px); }
    65% { transform: translateY(0); }
  }

  /* Step 3: Race to grab a spoon */
  .grab-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 4px 10px 4px 36px;
  }
  .spoons-row {
    display: flex;
    align-items: flex-end;
    gap: 12px;
    padding-top: 12px;
  }
  .spoon-slot {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    display: grid;
    place-items: center;
    animation: spoonLight 2.4s ease-in-out infinite;
  }
  .spoon-slot.s1 { animation-delay: 0s; }
  .spoon-slot.s2 { animation-delay: 0.25s; }
  .spoon-slot.s3 { animation-delay: 0.5s; }
  .spoon-slot.hot {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(32% * var(--glow)), transparent);
  }
  .spoon-icon {
    font-size: 1.25rem;
    line-height: 1;
    display: inline-block;
    transform: rotate(-20deg);
  }
  .grab-pill {
    position: absolute;
    top: -15px;
    left: 50%;
    transform: translateX(-50%);
    padding: 1px 8px;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
    animation: grabPulse 1.3s ease-in-out infinite;
  }
  .letters {
    display: flex;
    gap: 5px;
  }
  .letter {
    width: 22px;
    height: 22px;
    border-radius: 6px;
    background: var(--bg-sunk);
    border: 1px solid var(--line);
    color: var(--text-dim);
    display: grid;
    place-items: center;
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }
  .letter.hit {
    background: color-mix(in srgb, var(--c-bad) 20%, var(--bg-sunk));
    border-color: var(--c-bad);
    color: var(--c-bad);
  }

  @keyframes spoonLight {
    0%, 100% { transform: translateY(0); }
    45% { transform: translateY(-4px); }
  }
  @keyframes grabPulse {
    0%, 100% { transform: translateX(-50%) scale(1); }
    50% { transform: translateX(-50%) scale(1.1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .arc, .card-out, .card-in, .shift-right,
    .spark-pill, .mini-card, .spoon-slot, .grab-pill {
      animation: none;
    }
    .card-in { opacity: 0; }
    .card-out { transform: translate(10px, -8px) rotate(6deg); }
  }
</style>
