<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: '2s are highest · 3♦ starts',
      note: 'Ranks climb from 3 up to A, then 2 on top (♦ < ♣ < ♥ < ♠).',
      art: rankStep,
    },
    {
      title: 'Beat the table or pass',
      note: 'Play a stronger combo of the same size, or pass until the next trick.',
      art: beatStep,
    },
    {
      title: 'First empty hand wins the deal',
      note: 'Win a point for every card the others still hold. Most points after 1, 3 or 5 deals wins.',
      art: winStep,
    },
  ];
</script>

{#snippet rankStep()}
  <div class="rank-wrap">
    <div class="rank-card start">
      <span class="badge-mini">Go</span>
      <b>3</b><span class="suit red">♦</span>
    </div>
    <span class="sep">&lt;</span>
    <span class="dots">…</span>
    <span class="sep">&lt;</span>
    <div class="rank-card">
      <b>A</b><span class="suit">♣</span>
    </div>
    <span class="sep">&lt;</span>
    <div class="rank-card king">
      <svg class="crown" viewBox="0 0 24 16" aria-hidden="true">
        <path
          d="M2 13 L4 4 L9 9 L12 2 L15 9 L20 4 L22 13 Z"
          fill="var(--c-gold)"
          stroke="var(--bg-sunk)"
          stroke-width="1.2"
          stroke-linejoin="round"
        />
      </svg>
      <b>2</b><span class="suit">♠</span>
    </div>
  </div>
{/snippet}

{#snippet beatStep()}
  <div class="table-wrap">
    <div class="felt">
      <div class="pair base">
        <span class="tcard"><b>9</b><span>♣</span></span>
        <span class="tcard red"><b>9</b><span>♦</span></span>
      </div>
      <div class="pair topper">
        <span class="tcard red hi"><b>K</b><span>♥</span></span>
        <span class="tcard hi"><b>K</b><span>♠</span></span>
      </div>
    </div>
    <span class="pass-pill">Pass</span>
  </div>
{/snippet}

{#snippet winStep()}
  <div class="win-wrap">
    <div class="fan">
      <span class="fcard f1"></span>
      <span class="fcard f2"></span>
      <span class="fcard f3"></span>
      <span class="fcard f4"></span>
    </div>
    <div class="win-pill">0 cards · Deal won! 🏆</div>
  </div>
{/snippet}

<GuideSteps summary="Empty your hand first and win a point for every card the others are stuck with." {steps} />

<style>
  /* Step 1: 2s highest, 3♦ starts */
  .rank-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(3px, 1.4vw, 7px);
    padding: 12px 10px 4px 36px;
    font-family: var(--font-display);
  }
  .sep, .dots {
    color: var(--text-dim);
    font-size: 0.9rem;
    font-weight: 800;
  }
  .rank-card {
    position: relative;
    width: clamp(32px, 9vw, 38px);
    height: 48px;
    border-radius: 8px;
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
  .rank-card .suit.red { color: var(--c-bad); }
  .rank-card.start {
    border-color: var(--c-good);
    color: var(--c-bad);
  }
  .badge-mini {
    position: absolute;
    top: -14px;
    left: 50%;
    transform: translateX(-50%);
    padding: 1px 6px;
    border-radius: var(--r-pill);
    background: var(--c-good);
    color: var(--on-accent);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.1;
  }
  .rank-card.king {
    width: clamp(35px, 10vw, 42px);
    height: 52px;
    background: color-mix(in srgb, var(--accent) 20%, var(--bg-sunk));
    border: 2px solid var(--accent);
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) calc(34% * var(--glow)), transparent);
    animation: crownFloat 2.4s ease-in-out infinite;
  }
  .crown {
    position: absolute;
    top: -15px;
    left: 50%;
    transform: translateX(-50%);
    width: 24px;
    height: 16px;
  }

  @keyframes crownFloat {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-4px) scale(1.05); }
  }

  /* Step 2: Beat the table or pass */
  .table-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(8px, 2.5vw, 14px);
    padding: 6px 10px 6px 36px;
    font-family: var(--font-display);
  }
  .felt {
    position: relative;
    width: min(124px, 60%);
    height: 76px;
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--bg-sunk) 78%, var(--surface));
    border: 1.5px dashed var(--line-strong);
    display: grid;
    place-items: center;
  }
  .pair {
    position: absolute;
    display: flex;
    gap: 4px;
  }
  .pair.base {
    transform: translate(-10px, 6px) rotate(-5deg);
    animation: baseDim 3.4s ease-in-out infinite;
  }
  .pair.topper {
    animation: slamTop 3.4s var(--ease-out) infinite;
  }
  .tcard {
    width: 34px;
    height: 46px;
    border-radius: 7px;
    background: var(--surface);
    border: 1.6px solid var(--line-strong);
    color: var(--text);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    line-height: 1.05;
    font-size: 0.86rem;
  }
  .tcard.red { color: var(--c-bad); }
  .tcard.hi {
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-sunk));
    border-color: var(--accent);
    box-shadow: 0 4px 12px color-mix(in srgb, var(--accent) calc(26% * var(--glow)), transparent);
  }
  .pass-pill {
    padding: 5px 12px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    color: var(--text-dim);
    font-size: 0.82rem;
    font-weight: 700;
    animation: passBlink 3.4s ease-in-out infinite;
  }

  @keyframes slamTop {
    0%, 22% { transform: translate(42px, -24px) rotate(12deg) scale(1.06); opacity: 0; }
    38% { transform: translate(8px, -4px) rotate(4deg) scale(1); opacity: 1; }
    78% { transform: translate(8px, -4px) rotate(4deg) scale(1); opacity: 1; }
    92%, 100% { transform: translate(8px, -4px) rotate(4deg) scale(0.95); opacity: 0; }
  }
  @keyframes baseDim {
    0%, 28%, 92%, 100% { opacity: 1; }
    42%, 78% { opacity: 0.55; }
  }
  @keyframes passBlink {
    0%, 60%, 100% { border-color: var(--line-strong); color: var(--text-dim); }
    74% { border-color: var(--c-pass); color: var(--c-pass); }
  }

  /* Step 3: Empty hand wins */
  .win-wrap {
    position: relative;
    width: min(220px, 100%);
    max-width: 100%;
    height: 84px;
    display: grid;
    place-items: center;
    padding: 0 10px 0 36px;
  }
  .fan {
    position: relative;
    width: 110px;
    height: 58px;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .fcard {
    position: absolute;
    width: 30px;
    height: 44px;
    border-radius: 7px;
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    transform-origin: bottom center;
  }
  .f1 { transform: translateX(-22px) rotate(-16deg); animation: shed1 3.6s ease-in-out infinite; }
  .f2 { transform: translateX(-7px) rotate(-5deg); animation: shed2 3.6s ease-in-out infinite; }
  .f3 { transform: translateX(7px) rotate(5deg); animation: shed3 3.6s ease-in-out infinite; }
  .f4 { transform: translateX(22px) rotate(16deg); animation: shed4 3.6s ease-in-out infinite; }

  .win-pill {
    position: relative;
    grid-area: 1 / 1;
    max-width: 100%;
    padding: 6px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    font-family: var(--font-display);
    font-size: clamp(0.78rem, 2.8vw, 0.86rem);
    font-weight: 800;
    text-align: center;
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-good) calc(28% * var(--glow)), transparent);
    animation: winPop 3.6s var(--ease-spring) infinite;
  }
  .fan {
    grid-area: 1 / 1;
  }

  @keyframes shed1 {
    0%, 10% { opacity: 1; transform: translateX(-22px) rotate(-16deg); }
    22%, 90% { opacity: 0; transform: translate(-36px, -28px) rotate(-28deg); }
    100% { opacity: 1; transform: translateX(-22px) rotate(-16deg); }
  }
  @keyframes shed2 {
    0%, 18% { opacity: 1; transform: translateX(-7px) rotate(-5deg); }
    30%, 90% { opacity: 0; transform: translate(-12px, -32px) rotate(-12deg); }
    100% { opacity: 1; transform: translateX(-7px) rotate(-5deg); }
  }
  @keyframes shed3 {
    0%, 26% { opacity: 1; transform: translateX(7px) rotate(5deg); }
    38%, 90% { opacity: 0; transform: translate(14px, -32px) rotate(14deg); }
    100% { opacity: 1; transform: translateX(7px) rotate(5deg); }
  }
  @keyframes shed4 {
    0%, 34% { opacity: 1; transform: translateX(22px) rotate(16deg); }
    46%, 90% { opacity: 0; transform: translate(38px, -28px) rotate(28deg); }
    100% { opacity: 1; transform: translateX(22px) rotate(16deg); }
  }
  @keyframes winPop {
    0%, 44% { opacity: 0; transform: scale(0.75); }
    56%, 84% { opacity: 1; transform: scale(1); }
    94%, 100% { opacity: 0; transform: scale(0.85); }
  }

  @media (prefers-reduced-motion: reduce) {
    .rank-card.king, .pair.base, .pair.topper, .pass-pill,
    .f1, .f2, .f3, .f4, .win-pill {
      animation: none;
    }
    .pair.topper { transform: translate(8px, -4px) rotate(4deg); opacity: 1; }
    .pair.base { opacity: 0.65; }
    .fan { opacity: 0.25; }
    .win-pill { opacity: 1; transform: scale(1); }
  }
</style>
