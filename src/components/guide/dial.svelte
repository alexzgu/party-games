<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const uid = $props.id();

  const steps: VisualStep[] = [
    {
      title: 'Peek at the secret spot',
      note: 'Only the clue-giver sees where the bullseye hides.',
      art: stepPeek,
    },
    {
      title: 'Give one clue for that spot',
      note: 'Say one thing that fits right where the target sits.',
      art: stepClue,
    },
    {
      title: 'Team spins the dial',
      note: 'Closer to the bullseye scores 2, 3, or 4 points.',
      art: stepSpin,
    },
  ];
</script>

{#snippet stepPeek()}
  <svg class="art" viewBox="0 0 280 104" width="280" height="104" fill="none">
    <defs>
      <clipPath id="{uid}-clip-1">
        <path d="M82 80 A58 58 0 0 1 198 80 Z" />
      </clipPath>
    </defs>

    <!-- Semicircle base -->
    <path class="arc-bg" d="M82 80 A58 58 0 0 1 198 80 Z" />

    <!-- Secret target wedges (2pt, 3pt, 4pt bullseye at 1:3:5 widths around 66%) -->
    <g clip-path="url(#{uid}-clip-1)">
      <path class="band-2" d="M146.36 22.35 A58 58 0 0 1 185.26 43.74 L150.93 71.25 A14 14 0 0 0 141.54 66.08 Z" />
      <path class="band-3" d="M155.30 24.06 A58 58 0 0 1 179.03 37.10 L149.42 69.65 A14 14 0 0 0 143.69 66.50 Z" />
      <path class="band-4" d="M163.87 27.14 A58 58 0 0 1 171.84 31.52 L147.69 68.30 A14 14 0 0 0 145.76 67.24 Z" />
      <!-- Animated shutter cover peeking open -->
      <path class="shutter" d="M82 80 A58 58 0 0 1 198 80 Z" />
    </g>

    <path class="arc-rim" d="M82 80 A58 58 0 0 1 198 80" />
    <circle class="hub" cx="140" cy="80" r="7" />

    <!-- Endpoint labels -->
    <text class="end-label" x="68" y="84" text-anchor="end">Cold</text>
    <text class="end-label" x="212" y="84" text-anchor="start">Hot</text>

    <!-- Subtle peek eye icon -->
    <g class="peek-eye" transform="translate(220, 18)">
      <path d="M2 10 Q14 0 26 10 Q14 20 2 10 Z" stroke="var(--accent)" stroke-width="2" fill="var(--bg-sunk)" />
      <circle cx="14" cy="10" r="3.5" fill="var(--accent)" />
    </g>
  </svg>
{/snippet}

{#snippet stepClue()}
  <div class="clue-scene">
    <div class="clue-bubble">
      “Lukewarm coffee”
      <span class="tail"></span>
    </div>
    <div class="track-wrap">
      <span class="side cold">Cold</span>
      <div class="track">
        <span class="spot"></span>
      </div>
      <span class="side hot">Hot</span>
    </div>
  </div>
{/snippet}

{#snippet stepSpin()}
  <svg class="art" viewBox="0 0 280 104" width="280" height="104" fill="none">
    <defs>
      <clipPath id="{uid}-clip-2">
        <path d="M82 80 A58 58 0 0 1 198 80 Z" />
      </clipPath>
    </defs>

    <path class="arc-bg" d="M82 80 A58 58 0 0 1 198 80 Z" />
    <g clip-path="url(#{uid}-clip-2)">
      <path class="band-2" d="M146.36 22.35 A58 58 0 0 1 185.26 43.74 L150.93 71.25 A14 14 0 0 0 141.54 66.08 Z" />
      <path class="band-3" d="M155.30 24.06 A58 58 0 0 1 179.03 37.10 L149.42 69.65 A14 14 0 0 0 143.69 66.50 Z" />
      <path class="band-4" d="M163.87 27.14 A58 58 0 0 1 171.84 31.52 L147.69 68.30 A14 14 0 0 0 145.76 67.24 Z" />
    </g>
    <path class="arc-rim" d="M82 80 A58 58 0 0 1 198 80" />

    <!-- Animated needle sweeping & locking onto 66% (+28.8deg) -->
    <g class="needle">
      <line x1="140" y1="80" x2="140" y2="25" stroke="var(--text)" stroke-width="3.2" stroke-linecap="round" />
      <circle cx="140" cy="28" r="3" fill="var(--accent)" />
    </g>
    <circle class="hub" cx="140" cy="80" r="7" />

    <text class="end-label" x="68" y="84" text-anchor="end">Cold</text>
    <text class="end-label" x="212" y="84" text-anchor="start">Hot</text>

    <!-- +4 pts celebration badge -->
    <g class="score-pop">
      <rect x="200" y="14" width="66" height="26" rx="13" class="score-bg" />
      <text class="score-txt" x="233" y="31" text-anchor="middle">+4 pts!</text>
    </g>
  </svg>
{/snippet}

<GuideSteps summary="Give one clue to steer your team onto the hidden target." {steps} />

<style>
  .art { width: 100%; height: 100%; max-width: 280px; }
  .arc-bg { fill: var(--bg-sunk); }
  .arc-rim { stroke: var(--line-strong); stroke-width: 2; }
  .hub { fill: var(--text); }
  .band-2 { fill: var(--c-pass); opacity: 0.78; }
  .band-3 { fill: var(--accent); opacity: 0.85; }
  .band-4 { fill: var(--c-good); }
  .end-label {
    font-family: var(--font-display); font-weight: 700; font-size: 12px; fill: var(--text-dim);
  }

  .shutter {
    fill: var(--surface-hi); stroke: var(--line-strong); stroke-width: 1.5;
    transform-origin: 140px 80px;
    animation: peekOpen 4s ease-in-out infinite;
  }
  .peek-eye { animation: eyeBlink 4s ease-in-out infinite; }

  .needle {
    transform-origin: 140px 80px;
    animation: sweepLock 4s var(--ease-out) infinite;
  }
  .score-pop {
    transform-origin: 233px 27px;
    animation: scoreHit 4s var(--ease-out) infinite;
  }
  .score-bg {
    fill: color-mix(in srgb, var(--c-good) 20%, var(--bg-sunk));
    stroke: var(--c-good); stroke-width: 1.6;
  }
  .score-txt {
    font-family: var(--font-display); font-weight: 800; font-size: 13px; fill: var(--c-good);
  }

  .clue-scene {
    width: 100%; height: 100%; padding: 10px 18px 10px 38px;
    display: flex; flex-direction: column; justify-content: center; gap: 16px;
  }
  .clue-bubble {
    position: relative; align-self: flex-end; margin-right: 12%; max-width: 100%;
    padding: 6px 13px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    color: var(--text); font-family: var(--font-display); font-weight: 800; font-size: 0.88rem;
    line-height: 1.15; text-align: center;
    animation: clueFloat 2.8s ease-in-out infinite;
  }
  .tail {
    position: absolute; bottom: -6px; left: 56%; width: 10px; height: 10px;
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border-right: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    border-bottom: 1.5px solid color-mix(in srgb, var(--accent) 60%, transparent);
    transform: rotate(45deg);
  }
  .track-wrap { display: flex; align-items: center; gap: 8px; }
  .side { font-family: var(--font-display); font-weight: 700; font-size: 0.82rem; color: var(--text-dim); }
  .track {
    position: relative; flex: 1; height: 10px; border-radius: var(--r-pill);
    background: linear-gradient(90deg, var(--c-reveal), var(--text-faint) 50%, var(--c-bad));
    opacity: 0.9;
  }
  .spot {
    position: absolute; top: 50%; left: 66%;
    width: 16px; height: 16px; border-radius: 50%;
    background: var(--text); border: 3px solid var(--c-good);
    transform: translate(-50%, -50%);
    box-shadow: 0 0 10px color-mix(in srgb, var(--c-good) calc(55% * var(--glow)), transparent);
  }

  @keyframes peekOpen {
    0%, 14% { transform: rotate(0deg); opacity: 0.96; }
    34%, 74% { transform: rotate(-180deg); opacity: 0.15; }
    92%, 100% { transform: rotate(0deg); opacity: 0.96; }
  }
  @keyframes eyeBlink {
    0%, 14%, 92%, 100% { opacity: 0.4; }
    34%, 74% { opacity: 1; }
  }
  @keyframes clueFloat {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-3px); }
  }
  @keyframes sweepLock {
    0% { transform: rotate(-48deg); }
    24% { transform: rotate(52deg); }
    46%, 84% { transform: rotate(28.8deg); }
    100% { transform: rotate(-48deg); }
  }
  @keyframes scoreHit {
    0%, 42% { opacity: 0; transform: scale(0.75); }
    54%, 84% { opacity: 1; transform: scale(1); }
    96%, 100% { opacity: 0; transform: scale(0.85); }
  }

  @media (prefers-reduced-motion: reduce) {
    .shutter { animation: none; opacity: 0; }
    .peek-eye, .clue-bubble { animation: none; }
    .needle { animation: none; transform: rotate(28.8deg); }
    .score-pop { animation: none; opacity: 1; transform: scale(1); }
  }
</style>
