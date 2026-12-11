<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Draw your fighter from a title',
      note: 'Sketch a wild champion to match your prompt before the timer runs out.',
      art: drawStep,
    },
    {
      title: 'Draw a challenger, then vote',
      note: 'Draw a challenger for someone else’s fighter without seeing its title. Everyone but the two artists votes.',
      art: vsStep,
    },
    {
      title: 'Split the prize by votes',
      note: 'Each fighter earns its share of the prize. The challenger gets 10% extra on their share. Highest total wins.',
      art: crownStep,
    },
  ];
</script>

{#snippet drawStep()}
  <div class="draw-wrap">
    <div class="pad">
      <div class="prompt-tag">Captain Nap</div>
      <svg class="pad-svg" viewBox="0 0 156 64" aria-hidden="true">
        <!-- Subtle sketch lines -->
        <line x1="10" y1="54" x2="146" y2="54" stroke="var(--line)" stroke-width="1" stroke-dasharray="3 3" />

        <!-- Cape fluttering behind Captain Nap -->
        <path
          class="stroke s-cape"
          pathLength="100"
          d="M 66 32 Q 44 36 38 50 L 56 48"
          fill="none"
          stroke="var(--accent)"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Goofy body & stick limbs -->
        <path
          class="stroke s-body"
          pathLength="100"
          d="M 76 28 L 76 45 M 64 35 L 88 33 M 76 45 L 68 55 M 76 45 L 85 55"
          fill="none"
          stroke="var(--text)"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />

        <!-- Round sleepy head + droopy nightcap -->
        <circle
          class="stroke s-head"
          pathLength="100"
          cx="76"
          cy="19"
          r="9"
          fill="none"
          stroke="var(--text)"
          stroke-width="2.4"
        />
        <path
          class="stroke s-hat"
          pathLength="100"
          d="M 67 16 Q 76 4 91 12 L 85 17"
          fill="none"
          stroke="var(--accent)"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        <circle class="pom" cx="93" cy="12" r="2.5" fill="var(--c-gold)" />

        <!-- Closed sleepy eyes & yawn -->
        <path
          class="face"
          d="M 72 19 Q 74 21 75 19 M 78 19 Q 80 21 81 19 M 75 23 Q 76.5 25 78 23"
          fill="none"
          stroke="var(--text)"
          stroke-width="1.6"
          stroke-linecap="round"
        />

        <!-- Pillow shield -->
        <rect
          class="stroke s-pillow"
          pathLength="100"
          x="90"
          y="25"
          width="18"
          height="14"
          rx="4"
          fill="none"
          stroke="var(--c-pass)"
          stroke-width="2.2"
        />

        <!-- Floating Zzz -->
        <text class="zzz z1" x="114" y="21" font-size="10" font-weight="800" fill="var(--c-gold)">Z</text>
        <text class="zzz z2" x="124" y="14" font-size="8.5" font-weight="800" fill="var(--accent)">z</text>

        <!-- Moving stylus nib -->
        <g class="stylus">
          <path d="M 0 0 L 10 -10 L 14 -6 L 4 4 Z" fill="var(--accent)" stroke="var(--bg-sunk)" stroke-width="1" />
          <polygon points="0,0 4,4 -2,6" fill="var(--c-gold)" />
        </g>
      </svg>
    </div>
  </div>
{/snippet}

{#snippet vsStep()}
  <div class="vs-wrap">
    <div class="fighter-card left">
      <svg class="mini-doodle" viewBox="0 0 64 56" aria-hidden="true">
        <!-- Mini Captain Nap -->
        <path d="M 22 31 Q 10 34 8 44 L 18 42" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="30" cy="18" r="8" fill="none" stroke="var(--text)" stroke-width="2.2" />
        <path d="M 22 15 Q 30 5 42 12" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="44" cy="12" r="2" fill="var(--c-gold)" />
        <path d="M 30 26 L 30 40 M 21 32 L 40 31 M 30 40 L 24 49 M 30 40 L 36 49" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-linecap="round" />
        <rect x="40" y="24" width="13" height="11" rx="3" fill="none" stroke="var(--c-pass)" stroke-width="2" />
      </svg>
    </div>

    <div class="vs-badge">🥊 VS</div>

    <div class="fighter-card right">
      <svg class="mini-doodle" viewBox="0 0 64 56" aria-hidden="true">
        <!-- Rival: Grumpy Toast Knight -->
        <rect x="18" y="14" width="26" height="24" rx="6" fill="none" stroke="var(--text)" stroke-width="2.2" />
        <path d="M 24 23 L 28 25 M 38 23 L 34 25 M 27 31 Q 31 28 35 31" fill="none" stroke="var(--c-bad)" stroke-width="2" stroke-linecap="round" />
        <path d="M 26 38 L 24 49 M 36 38 L 38 49 M 18 28 L 10 22" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-linecap="round" />
        <path d="M 44 27 L 54 17 M 48 18 L 53 23" fill="none" stroke="var(--c-pass)" stroke-width="2.2" stroke-linecap="round" />
      </svg>
    </div>
  </div>
{/snippet}

{#snippet crownStep()}
  <div class="crown-wrap">
    <div class="winner-box">
      <span class="trophy">🏆</span>
      <svg class="win-doodle" viewBox="0 0 64 52" aria-hidden="true">
        <path d="M 22 29 Q 10 32 8 42 L 18 40" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="31" cy="17" r="8" fill="none" stroke="var(--text)" stroke-width="2.2" />
        <path d="M 23 14 Q 31 4 43 11" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" />
        <circle cx="45" cy="11" r="2.2" fill="var(--c-gold)" />
        <path d="M 31 25 L 31 38 M 20 27 L 31 31 L 43 24 M 31 38 L 25 47 M 31 38 L 37 47" fill="none" stroke="var(--text)" stroke-width="2.2" stroke-linecap="round" />
      </svg>
    </div>
    <div class="vote-col">
      <div class="vote-pill hot">
        <span class="check">✓</span>
        <span>Top score</span>
      </div>
      <div class="bar-track">
        <span class="bar-fill"></span>
      </div>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Draw fighters, vote on bouts, and rack up points across two rounds." {steps} />

<style>
  /* Step 1: Sketch pad with animated SVG stroke */
  .draw-wrap {
    display: grid;
    place-items: center;
  }
  .pad {
    position: relative;
    width: min(172px, 100cqi);
    height: 92px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.8px solid var(--line-strong);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding-top: 4px;
    overflow: hidden;
  }
  .prompt-tag {
    padding: 1px 10px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 20%, var(--surface));
    border: 1px solid var(--accent);
    color: var(--text);
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1.25;
  }
  .pad-svg {
    width: min(156px, 100%);
    height: 64px;
    display: block;
    font-family: var(--font-display);
  }
  .stroke {
    stroke-dasharray: 100;
    stroke-dashoffset: 100;
    animation: drawStroke 3.8s ease-in-out infinite;
  }
  .s-head { animation-delay: 0s; }
  .s-hat { animation-delay: 0.25s; }
  .s-body { animation-delay: 0.55s; }
  .s-cape { animation-delay: 0.9s; }
  .s-pillow { animation-delay: 1.15s; }

  .face, .pom {
    opacity: 0;
    animation: popDetail 3.8s ease-in-out infinite;
  }
  .zzz {
    opacity: 0;
    animation: floatZ 3.8s ease-in-out infinite;
  }
  .z2 { animation-delay: 0.25s; }

  .stylus {
    animation: moveStylus 3.8s ease-in-out infinite;
  }

  @keyframes drawStroke {
    0%, 8% { stroke-dashoffset: 100; }
    48%, 86% { stroke-dashoffset: 0; }
    96%, 100% { stroke-dashoffset: 100; }
  }
  @keyframes popDetail {
    0%, 28% { opacity: 0; }
    42%, 86% { opacity: 1; }
    96%, 100% { opacity: 0; }
  }
  @keyframes floatZ {
    0%, 42% { opacity: 0; transform: translateY(4px); }
    56%, 84% { opacity: 1; transform: translateY(-2px); }
    96%, 100% { opacity: 0; transform: translateY(-5px); }
  }
  @keyframes moveStylus {
    0%, 8% { transform: translate(68px, 16px); opacity: 0; }
    14% { transform: translate(84px, 15px); opacity: 1; }
    28% { transform: translate(76px, 44px); opacity: 1; }
    44% { transform: translate(46px, 44px); opacity: 1; }
    56% { transform: translate(104px, 32px); opacity: 1; }
    66%, 100% { transform: translate(116px, 24px); opacity: 0; }
  }

  /* Step 2: 1-on-1 Face-off */
  .vs-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    font-family: var(--font-display);
  }
  .fighter-card {
    width: clamp(46px, 28cqi, 72px);
    height: 68px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.8px solid var(--line-strong);
    display: grid;
    place-items: center;
  }
  .fighter-card.left {
    border-color: var(--accent);
    animation: clashLeft 2.4s ease-in-out infinite;
  }
  .fighter-card.right {
    border-color: var(--c-pass);
    animation: clashRight 2.4s ease-in-out infinite;
  }
  .mini-doodle {
    width: min(60px, 100%);
    height: 54px;
    display: block;
  }
  .vs-badge {
    padding: 5px 10px;
    border-radius: var(--r-pill);
    background: var(--accent);
    color: var(--on-accent);
    font-size: 0.84rem;
    font-weight: 900;
    line-height: 1.1;
    white-space: nowrap;
    box-shadow: 0 0 14px color-mix(in srgb, var(--accent) 36%, transparent);
    animation: vsPulse 2.4s ease-in-out infinite;
  }

  @keyframes clashLeft {
    0%, 100% { transform: translateX(0) rotate(-3deg); }
    45% { transform: translateX(4px) rotate(2deg); }
    60% { transform: translateX(0) rotate(-3deg); }
  }
  @keyframes clashRight {
    0%, 100% { transform: translateX(0) rotate(3deg); }
    45% { transform: translateX(-4px) rotate(-2deg); }
    60% { transform: translateX(0) rotate(3deg); }
  }
  @keyframes vsPulse {
    0%, 100% { transform: scale(1); }
    45% { transform: scale(1.12); }
    65% { transform: scale(1); }
  }

  /* Step 3: Winner to the crown */
  .crown-wrap {
    display: flex;
    align-items: center;
    gap: 14px;
    padding-top: 18px;
    font-family: var(--font-display);
  }
  .winner-box {
    position: relative;
    width: 74px;
    height: 68px;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--c-gold) 14%, var(--bg-sunk));
    border: 2px solid var(--c-gold);
    display: grid;
    place-items: center;
    box-shadow: 0 0 16px color-mix(in srgb, var(--c-gold) 34%, transparent);
    animation: winGlow 2.4s ease-in-out infinite;
  }
  .trophy {
    position: absolute;
    top: -18px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 1.25rem;
    line-height: 1;
    animation: trophyBounce 2.4s cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
  }
  .win-doodle {
    width: 62px;
    height: 50px;
    display: block;
  }
  .vote-col {
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: flex-start;
  }
  .vote-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.6px solid var(--c-good);
    color: var(--text);
    font-size: 0.84rem;
    font-weight: 800;
    line-height: 1.2;
  }
  .check {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--c-good);
    color: var(--on-accent);
    display: grid;
    place-items: center;
    font-size: 0.8rem;
    font-weight: 800;
    line-height: 1;
  }
  .bar-track {
    width: 96px;
    height: 10px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1px solid var(--line-strong);
    overflow: hidden;
  }
  .bar-fill {
    display: block;
    height: 100%;
    width: 82%;
    border-radius: var(--r-pill);
    background: var(--c-gold);
    transform-origin: left center;
    animation: fillVotes 2.4s ease-in-out infinite;
  }

  @keyframes winGlow {
    0%, 100% { box-shadow: 0 0 12px color-mix(in srgb, var(--c-gold) 24%, transparent); }
    50% { box-shadow: 0 0 22px color-mix(in srgb, var(--c-gold) 48%, transparent); }
  }
  @keyframes trophyBounce {
    0%, 100% { transform: translateX(-50%) translateY(0) scale(1); }
    45% { transform: translateX(-50%) translateY(-5px) scale(1.14); }
    70% { transform: translateX(-50%) translateY(0) scale(1); }
  }
  @keyframes fillVotes {
    0%, 15% { transform: scaleX(0.25); }
    55%, 85% { transform: scaleX(1); }
    100% { transform: scaleX(0.25); }
  }

  @media (prefers-reduced-motion: reduce) {
    .stroke, .face, .pom, .zzz, .stylus,
    .fighter-card.left, .fighter-card.right, .vs-badge,
    .winner-box, .trophy, .bar-fill {
      animation: none;
    }
    .stroke { stroke-dashoffset: 0; }
    .face, .pom, .zzz { opacity: 1; }
    .stylus { opacity: 0; }
    .bar-fill { transform: scaleX(1); }
  }
</style>
