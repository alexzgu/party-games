<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Pick a secret face',
      note: 'Play 24 built-in faces, or bring your own My Photos album.',
      art: pickStep,
    },
    {
      title: 'Ask yes-or-no & flip down',
      note: 'Narrow the board tile by tile — undo anytime.',
      art: flipStep,
    },
    {
      title: 'Guess the mystery face',
      note: 'Solo vs Bot, pass one phone, or link two phones.',
      art: guessStep,
    },
  ];
</script>

{#snippet miniFace(bg: string, hair: string, skin: string, glasses: boolean, hat: boolean)}
  <svg viewBox="0 0 40 40" class="mf" aria-hidden="true">
    <rect width="40" height="40" rx="6" fill={bg} />
    <path d="M5 40 C6 31, 12 29, 20 29 C28 29, 34 31, 35 40 Z" fill={hair} opacity="0.32" />
    <rect x="11" y="10" width="18" height="19" rx="9" fill={skin} />
    <path d="M11 18 C11 11, 15 9, 20 9 C25 9, 29 11, 29 18 C27 14, 24 13, 20 13 C16 13, 13 14, 11 18 Z" fill={hair} />
    {#if hat}
      <path d="M10 13 C11 7, 15 6, 20 6 C25 6, 29 7, 30 13 Z" fill="#2c5cc5" />
      <rect x="9" y="12" width="24" height="3" rx="1.5" fill="#19367a" />
    {/if}
    <circle cx="16" cy="19.5" r="1.4" fill="#181326" />
    <circle cx="24" cy="19.5" r="1.4" fill="#181326" />
    {#if glasses}
      <rect x="12.5" y="17" width="6.5" height="5" rx="1.8" fill="#fff" fill-opacity="0.35" stroke="#181326" stroke-width="1.3" />
      <rect x="21" y="17" width="6.5" height="5" rx="1.8" fill="#fff" fill-opacity="0.35" stroke="#181326" stroke-width="1.3" />
      <line x1="19" y1="19.5" x2="21" y2="19.5" stroke="#181326" stroke-width="1.3" />
    {/if}
    <path d="M16.5 24 Q20 26.8 23.5 24" fill="none" stroke="#4a1d1f" stroke-width="1.3" stroke-linecap="round" />
  </svg>
{/snippet}

{#snippet pickStep()}
  <div class="pick-stage">
    <div class="mini-grid">
      <div class="cell">{@render miniFace('#e4effc', '#6f3f24', '#f2c6a0', false, true)}</div>
      <div class="cell secret">
        {@render miniFace('#f8e6e8', '#221d30', '#d99e70', true, false)}
        <span class="star">★</span>
      </div>
      <div class="cell">{@render miniFace('#e2f5ea', '#cc4a26', '#fde2cc', true, false)}</div>
      <div class="cell">{@render miniFace('#faf1dc', '#221d30', '#b8784a', true, true)}</div>
      <div class="cell">{@render miniFace('#efe8fb', '#ecc358', '#fde2cc', false, false)}</div>
      <div class="cell">{@render miniFace('#e4effc', '#d2dae6', '#8e552e', false, false)}</div>
    </div>
    <div class="tag-pill">Your secret: <b>Maya</b></div>
  </div>
{/snippet}

{#snippet flipStep()}
  <div class="flip-stage">
    <div class="q-bubble">
      <span class="q-txt">Wearing glasses?</span>
      <span class="yn">Yes!</span>
    </div>
    <div class="flip-row">
      <div class="ftile keep">{@render miniFace('#f8e6e8', '#221d30', '#d99e70', true, false)}</div>
      <div class="ftile drop d1">{@render miniFace('#e4effc', '#6f3f24', '#f2c6a0', false, true)}<span class="x">✕</span></div>
      <div class="ftile drop d2">{@render miniFace('#efe8fb', '#ecc358', '#fde2cc', false, false)}<span class="x">✕</span></div>
      <div class="ftile keep">{@render miniFace('#e2f5ea', '#cc4a26', '#fde2cc', true, false)}</div>
    </div>
  </div>
{/snippet}

{#snippet guessStep()}
  <div class="win-stage">
    <div class="win-card">
      {@render miniFace('#f8e6e8', '#221d30', '#d99e70', true, false)}
      <span class="win-name">Maya</span>
    </div>
    <div class="win-copy">
      <span class="win-badge">🏆 Got it!</span>
      <span class="win-sub">Works with My Photos too</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Ask yes-or-no questions, flip faces down, and spot the mystery person first." {steps} />

<style>
  .mf { width: 100%; height: 100%; display: block; }

  /* Step 1: mini grid with highlighted secret */
  .pick-stage {
    width: 100%; height: 100%; padding: 2px 10px 4px 32px;
    display: flex; align-items: center; justify-content: center; gap: 10px;
  }
  .mini-grid {
    display: grid; grid-template-columns: repeat(3, 34px); grid-template-rows: repeat(2, 34px); gap: 5px;
  }
  .cell {
    position: relative; border-radius: 6px; overflow: hidden;
    border: 1.5px solid var(--line-strong); background: var(--bg-sunk);
  }
  .cell.secret {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 40%, transparent);
    animation: secretPulse 2.4s ease-in-out infinite;
  }
  .star {
    position: absolute; top: 1px; right: 1px; width: 13px; height: 13px; border-radius: 50%;
    background: var(--accent); color: var(--on-accent); font-size: 10px; font-weight: 800;
    display: grid; place-items: center;
  }
  .tag-pill {
    padding: 5px 10px; border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk));
    border: 1.5px solid var(--accent); font-family: var(--font-display);
    font-size: 0.8rem; font-weight: 700; color: var(--text); white-space: nowrap;
  }

  /* Step 2: question bubble + tiles flipping down */
  .flip-stage {
    width: 100%; height: 100%; padding: 0 10px 4px 30px;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  }
  .q-bubble {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 4px 10px; border-radius: var(--r-pill);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong);
    font-family: var(--font-display); font-size: 0.8rem; font-weight: 800; color: var(--text);
  }
  .yn {
    padding: 1px 7px; border-radius: var(--r-pill);
    background: var(--c-good); color: #120d24; font-size: 0.8rem;
  }
  .flip-row { display: flex; gap: 7px; }
  .ftile {
    position: relative; width: 38px; height: 38px; border-radius: 7px; overflow: hidden;
    border: 1.5px solid var(--line-strong); background: var(--bg-sunk);
  }
  .ftile.keep { border-color: var(--c-good); }
  .ftile .x {
    position: absolute; inset: 0; display: grid; place-items: center;
    font-family: var(--font-display); font-weight: 800; font-size: 1rem; color: var(--text-dim);
    background: color-mix(in srgb, var(--bg-sunk) 74%, transparent);
    opacity: 0;
  }
  .drop .x { animation: dropX 3.2s ease-in-out infinite; }
  .drop.d2 .x { animation-delay: 0.25s; }
  .drop :global(.mf) { animation: dropDim 3.2s ease-in-out infinite; }
  .drop.d2 :global(.mf) { animation-delay: 0.25s; }

  /* Step 3: winner reveal */
  .win-stage {
    width: 100%; height: 100%; padding: 0 10px 4px 30px;
    display: flex; align-items: center; justify-content: center; gap: 12px;
  }
  .win-card {
    width: 58px; padding: 3px 3px 2px; border-radius: 9px;
    border: 2px solid var(--c-gold); background: color-mix(in srgb, var(--c-gold) 16%, var(--bg-sunk));
    display: flex; flex-direction: column; align-items: center; gap: 2px;
    animation: winPop 2.6s var(--ease-spring) infinite;
  }
  .win-name { font-family: var(--font-display); font-size: 0.8rem; font-weight: 800; color: var(--text); }
  .win-copy { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
  .win-badge {
    padding: 4px 10px; border-radius: var(--r-pill);
    background: var(--c-gold); color: #120d24;
    font-family: var(--font-display); font-weight: 800; font-size: 0.84rem;
  }
  .win-sub { font-size: 0.8rem; color: var(--text-dim); font-weight: 600; }

  @keyframes secretPulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.09); }
  }
  @keyframes dropX {
    0%, 24% { opacity: 0; }
    40%, 84% { opacity: 1; }
    96%, 100% { opacity: 0; }
  }
  @keyframes dropDim {
    0%, 24% { opacity: 1; filter: none; }
    40%, 84% { opacity: 0.25; filter: grayscale(1); }
    96%, 100% { opacity: 1; filter: none; }
  }
  @keyframes winPop {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.06); }
  }

  @media (prefers-reduced-motion: reduce) {
    .cell.secret, .drop .x, .drop :global(.mf), .win-card { animation: none; }
    .drop .x { opacity: 1; }
    .drop :global(.mf) { opacity: 0.25; filter: grayscale(1); }
  }
</style>
