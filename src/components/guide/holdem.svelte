<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: '2 private cards + 5 on the table',
      note: 'Your 2 hole cards stay hidden on your phone while 5 community cards deal face up.',
      art: dealStep,
    },
    {
      title: 'Check, Call, Raise, or Fold',
      note: 'Match the bet to stay in, raise the pot, or fold to sit out the hand.',
      art: betStep,
    },
    {
      title: 'Best 5-card hand takes the pot',
      note: 'Use any mix of your 2 hole cards and the 5 table cards at showdown.',
      art: showdownStep,
    },
  ];
</script>

{#snippet dealStep()}
  <svg class="scene" viewBox="0 0 280 112" aria-hidden="true">
    <!-- Private phone tray (clear of top-left step badge) -->
    <rect
      x="38" y="18" width="66" height="78" rx="11"
      fill="var(--bg-sunk)" stroke="var(--accent)" stroke-width="1.6"
    />
    <text x="71" y="34" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--accent)">🔒 Yours</text>

    <!-- 2 private hole cards -->
    <g transform="translate(45, 42) rotate(-5 14 20)">
      <rect width="26" height="38" rx="5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text)">A</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♠</text>
    </g>
    <g transform="translate(71, 44) rotate(5 14 20)">
      <rect width="26" height="38" rx="5" fill="var(--surface)" stroke="var(--accent)" stroke-width="1.5" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text)">K</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♠</text>
    </g>

    <!-- Plus sign -->
    <text x="115" y="64" text-anchor="middle" font-size="16" font-weight="800" fill="var(--text-dim)">+</text>

    <!-- 5 table community cards: Flop (3), Turn (1), River (1) -->
    <text x="197" y="30" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-dim)">Table (Flop · Turn · River)</text>

    <g class="board b1" transform="translate(126, 40)">
      <rect width="26" height="38" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text)">Q</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♠</text>
    </g>
    <g class="board b2" transform="translate(155, 40)">
      <rect width="26" height="38" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text)">J</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♠</text>
    </g>
    <g class="board b3" transform="translate(184, 40)">
      <rect width="26" height="38" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
      <text x="13" y="16" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--text)">10</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♠</text>
    </g>
    <g class="board b4" transform="translate(213, 40)">
      <rect width="26" height="38" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--c-bad)">4</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--c-bad)">♦</text>
    </g>
    <g class="board b5" transform="translate(242, 40)">
      <rect width="26" height="38" rx="5" fill="var(--bg-sunk)" stroke="var(--line-strong)" stroke-width="1.4" />
      <text x="13" y="16" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text)">2</text>
      <text x="13" y="31" text-anchor="middle" font-size="12" fill="var(--text)">♣</text>
    </g>
  </svg>
{/snippet}

{#snippet betStep()}
  <div class="bet-wrap">
    <div class="pot-zone">
      <svg class="chips-svg" viewBox="0 0 220 50" aria-hidden="true">
        <!-- Sliding left chip -->
        <g class="chip chip-l">
          <circle cx="38" cy="28" r="11" fill="var(--c-gold)" stroke="var(--bg-sunk)" stroke-width="2" />
          <circle cx="38" cy="28" r="6.5" fill="none" stroke="var(--bg-sunk)" stroke-width="1.6" stroke-dasharray="3 2.5" />
        </g>
        <!-- Sliding right chip -->
        <g class="chip chip-r">
          <circle cx="182" cy="28" r="11" fill="var(--accent)" stroke="var(--bg-sunk)" stroke-width="2" />
          <circle cx="182" cy="28" r="6.5" fill="none" stroke="var(--bg-sunk)" stroke-width="1.6" stroke-dasharray="3 2.5" />
        </g>
        <!-- Center pot pill -->
        <g class="pot-pile">
          <rect x="78" y="10" width="64" height="30" rx="15" fill="var(--bg-sunk)" stroke="var(--c-gold)" stroke-width="1.6" />
          <circle cx="94" cy="25" r="7.5" fill="var(--c-gold)" stroke="var(--bg-sunk)" stroke-width="1.4" />
          <circle cx="94" cy="25" r="4" fill="none" stroke="var(--bg-sunk)" stroke-width="1.2" stroke-dasharray="2 2" />
          <text x="120" y="29" text-anchor="middle" font-size="12" font-weight="800" fill="var(--text)">Pot</text>
        </g>
      </svg>
    </div>
    <div class="actions">
      <span class="act fold">Fold</span>
      <span class="act check">Check</span>
      <span class="act call">Call</span>
      <span class="act raise">Raise</span>
    </div>
  </div>
{/snippet}

{#snippet showdownStep()}
  <div class="showdown-wrap">
    <div class="pot-badge">🏆 Pot!</div>
    <div class="royal">
      <span class="rcard r1"><b>10</b><span>♠</span></span>
      <span class="rcard r2"><b>J</b><span>♠</span></span>
      <span class="rcard r3"><b>Q</b><span>♠</span></span>
      <span class="rcard r4"><b>K</b><span>♠</span></span>
      <span class="rcard r5"><b>A</b><span>♠</span></span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Combine your two hole cards with five community cards to take the pot." {steps} />

<style>
  .scene {
    width: 100%;
    height: 100%;
    max-width: 310px;
    display: block;
    font-family: var(--font-display);
  }

  /* Step 1: Community cards dealing */
  .board {
    animation: dealBoard 4s ease-in-out infinite;
  }
  .b1 { animation-name: dealFlop; }
  .b2 { animation-name: dealFlop; animation-delay: 0.08s; }
  .b3 { animation-name: dealFlop; animation-delay: 0.16s; }
  .b4 { animation-name: dealTurn; }
  .b5 { animation-name: dealRiver; }

  @keyframes dealFlop {
    0%, 10% { opacity: 0.25; }
    22%, 88% { opacity: 1; }
    96%, 100% { opacity: 0.25; }
  }
  @keyframes dealTurn {
    0%, 34% { opacity: 0.2; }
    46%, 88% { opacity: 1; }
    96%, 100% { opacity: 0.2; }
  }
  @keyframes dealRiver {
    0%, 54% { opacity: 0.2; }
    66%, 88% { opacity: 1; }
    96%, 100% { opacity: 0.2; }
  }

  /* Step 2: Betting actions + chips */
  .bet-wrap {
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .pot-zone {
    width: min(220px, 100%);
    height: 44px;
  }
  .chips-svg {
    width: 100%;
    height: 100%;
    display: block;
  }
  .chip-l {
    animation: slideLeft 2.8s var(--ease-out) infinite;
  }
  .chip-r {
    animation: slideRight 2.8s var(--ease-out) infinite;
  }
  .pot-pile {
    transform-box: fill-box;
    transform-origin: center;
    animation: potBump 2.8s ease-in-out infinite;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: clamp(4px, 1.6vw, 7px);
    max-width: 100%;
  }
  .act {
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    color: var(--text-dim);
    font-size: clamp(0.74rem, 2.5vw, 0.8rem);
    font-weight: 800;
    line-height: 1.2;
  }
  .act.fold {
    color: var(--c-bad);
    border-color: color-mix(in srgb, var(--c-bad) 45%, var(--line));
  }
  .act.check, .act.call {
    color: var(--text);
  }
  .act.raise {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
    animation: raiseGlow 2.8s ease-in-out infinite;
  }

  @keyframes slideLeft {
    0%, 15% { transform: translateX(0); opacity: 0; }
    26% { transform: translateX(4px); opacity: 1; }
    56% { transform: translateX(52px); opacity: 1; }
    68%, 100% { transform: translateX(56px); opacity: 0; }
  }
  @keyframes slideRight {
    0%, 24% { transform: translateX(0); opacity: 0; }
    35% { transform: translateX(-4px); opacity: 1; }
    64% { transform: translateX(-52px); opacity: 1; }
    76%, 100% { transform: translateX(-56px); opacity: 0; }
  }
  @keyframes potBump {
    0%, 48%, 100% { transform: scale(1); }
    60% { transform: scale(1.08); }
    74% { transform: scale(1); }
  }
  @keyframes raiseGlow {
    0%, 100% { transform: scale(1); }
    35% { transform: scale(1.08); }
    60% { transform: scale(1); }
  }

  /* Step 3: Royal flush showdown */
  .showdown-wrap {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .pot-badge {
    padding: 2px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    border: 1.5px solid var(--c-gold);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 800;
    line-height: 1.25;
    animation: badgeBob 2.6s ease-in-out infinite;
  }
  .royal {
    display: flex;
    gap: clamp(3px, 1.4vw, 5px);
    max-width: 100%;
  }
  .rcard {
    width: clamp(28px, 8.5vw, 34px);
    height: 46px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border: 1.8px solid var(--accent);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: clamp(0.76rem, 2.5vw, 0.84rem);
    box-shadow: 0 0 10px color-mix(in srgb, var(--accent) calc(26% * var(--glow)), transparent);
    animation: waveCard 2.6s ease-in-out infinite;
  }
  .r1 { animation-delay: 0s; }
  .r2 { animation-delay: 0.1s; }
  .r3 { animation-delay: 0.2s; }
  .r4 { animation-delay: 0.3s; }
  .r5 { animation-delay: 0.4s; }

  @keyframes waveCard {
    0%, 100% { transform: translateY(0); border-color: var(--accent); }
    35% { transform: translateY(-5px); border-color: var(--c-gold); }
    65% { transform: translateY(0); border-color: var(--accent); }
  }
  @keyframes badgeBob {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-2px); }
  }

  @media (prefers-reduced-motion: reduce) {
    .board, .chip-l, .chip-r, .pot-pile, .act.raise, .pot-badge, .rcard {
      animation: none;
    }
    .board { opacity: 1; }
    .chip-l, .chip-r { opacity: 1; }
  }
</style>
