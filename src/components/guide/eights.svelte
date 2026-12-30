<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Match suit or rank',
      note: 'Play any card matching the top card’s suit or rank — or draw from the stock.',
      art: matchStep,
    },
    {
      title: 'Play an 8 to switch suits',
      note: '8s are wild! Action cards add +2 stacks (2), Skip (J), and Reverse (Q).',
      art: wildStep,
    },
    {
      title: 'Empty your hand first',
      note: 'Hit Last Card and go out to score every card left in opponents’ hands.',
      art: winStep,
    },
  ];
</script>

{#snippet matchStep()}
  <div class="match-wrap">
    <div class="pile-box">
      <span class="gcard base red"><b>7</b><span>♥</span></span>
      <span class="gcard land red"><b>K</b><span>♥</span></span>
    </div>
    <span class="arrow">or</span>
    <div class="pile-box">
      <span class="gcard base red"><b>7</b><span>♥</span></span>
      <span class="gcard land2"><b>7</b><span>♠</span></span>
    </div>
  </div>
{/snippet}

{#snippet wildStep()}
  <div class="wild-wrap">
    <div class="eight-card">
      <span class="wild-tag">Wild</span>
      <b>8</b><span>♠</span>
    </div>
    <div class="suit-wheel">
      <span class="sp">♠</span>
      <span class="sp red pick">♥</span>
      <span class="sp red">♦</span>
      <span class="sp">♣</span>
    </div>
  </div>
{/snippet}

{#snippet winStep()}
  <div class="win-wrap">
    <div class="mini-hand">
      <span class="mcard m1"><b>9</b><span>♣</span></span>
      <span class="mcard m2 red"><b>Q</b><span>♦</span></span>
      <span class="mcard m3"><b>A</b><span>♠</span></span>
    </div>
    <div class="last-pill">🎱 Last card! → +68 pts</div>
  </div>
{/snippet}

<GuideSteps summary="Match the top card’s suit or rank, drop wild 8s to switch suits, and empty your hand first." {steps} />

<style>
  /* Step 1: Match suit or rank */
  .match-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 3vw, 16px);
    padding: 4px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .pile-box {
    position: relative;
    width: 64px;
    height: 62px;
    display: grid;
    place-items: center;
  }
  .arrow {
    color: var(--text-dim);
    font-size: 0.82rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .gcard {
    position: absolute;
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
    font-size: 0.88rem;
  }
  .gcard.red { color: var(--c-bad); }
  .gcard.base {
    transform: translate(-10px, 4px) rotate(-6deg);
    opacity: 0.72;
  }
  .gcard.land, .gcard.land2 {
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border: 2px solid var(--accent);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) calc(28% * var(--glow)), transparent);
  }
  .gcard.land { animation: dropSuit 3.2s var(--ease-out) infinite; }
  .gcard.land2 { animation: dropRank 3.2s var(--ease-out) infinite; }

  @keyframes dropSuit {
    0%, 14% { transform: translate(24px, -18px) rotate(12deg); opacity: 0; }
    30%, 82% { transform: translate(8px, -2px) rotate(5deg); opacity: 1; }
    94%, 100% { transform: translate(8px, -2px) rotate(5deg); opacity: 0; }
  }
  @keyframes dropRank {
    0%, 34% { transform: translate(24px, -18px) rotate(12deg); opacity: 0; }
    50%, 86% { transform: translate(8px, -2px) rotate(5deg); opacity: 1; }
    96%, 100% { transform: translate(8px, -2px) rotate(5deg); opacity: 0; }
  }

  /* Step 2: Wild 8 + 4-suit picker */
  .wild-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(10px, 3vw, 18px);
    padding: 10px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .eight-card {
    position: relative;
    width: 40px;
    height: 54px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--accent) 22%, var(--bg-sunk));
    border: 2px solid var(--accent);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: 0.96rem;
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(34% * var(--glow)), transparent);
    animation: wildFloat 2.8s ease-in-out infinite;
  }
  .wild-tag {
    position: absolute;
    top: -13px;
    left: 50%;
    transform: translateX(-50%);
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.1;
  }
  .suit-wheel {
    display: grid;
    grid-template-columns: repeat(2, 32px);
    gap: 5px;
  }
  .sp {
    width: 32px;
    height: 28px;
    border-radius: 7px;
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    color: var(--text);
    display: grid;
    place-items: center;
    font-size: 0.98rem;
  }
  .sp.red { color: var(--c-bad); }
  .sp.pick {
    border-color: var(--c-gold);
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    animation: suitPulse 2.8s ease-in-out infinite;
  }

  @keyframes wildFloat {
    0%, 100% { transform: translateY(0) rotate(-3deg); }
    50% { transform: translateY(-5px) rotate(3deg); }
  }
  @keyframes suitPulse {
    0%, 28%, 100% { transform: scale(1); box-shadow: none; }
    52%, 74% { transform: scale(1.14); box-shadow: 0 0 12px color-mix(in srgb, var(--c-gold) calc(40% * var(--glow)), transparent); }
  }

  /* Step 3: Empty hand & score */
  .win-wrap {
    position: relative;
    width: min(230px, 100%);
    height: 82px;
    display: grid;
    place-items: center;
    padding: 0 10px 0 36px;
    font-family: var(--font-display);
  }
  .mini-hand {
    grid-area: 1 / 1;
    position: relative;
    width: 96px;
    height: 54px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .mcard {
    position: absolute;
    width: 32px;
    height: 44px;
    border-radius: 7px;
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1;
    font-size: 0.84rem;
    transform-origin: bottom center;
  }
  .mcard.red { color: var(--c-bad); }
  .m1 { transform: translateX(-18px) rotate(-14deg); animation: fly1 3.4s ease-in-out infinite; }
  .m2 { transform: translateX(0) rotate(0deg); animation: fly2 3.4s ease-in-out infinite; }
  .m3 { transform: translateX(18px) rotate(14deg); animation: fly3 3.4s ease-in-out infinite; }

  .last-pill {
    grid-area: 1 / 1;
    position: relative;
    padding: 6px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    font-size: clamp(0.78rem, 2.8vw, 0.86rem);
    font-weight: 800;
    text-align: center;
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-good) calc(28% * var(--glow)), transparent);
    animation: popWin 3.4s var(--ease-spring) infinite;
  }

  @keyframes fly1 {
    0%, 12% { opacity: 1; transform: translateX(-18px) rotate(-14deg); }
    24%, 90% { opacity: 0; transform: translate(-32px, -26px) rotate(-26deg); }
    100% { opacity: 1; transform: translateX(-18px) rotate(-14deg); }
  }
  @keyframes fly2 {
    0%, 24% { opacity: 1; transform: translateX(0) rotate(0deg); }
    36%, 90% { opacity: 0; transform: translate(0, -30px) rotate(-8deg); }
    100% { opacity: 1; transform: translateX(0) rotate(0deg); }
  }
  @keyframes fly3 {
    0%, 36% { opacity: 1; transform: translateX(18px) rotate(14deg); }
    48%, 90% { opacity: 0; transform: translate(32px, -26px) rotate(26deg); }
    100% { opacity: 1; transform: translateX(18px) rotate(14deg); }
  }
  @keyframes popWin {
    0%, 44% { opacity: 0; transform: scale(0.78); }
    56%, 84% { opacity: 1; transform: scale(1); }
    94%, 100% { opacity: 0; transform: scale(0.88); }
  }

  @media (prefers-reduced-motion: reduce) {
    .gcard.land, .gcard.land2, .eight-card, .sp.pick, .m1, .m2, .m3, .last-pill {
      animation: none;
    }
    .gcard.land, .gcard.land2 { transform: translate(8px, -2px) rotate(5deg); opacity: 1; }
    .mini-hand { opacity: 0.25; }
    .last-pill { opacity: 1; transform: scale(1); }
  }
</style>
