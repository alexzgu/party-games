<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Ask a player for a rank you hold',
      note: 'Pick someone and ask for any rank you already have in your hand.',
      art: askStep,
    },
    {
      title: 'Take their cards — or Go Fish!',
      note: 'If they have it, take every matching card and go again; else draw from the pool.',
      art: fishStep,
    },
    {
      title: 'Collect sets of 4 to score books',
      note: 'Complete all four suits of a rank to lay down a book — most books wins.',
      art: bookStep,
    },
  ];
</script>

{#snippet askStep()}
  <div class="ask-wrap">
    <div class="hand">
      <span class="hcard left"><b>4</b><span>♣</span></span>
      <span class="hcard pick"><b>7</b><span>♠</span></span>
      <span class="hcard right red"><b>K</b><span>♦</span></span>
    </div>
    <div class="speech">
      <span>Got any <b>7s</b>?</span>
    </div>
  </div>
{/snippet}

{#snippet fishStep()}
  <div class="fish-wrap">
    <!-- Outcome A: Opponent hands over 7♥ -->
    <div class="branch take">
      <div class="slide-track">
        <span class="mini-c red slide-card"><b>7</b><span>♥</span></span>
        <span class="dir-arrow">→</span>
      </div>
      <span class="branch-lbl good">Take it!</span>
    </div>

    <span class="or-sep">or</span>

    <!-- Outcome B: Draw from pool deck -->
    <div class="branch pool">
      <div class="deck-stack">
        <span class="deck-base"></span>
        <span class="deck-top">🌊</span>
        <span class="draw-card"><b>?</b></span>
      </div>
      <span class="branch-lbl">🌊 Pool</span>
    </div>
  </div>
{/snippet}

{#snippet bookStep()}
  <div class="book-wrap">
    <div class="book-pill">✨ Book +1</div>
    <div class="set-stage">
      <span class="bcard b1"><b>7</b><span>♠</span></span>
      <span class="bcard red b2"><b>7</b><span>♥</span></span>
      <span class="bcard red b3"><b>7</b><span>♦</span></span>
      <span class="bcard b4"><b>7</b><span>♣</span></span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Ask for ranks you hold, draw from the pool when empty-handed, and lay down books of four." {steps} />

<style>
  /* Step 1: Mini hand holding 7♠ + speech bubble */
  .ask-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 3vw, 16px);
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .hand {
    position: relative;
    flex: none;
    width: 78px;
    height: 68px;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .hcard {
    position: absolute;
    bottom: 2px;
    width: 34px;
    height: 48px;
    border-radius: 7px;
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: 0.86rem;
    transform-origin: bottom center;
  }
  .hcard.red { color: var(--c-bad); }
  .hcard.left { transform: translateX(-22px) rotate(-14deg); }
  .hcard.right { transform: translateX(22px) rotate(14deg); }
  .hcard.pick {
    z-index: 2;
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border: 2px solid var(--accent);
    box-shadow: 0 0 12px color-mix(in srgb, var(--accent) calc(30% * var(--glow)), transparent);
    animation: liftCard 2.8s ease-in-out infinite;
  }
  .speech {
    position: relative;
    min-width: 0;
    max-width: 100%;
    padding: 6px 11px;
    border-radius: var(--r-md) var(--r-md) var(--r-md) 4px;
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border: 1.8px solid var(--accent);
    color: var(--text);
    font-size: clamp(0.8rem, 2.8vw, 0.88rem);
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
    animation: bubblePop 2.8s var(--ease-spring) infinite;
  }
  .speech b {
    color: var(--accent);
    font-weight: 900;
  }

  @keyframes liftCard {
    0%, 100% { transform: translateY(-4px); }
    45%, 65% { transform: translateY(-13px) scale(1.05); }
  }
  @keyframes bubblePop {
    0%, 14% { transform: scale(0.9) translateY(3px); opacity: 0.65; }
    34%, 78% { transform: scale(1) translateY(0); opacity: 1; }
    92%, 100% { transform: scale(0.9) translateY(3px); opacity: 0.65; }
  }

  /* Step 2: Take their card OR Go Fish from pool */
  .fish-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(6px, 2.4vw, 12px);
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .branch {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }
  .slide-track {
    position: relative;
    width: clamp(58px, 18vw, 76px);
    height: 50px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .dir-arrow {
    position: absolute;
    right: 6px;
    color: var(--c-good);
    font-size: 1rem;
    font-weight: 900;
    opacity: 0.7;
  }
  .mini-c {
    width: 34px;
    height: 46px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--c-good) 14%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: 0.86rem;
    box-shadow: 0 0 10px color-mix(in srgb, var(--c-good) calc(24% * var(--glow)), transparent);
  }
  .mini-c.red { color: var(--c-bad); }
  .slide-card {
    animation: slideOver 3.2s var(--ease-out) infinite;
  }

  .or-sep {
    color: var(--text-dim);
    font-size: 0.82rem;
    font-weight: 800;
    text-transform: uppercase;
  }

  .deck-stack {
    position: relative;
    width: clamp(58px, 18vw, 74px);
    height: 50px;
    display: grid;
    place-items: center;
  }
  .deck-base, .deck-top, .draw-card {
    position: absolute;
    width: 34px;
    height: 46px;
    border-radius: 7px;
  }
  .deck-base {
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    transform: translate(-10px, 2px) rotate(-5deg);
  }
  .deck-top {
    background: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk));
    border: 1.6px solid var(--accent);
    display: grid;
    place-items: center;
    font-size: 0.95rem;
    transform: translate(-6px, 0);
  }
  .draw-card {
    background: var(--surface);
    border: 1.8px solid var(--accent);
    color: var(--accent);
    display: grid;
    place-items: center;
    font-size: 0.92rem;
    font-weight: 900;
    box-shadow: 0 4px 10px color-mix(in srgb, var(--accent) calc(24% * var(--glow)), transparent);
    animation: flipPool 3.2s var(--ease-out) infinite;
  }

  .branch-lbl {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    color: var(--text-dim);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.2;
    white-space: nowrap;
  }
  .branch-lbl.good {
    color: var(--c-good);
    border-color: color-mix(in srgb, var(--c-good) 50%, var(--line));
  }

  @keyframes slideOver {
    0%, 10% { transform: translateX(-16px) rotate(-6deg); opacity: 0.4; }
    32%, 56% { transform: translateX(6px) rotate(2deg); opacity: 1; }
    72%, 100% { transform: translateX(14px) rotate(4deg); opacity: 0.35; }
  }
  @keyframes flipPool {
    0%, 44% { transform: translate(-6px, 0) scaleX(0.85); opacity: 0; }
    56% { transform: translate(10px, -6px) scaleX(0.2) rotate(6deg); opacity: 1; }
    70%, 92% { transform: translate(20px, -2px) scaleX(1) rotate(8deg); opacity: 1; }
    100% { transform: translate(20px, -2px) scaleX(1) rotate(8deg); opacity: 0; }
  }

  /* Step 3: 4 matching 7s snapping into a Book +1 stack */
  .book-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .book-pill {
    padding: 2px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    border: 1.6px solid var(--c-gold);
    color: var(--text);
    font-size: 0.82rem;
    font-weight: 800;
    line-height: 1.25;
    box-shadow: 0 0 12px color-mix(in srgb, var(--c-gold) calc(28% * var(--glow)), transparent);
    animation: bookPop 3.2s var(--ease-spring) infinite;
  }
  .set-stage {
    position: relative;
    width: min(170px, 100%);
    height: 50px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .bcard {
    position: absolute;
    width: 34px;
    height: 48px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--c-gold) 12%, var(--bg-sunk));
    border: 1.8px solid var(--c-gold);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: 0.86rem;
    box-shadow: 0 0 10px color-mix(in srgb, var(--c-gold) calc(24% * var(--glow)), transparent);
  }
  .bcard.red { color: var(--c-bad); }
  .b1 { animation: snap1 3.2s var(--ease-spring) infinite; }
  .b2 { animation: snap2 3.2s var(--ease-spring) infinite; }
  .b3 { animation: snap3 3.2s var(--ease-spring) infinite; }
  .b4 { animation: snap4 3.2s var(--ease-spring) infinite; }

  @keyframes snap1 {
    0%, 16%, 90%, 100% { transform: translateX(-60px) rotate(-6deg); }
    40%, 74% { transform: translateX(-18px) rotate(-6deg); }
  }
  @keyframes snap2 {
    0%, 16%, 90%, 100% { transform: translateX(-20px) rotate(-2deg); }
    40%, 74% { transform: translateX(-6px) rotate(-2deg); }
  }
  @keyframes snap3 {
    0%, 16%, 90%, 100% { transform: translateX(20px) rotate(2deg); }
    40%, 74% { transform: translateX(6px) rotate(2deg); }
  }
  @keyframes snap4 {
    0%, 16%, 90%, 100% { transform: translateX(60px) rotate(6deg); }
    40%, 74% { transform: translateX(18px) rotate(6deg); }
  }
  @keyframes bookPop {
    0%, 30% { transform: scale(0.88); opacity: 0.55; }
    46%, 76% { transform: scale(1.06); opacity: 1; }
    90%, 100% { transform: scale(0.88); opacity: 0.55; }
  }

  @media (prefers-reduced-motion: reduce) {
    .hcard.pick, .speech, .slide-card, .draw-card,
    .book-pill, .b1, .b2, .b3, .b4 {
      animation: none;
    }
    .hcard.pick { transform: translateY(-10px); }
    .speech { opacity: 1; transform: none; }
    .slide-card { transform: translateX(4px); opacity: 1; }
    .draw-card { transform: translate(18px, -2px) rotate(8deg); opacity: 1; }
    .book-pill { opacity: 1; transform: none; }
    .b1 { transform: translateX(-24px) rotate(-6deg); }
    .b2 { transform: translateX(-8px) rotate(-2deg); }
    .b3 { transform: translateX(8px) rotate(2deg); }
    .b4 { transform: translateX(24px) rotate(6deg); }
  }
</style>
