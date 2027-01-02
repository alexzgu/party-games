<script lang="ts">
  import Tile from '../../games/mahjong/Tile.svelte';
  import GuideSteps, { type VisualStep } from './GuideSteps.svelte';

  const steps: VisualStep[] = [
    {
      title: 'Draw and discard',
      note: 'Take a tile each turn, build 4 sets and a pair, and toss what you don’t need.',
      art: drawStep,
    },
    {
      title: 'Claim Pong, Kong, or Chow',
      note: 'Grab a fresh discard to lock in a matching set — Pong beats Chow!',
      art: claimStep,
    },
    {
      title: 'Call Mahjong to score',
      note: 'Complete 4 sets + 1 pair (or 7 pairs) to score Hong Kong Fan points!',
      art: winStep,
    },
  ];
</script>

{#snippet drawStep()}
  <div class="draw-wrap">
    <div class="wall-slot">
      <span class="mini-tag">Wall</span>
      <span class="tile-in"><Tile tile={13} byKind size="xs" /></span>
    </div>
    <span class="sep">→</span>
    <div class="hand-rack">
      <Tile tile={2} byKind size="xs" />
      <Tile tile={3} byKind size="xs" />
      <Tile tile={4} byKind size="xs" />
      <span class="tile-out"><Tile tile={27} byKind size="xs" dim /></span>
    </div>
    <span class="sep">→</span>
    <div class="toss-slot">
      <span class="mini-tag">Toss</span>
    </div>
  </div>
{/snippet}

{#snippet claimStep()}
  <div class="claim-wrap">
    <div class="meld-box">
      <span class="pong-pill">Pong!</span>
      <div class="meld-row">
        <Tile tile={31} byKind size="sm" pose="flat" />
        <Tile tile={31} byKind size="sm" pose="flat" />
        <span class="claim-fly"><Tile tile={31} byKind size="sm" pose="flat" fresh /></span>
      </div>
    </div>
    <div class="priority-note">
      <span class="prio hi">Pong</span>
      <span class="prio-gt">&gt;</span>
      <span class="prio">Chow</span>
    </div>
  </div>
{/snippet}

{#snippet winStep()}
  <div class="win-wrap">
    <div class="win-hand">
      <div class="win-group">
        <Tile tile={18} byKind size="xs" />
        <Tile tile={19} byKind size="xs" />
        <Tile tile={20} byKind size="xs" />
      </div>
      <div class="win-group">
        <Tile tile={32} byKind size="xs" />
        <Tile tile={32} byKind size="xs" />
        <Tile tile={32} byKind size="xs" />
      </div>
      <div class="win-group">
        <Tile tile={9} byKind size="xs" />
        <Tile tile={9} byKind size="xs" fresh />
      </div>
    </div>
    <div class="win-pill">🀄 Mahjong! · 3 Fan · +64 pts</div>
  </div>
{/snippet}

<GuideSteps summary="Draw tiles, claim Pong, Kong or Chow off discards, and complete 4 sets + a pair to win." {steps} />

<style>
  /* Step 1: Draw from wall, build sets, discard extra */
  .draw-wrap {
    --tile-w: clamp(22px, 6.8cqi, 26px);
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(5px, 2vw, 10px);
    padding: 4px 6px;
    font-family: var(--font-display);
  }
  .wall-slot, .toss-slot {
    position: relative;
    width: 34px;
    height: 46px;
    border-radius: 7px;
    border: 1.5px dashed var(--line-strong);
    background: color-mix(in srgb, var(--felt-mahjong) 24%, var(--bg-sunk));
    display: grid;
    place-items: center;
    flex: none;
  }
  .mini-tag {
    position: absolute;
    bottom: -16px;
    left: 50%;
    transform: translateX(-50%);
    font-size: 11px;
    font-weight: 800;
    color: var(--text-dim);
    white-space: nowrap;
  }
  .sep {
    color: var(--text-dim);
    font-weight: 800;
    font-size: 0.9rem;
    flex: none;
  }
  .hand-rack {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--felt-mahjong) 85%, var(--bg-sunk));
    border: 1.5px solid color-mix(in srgb, var(--c-mahjong) 45%, var(--line-strong));
  }
  .tile-in {
    display: inline-flex;
    animation: drawIn 3.4s var(--ease-out) infinite;
  }
  .tile-out {
    display: inline-flex;
    animation: tossOut 3.4s var(--ease-out) infinite;
  }

  @keyframes drawIn {
    0%, 10% { transform: translate(0, 0) scale(1); opacity: 1; }
    32%, 52% { transform: translate(34px, -6px) scale(1.06); opacity: 1; }
    64%, 86% { transform: translate(42px, 0) scale(0.95); opacity: 0; }
    94%, 100% { transform: translate(0, 0) scale(1); opacity: 1; }
  }
  @keyframes tossOut {
    0%, 38% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
    62%, 82% { transform: translate(48px, -4px) rotate(8deg); opacity: 1; }
    92%, 100% { transform: translate(48px, -4px) rotate(8deg); opacity: 0; }
  }

  /* Step 2: Claim Pong / Kong / Chow */
  .claim-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(10px, 3.5vw, 20px);
    padding: 6px 8px 0;
    font-family: var(--font-display);
  }
  .meld-box {
    position: relative;
    padding: 8px 10px 7px;
    border-radius: 11px;
    background: color-mix(in srgb, var(--felt-mahjong) 88%, var(--bg-sunk));
    border: 1.8px solid var(--c-mahjong);
    box-shadow: 0 4px 14px color-mix(in srgb, var(--c-mahjong) calc(22% * var(--glow)), transparent);
  }
  .pong-pill {
    position: absolute;
    top: -12px;
    left: 50%;
    transform: translateX(-50%);
    padding: 2px 9px;
    border-radius: var(--r-pill);
    background: var(--c-gold);
    color: #17141f;
    font-size: 11px;
    font-weight: 900;
    line-height: 1.15;
    letter-spacing: 0.02em;
    animation: badgePop 3s var(--ease-spring) infinite;
  }
  .meld-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .claim-fly {
    display: inline-flex;
    animation: claimSlide 3s var(--ease-out) infinite;
  }
  .priority-note {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.82rem;
    font-weight: 800;
  }
  .prio {
    padding: 3px 8px;
    border-radius: var(--r-pill);
    background: var(--bg-sunk);
    border: 1.4px solid var(--line-strong);
    color: var(--text-dim);
  }
  .prio.hi {
    background: color-mix(in srgb, var(--c-mahjong) 20%, var(--bg-sunk));
    border-color: var(--c-mahjong);
    color: var(--text);
  }
  .prio-gt {
    color: var(--text-dim);
    font-weight: 900;
  }

  @keyframes claimSlide {
    0%, 14% { transform: translate(26px, -16px) rotate(12deg); opacity: 0; }
    34%, 82% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
    94%, 100% { transform: translate(0, 0) rotate(0deg); opacity: 0; }
  }
  @keyframes badgePop {
    0%, 28% { transform: translateX(-50%) scale(0.75); opacity: 0; }
    42%, 82% { transform: translateX(-50%) scale(1); opacity: 1; }
    94%, 100% { transform: translateX(-50%) scale(0.85); opacity: 0; }
  }

  /* Step 3: Call Mahjong & score Fan */
  .win-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 2px 6px;
    font-family: var(--font-display);
  }
  .win-hand {
    --tile-w: clamp(22px, 6.4cqi, 26px);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(4px, 1.8cqi, 7px);
    animation: handGlow 3.2s ease-in-out infinite;
  }
  .win-group {
    display: flex;
    align-items: center;
    gap: 2px;
  }
  .win-pill {
    padding: 5px 12px;
    border-radius: var(--r-pill);
    background: color-mix(in srgb, var(--c-good) 20%, var(--bg-sunk));
    border: 1.8px solid var(--c-good);
    color: var(--text);
    font-size: clamp(0.8rem, 2.8vw, 0.88rem);
    font-weight: 800;
    text-align: center;
    white-space: nowrap;
    box-shadow: 0 0 14px color-mix(in srgb, var(--c-good) calc(28% * var(--glow)), transparent);
    animation: winPop 3.2s var(--ease-spring) infinite;
  }

  @keyframes handGlow {
    0%, 100% { transform: translateY(0); }
    45%, 75% { transform: translateY(-2px); }
  }
  @keyframes winPop {
    0%, 18% { transform: scale(0.88); opacity: 0.72; }
    38%, 80% { transform: scale(1.03); opacity: 1; }
    100% { transform: scale(0.88); opacity: 0.72; }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile-in, .tile-out, .claim-fly, .pong-pill, .win-hand, .win-pill {
      animation: none;
    }
    .tile-in, .tile-out, .claim-fly { transform: none; opacity: 1; }
    .pong-pill { transform: translateX(-50%) scale(1); opacity: 1; }
    .win-pill { transform: scale(1); opacity: 1; }
  }
</style>
