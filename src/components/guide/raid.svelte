<script lang="ts">
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Pick your raid role',
      note: 'Striker bursts weak spots, Tank parries 2×, Medic heals & revives fast.',
      art: rolesStep,
    },
    {
      title: 'Shield together to parry',
      note: 'Watch the boss callout — half the party shielding stuns the boss for 5s!',
      art: parryStep,
    },
    {
      title: 'Break 3 phases & win',
      note: 'Strike 2.5× weak spots, revive fallen allies, and drop boss HP to zero.',
      art: finishStep,
    },
  ];
</script>

{#snippet miniWyrm()}
  <svg class="wyrm" viewBox="0 0 84 64" aria-hidden="true">
    <circle cx="42" cy="34" r="28" fill="color-mix(in srgb, var(--accent) 20%, transparent)" />
    <path d="M26 34 L6 16 L14 32 L6 38 L22 42 Z" fill="color-mix(in srgb, var(--c-forehead) 78%, var(--bg-sunk))" stroke="var(--text)" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M58 34 L78 16 L70 32 L78 38 L62 42 Z" fill="color-mix(in srgb, var(--c-forehead) 78%, var(--bg-sunk))" stroke="var(--text)" stroke-width="1.6" stroke-linejoin="round" />
    <path d="M28 54 Q42 60 56 54 L52 30 Q42 22 32 30 Z" fill="var(--c-forehead)" stroke="var(--text)" stroke-width="1.6" />
    <ellipse cx="42" cy="43" rx="8" ry="9" fill="var(--c-gold)" />
    <path d="M33 20 L25 8 L37 16 Z M51 20 L59 8 L47 16 Z" fill="var(--c-gold)" stroke="var(--text)" stroke-width="1.4" stroke-linejoin="round" />
    <path d="M28 24 Q42 12 56 24 L52 36 Q42 40 32 36 Z" fill="var(--c-forehead)" stroke="var(--text)" stroke-width="1.6" />
    <polygon points="33,24 40,27 35,29" fill="var(--c-gold)" />
    <polygon points="51,24 44,27 49,29" fill="var(--c-gold)" />
  </svg>
{/snippet}

{#snippet rolesStep()}
  <div class="roles-wrap">
    <div class="rcard r1">
      <span class="ico">⚔️</span>
      <b>Striker</b>
      <small>2.5× burst</small>
    </div>
    <div class="rcard r2">
      <span class="ico">🛡️</span>
      <b>Tank</b>
      <small>2× parry</small>
    </div>
    <div class="rcard r3">
      <span class="ico">💚</span>
      <b>Medic</b>
      <small>1-tap revive</small>
    </div>
  </div>
{/snippet}

{#snippet parryStep()}
  <div class="parry-wrap">
    <div class="boss-mini">
      {@render miniWyrm()}
      <span class="stun-stars" aria-hidden="true">★ ✦ ★</span>
    </div>
    <div class="call-box">
      <span class="tag warn">🔥 SHIELD NOW!</span>
      <div class="shields">
        <span class="sh s1">🛡️</span>
        <span class="sh s2">🛡️</span>
      </div>
      <span class="tag ok">💫 PARRIED!</span>
    </div>
  </div>
{/snippet}

{#snippet finishStep()}
  <div class="finish-wrap">
    <div class="boss-hp">
      <div class="hp-track">
        <div class="hp-bar"></div>
        <span class="tick t1"></span>
        <span class="tick t2"></span>
      </div>
      <div class="phase-labels">
        <span>P3 🔥</span>
        <span>P2</span>
        <span>P1</span>
      </div>
    </div>
    <div class="win-row">
      <span class="burst">⚔️ 2.5×!</span>
      <span class="trophy">🏆 VICTORY</span>
    </div>
  </div>
{/snippet}

<GuideSteps summary="Team up across phones as Striker, Tank & Medic to parry boss attacks, burst weak spots, and beat 3 phases." {steps} />

<style>
  /* Step 1: Role cards */
  .roles-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 10px 4px 36px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    align-items: center;
    font-family: var(--font-display);
  }
  .rcard {
    display: grid;
    justify-items: center;
    gap: 1px;
    padding: 6px 4px;
    border-radius: var(--r-sm);
    background: var(--bg-sunk);
    border: 1.6px solid var(--line-strong);
    text-align: center;
  }
  .rcard .ico { font-size: 1.15rem; line-height: 1.1; }
  .rcard b { font-size: 0.8rem; color: var(--text); }
  .rcard small { font-family: var(--font-body); font-size: 0.8rem; font-weight: 700; color: var(--text-dim); }
  .r1 { animation: roleHi1 3.6s ease-in-out infinite; }
  .r2 { animation: roleHi2 3.6s ease-in-out infinite; }
  .r3 { animation: roleHi3 3.6s ease-in-out infinite; }

  @keyframes roleHi1 {
    0%, 30% { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--bg-sunk)); transform: translateY(-2px); }
    36%, 100% { border-color: var(--line-strong); background: var(--bg-sunk); transform: none; }
  }
  @keyframes roleHi2 {
    0%, 32% { border-color: var(--line-strong); background: var(--bg-sunk); transform: none; }
    38%, 64% { border-color: var(--c-gold); background: color-mix(in srgb, var(--c-gold) 18%, var(--bg-sunk)); transform: translateY(-2px); }
    70%, 100% { border-color: var(--line-strong); background: var(--bg-sunk); transform: none; }
  }
  @keyframes roleHi3 {
    0%, 66% { border-color: var(--line-strong); background: var(--bg-sunk); transform: none; }
    72%, 96% { border-color: var(--c-good); background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk)); transform: translateY(-2px); }
    100% { border-color: var(--line-strong); background: var(--bg-sunk); transform: none; }
  }

  /* Step 2: Parry & Stun */
  .parry-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 10px 4px 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    font-family: var(--font-display);
  }
  .boss-mini {
    position: relative;
    width: 78px;
    flex: none;
  }
  .wyrm { width: 100%; height: auto; display: block; animation: bossDizzy 3.6s ease-in-out infinite; }
  .stun-stars {
    position: absolute;
    top: -4px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 0.8rem;
    color: var(--c-gold);
    white-space: nowrap;
    animation: showStun 3.6s ease-in-out infinite;
  }
  .call-box {
    display: grid;
    gap: 4px;
    justify-items: start;
  }
  .tag {
    padding: 2px 8px;
    border-radius: var(--r-pill);
    font-size: 0.8rem;
    font-weight: 800;
  }
  .tag.warn {
    background: color-mix(in srgb, var(--c-bad) 22%, var(--bg-sunk));
    border: 1.5px solid var(--c-bad);
    color: var(--text);
  }
  .tag.ok {
    background: color-mix(in srgb, var(--c-good) 22%, var(--bg-sunk));
    border: 1.5px solid var(--c-good);
    color: var(--c-good);
    animation: showStun 3.6s ease-in-out infinite;
  }
  .shields { display: flex; gap: 5px; }
  .sh {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 0.8rem;
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    border: 1.5px solid var(--c-gold);
  }
  .s1 { animation: shieldPop1 3.6s var(--ease-spring) infinite; }
  .s2 { animation: shieldPop2 3.6s var(--ease-spring) infinite; }

  @keyframes shieldPop1 {
    0%, 16% { opacity: 0.25; transform: scale(0.75); }
    28%, 88% { opacity: 1; transform: scale(1); }
    100% { opacity: 0.25; transform: scale(0.75); }
  }
  @keyframes shieldPop2 {
    0%, 34% { opacity: 0.25; transform: scale(0.75); }
    46%, 88% { opacity: 1; transform: scale(1); }
    100% { opacity: 0.25; transform: scale(0.75); }
  }
  @keyframes showStun {
    0%, 50% { opacity: 0.2; transform: translateY(2px); }
    62%, 90% { opacity: 1; transform: none; }
    100% { opacity: 0.2; }
  }
  @keyframes bossDizzy {
    0%, 48% { transform: scale(1.03); }
    58%, 86% { transform: rotate(-6deg) scale(0.95); }
    100% { transform: none; }
  }

  /* Step 3: Boss HP 3 phases -> Victory */
  .finish-wrap {
    width: 100%;
    height: 100%;
    padding: 4px 12px 4px 36px;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 8px;
    font-family: var(--font-display);
  }
  .boss-hp { display: grid; gap: 3px; }
  .hp-track {
    position: relative;
    height: 16px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.5px solid var(--line-strong);
    overflow: hidden;
  }
  .hp-bar {
    height: 100%;
    background: linear-gradient(90deg, var(--c-bad), var(--accent));
    animation: drainHp 4s ease-in-out infinite;
  }
  .tick {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--bg);
    opacity: 0.75;
  }
  .t1 { left: 30%; }
  .t2 { left: 65%; }
  .phase-labels {
    display: flex;
    justify-content: space-between;
    font-size: 0.8rem;
    font-weight: 800;
    color: var(--text-dim);
  }
  .win-row {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .burst {
    padding: 3px 9px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 18%, var(--bg-sunk));
    border: 1.5px solid var(--c-good);
    color: var(--c-good);
    font-size: 0.8rem;
    font-weight: 800;
  }
  .trophy {
    padding: 3px 10px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-gold) 22%, var(--bg-sunk));
    border: 1.5px solid var(--c-gold);
    color: var(--c-gold);
    font-size: 0.8rem;
    font-weight: 900;
    animation: winPop 4s var(--ease-spring) infinite;
  }

  @keyframes drainHp {
    0%, 10% { width: 96%; }
    40% { width: 52%; }
    68% { width: 18%; }
    82%, 94% { width: 0%; }
    100% { width: 96%; }
  }
  @keyframes winPop {
    0%, 72% { opacity: 0.3; transform: scale(0.86); }
    84%, 96% { opacity: 1; transform: scale(1.06); }
    100% { opacity: 0.3; transform: scale(0.86); }
  }

  @media (prefers-reduced-motion: reduce) {
    .r1, .r2, .r3, .wyrm, .stun-stars, .tag.ok, .s1, .s2, .hp-bar, .trophy {
      animation: none;
    }
    .r2 { border-color: var(--c-gold); background: color-mix(in srgb, var(--c-gold) 18%, var(--bg-sunk)); }
    .stun-stars, .tag.ok, .s1, .s2, .trophy { opacity: 1; transform: none; }
    .hp-bar { width: 22%; }
  }
</style>
