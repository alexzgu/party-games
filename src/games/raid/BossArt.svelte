<script lang="ts">
  import type { BossId, BossPhase, CalloutKind } from './state';

  export type BossMood = 'idle' | 'charging' | 'stunned' | 'weakspot' | 'enraged' | 'defeated';

  let {
    bossId,
    phase = 1,
    callout = 'skirmish',
    hitFlash = false,
    defeated = false,
    compact = false,
  }: {
    bossId: BossId;
    phase?: BossPhase;
    callout?: CalloutKind;
    hitFlash?: boolean;
    defeated?: boolean;
    compact?: boolean;
  } = $props();

  const mood = $derived<BossMood>(
    defeated
      ? 'defeated'
      : callout === 'stunned'
        ? 'stunned'
        : callout === 'charge' || callout === 'blast'
          ? 'charging'
          : callout === 'weakspot'
            ? 'weakspot'
            : phase === 3
              ? 'enraged'
              : 'idle',
  );

  const enraged = $derived(!defeated && phase === 3);
</script>

<div
  class="art {mood}"
  class:hit={hitFlash && !defeated}
  class:enraged
  class:compact
  aria-hidden="true"
>
  <svg viewBox="0 0 220 150" class="svg">
    <!-- Backdrop aura -->
    <circle cx="110" cy="78" r="64" class="aura" />
    {#if enraged}
      <circle cx="110" cy="78" r="58" class="rage-ring" />
    {/if}

    <g class="rig">
      {#if bossId === 'wyrm'}
        <!-- Ember Wyrm: Fire Dragon -->
        <!-- Wings -->
        <path class="wing-l" d="M74 78 L20 34 L34 66 L18 76 L46 84 L38 96 L78 92 Z" fill="color-mix(in srgb, var(--c-forehead) 78%, var(--bg-sunk))" stroke="var(--text)" stroke-width="2.5" stroke-linejoin="round" />
        <path class="wing-r" d="M146 78 L200 34 L186 66 L202 76 L174 84 L182 96 L142 92 Z" fill="color-mix(in srgb, var(--c-forehead) 78%, var(--bg-sunk))" stroke="var(--text)" stroke-width="2.5" stroke-linejoin="round" />
        <!-- Tail & Body -->
        <path d="M74 128 Q110 144 146 128 L138 78 Q110 60 82 78 Z" fill="var(--c-forehead)" stroke="var(--text)" stroke-width="2.5" />
        <!-- Belly plates / core -->
        <ellipse cx="110" cy="104" rx="20" ry="22" class="core" />
        <path d="M94 98 H126 M93 108 H127 M98 118 H122" stroke="var(--bg-sunk)" stroke-width="2.2" stroke-linecap="round" opacity="0.6" />
        <!-- Horns -->
        <path d="M88 46 L70 18 L98 38 Z" fill="var(--c-gold)" stroke="var(--text)" stroke-width="2.2" stroke-linejoin="round" />
        <path d="M132 46 L150 18 L122 38 Z" fill="var(--c-gold)" stroke="var(--text)" stroke-width="2.2" stroke-linejoin="round" />
        <!-- Head -->
        <path d="M78 58 Q110 30 142 58 L134 84 Q110 92 86 84 Z" fill="var(--c-forehead)" stroke="var(--text)" stroke-width="2.5" stroke-linejoin="round" />
        <!-- Eyes -->
        {#if mood === 'defeated'}
          <path d="M90 56 L100 66 M100 56 L90 66 M120 56 L130 66 M130 56 L120 66" stroke="var(--text)" stroke-width="3" stroke-linecap="round" />
        {:else if mood === 'stunned'}
          <circle cx="96" cy="61" r="6" fill="var(--c-gold)" stroke="var(--bg-sunk)" stroke-width="2" />
          <circle cx="124" cy="61" r="6" fill="var(--c-gold)" stroke="var(--bg-sunk)" stroke-width="2" />
          <circle cx="96" cy="61" r="2" fill="var(--bg-sunk)" />
          <circle cx="124" cy="61" r="2" fill="var(--bg-sunk)" />
        {:else}
          <polygon points="88,56 104,62 92,66" fill="var(--c-gold)" />
          <polygon points="132,56 116,62 128,66" fill="var(--c-gold)" />
        {/if}
        <!-- Fangs / flame maw -->
        <path d="M94 76 Q110 86 126 76" fill="none" stroke="var(--bg-sunk)" stroke-width="3" stroke-linecap="round" />
        <polygon points="98,77 102,84 106,78" fill="var(--text)" />
        <polygon points="114,78 118,84 122,77" fill="var(--text)" />

      {:else if bossId === 'kraken'}
        <!-- Glitch Kraken: Cyber Kraken -->
        <!-- Tentacles -->
        <path class="tent-l" d="M78 96 Q44 92 28 114 Q42 126 62 114 Q74 108 82 112" fill="none" stroke="var(--c-gibberish)" stroke-width="11" stroke-linecap="round" />
        <path class="tent-r" d="M142 96 Q176 92 192 114 Q178 126 158 114 Q146 108 138 112" fill="none" stroke="var(--c-gibberish)" stroke-width="11" stroke-linecap="round" />
        <path d="M84 106 Q56 130 48 140 M136 106 Q164 130 172 140 M100 112 Q94 134 86 142 M120 112 Q126 134 134 142" fill="none" stroke="color-mix(in srgb, var(--c-gibberish) 82%, var(--c-dial))" stroke-width="9" stroke-linecap="round" />
        <!-- Mantle / Dome -->
        <path d="M72 86 C68 34 152 34 148 86 C146 108 132 116 110 116 C88 116 74 108 72 86 Z" fill="var(--c-gibberish)" stroke="var(--text)" stroke-width="2.5" />
        <!-- Circuit lines -->
        <path d="M84 54 L96 46 L124 46 L136 54" fill="none" stroke="var(--c-dial)" stroke-width="2.4" stroke-linecap="round" />
        <circle cx="110" cy="40" r="4" fill="var(--c-dial)" />
        <!-- Cyber Visor / Eye Core -->
        <rect x="82" y="64" width="56" height="22" rx="11" fill="var(--bg-sunk)" stroke="var(--c-dial)" stroke-width="2.4" />
        {#if mood === 'defeated'}
          <path d="M98 70 L108 80 M108 70 L98 80 M114 70 L124 80 M124 70 L114 80" stroke="var(--c-bad)" stroke-width="2.8" stroke-linecap="round" />
        {:else if mood === 'stunned'}
          <path d="M90 75 Q100 68 110 75 T130 75" fill="none" stroke="var(--c-gold)" stroke-width="3" stroke-linecap="round" />
        {:else}
          <circle cx="110" cy="75" r="8" class="core" />
          <circle cx="110" cy="75" r="3" fill="var(--bg-sunk)" />
        {/if}
        <!-- Glitch bars -->
        <rect x="64" y="60" width="12" height="4" rx="2" fill="var(--c-dial)" opacity="0.85" />
        <rect x="144" y="72" width="14" height="4" rx="2" fill="var(--c-rather)" opacity="0.85" />

      {:else}
        <!-- Clockwork Titan: Iron Giant -->
        <!-- Gear halo -->
        <g class="gear">
          <circle cx="110" cy="64" r="34" fill="none" stroke="var(--c-quiz)" stroke-width="6" stroke-dasharray="10 8" opacity="0.8" />
        </g>
        <!-- Shoulders & Arms -->
        <rect x="38" y="66" width="28" height="48" rx="10" fill="var(--surface-hi)" stroke="var(--text)" stroke-width="2.5" />
        <rect x="154" y="66" width="28" height="48" rx="10" fill="var(--surface-hi)" stroke="var(--text)" stroke-width="2.5" />
        <!-- Torso -->
        <rect x="68" y="62" width="84" height="68" rx="14" fill="var(--surface)" stroke="var(--text)" stroke-width="2.5" />
        <!-- Chest Reactor Core -->
        <circle cx="110" cy="96" r="18" fill="var(--bg-sunk)" stroke="var(--c-quiz)" stroke-width="3" />
        <circle cx="110" cy="96" r="10" class="core" />
        <!-- Head -->
        <rect x="82" y="28" width="56" height="36" rx="10" fill="var(--surface-hi)" stroke="var(--text)" stroke-width="2.5" />
        <!-- Antenna -->
        <line x1="110" y1="28" x2="110" y2="14" stroke="var(--c-quiz)" stroke-width="3.5" stroke-linecap="round" />
        <circle cx="110" cy="12" r="4.5" fill="var(--c-quiz)" />
        <!-- Eyes -->
        {#if mood === 'defeated'}
          <path d="M92 42 L102 52 M102 42 L92 52 M118 42 L128 52 M128 42 L118 52" stroke="var(--c-bad)" stroke-width="3" stroke-linecap="round" />
        {:else if mood === 'stunned'}
          <circle cx="97" cy="46" r="5.5" fill="var(--c-gold)" />
          <circle cx="123" cy="46" r="5.5" fill="var(--c-gold)" />
        {:else}
          <rect x="90" y="42" width="40" height="9" rx="4.5" fill="var(--c-quiz)" />
          <rect x="104" y="44" width="12" height="5" rx="2.5" fill="var(--c-bad)" />
        {/if}
      {/if}
    </g>

    <!-- Overlay cues for Stunned / Weak Spot / Charging -->
    {#if mood === 'stunned'}
      <g class="stars">
        <text x="64" y="28" font-size="18">★</text>
        <text x="106" y="18" font-size="16">✦</text>
        <text x="146" y="28" font-size="18">★</text>
      </g>
    {:else if mood === 'weakspot'}
      <g class="reticle">
        <circle cx="110" cy="94" r="24" fill="none" stroke="var(--c-good)" stroke-width="3" stroke-dasharray="7 5" />
        <path d="M110 64 V74 M110 114 V124 M80 94 H90 M130 94 H140" stroke="var(--c-good)" stroke-width="3" stroke-linecap="round" />
      </g>
    {:else if mood === 'charging'}
      <g class="danger-sparks">
        <circle cx="48" cy="42" r="5" fill="var(--c-bad)" />
        <circle cx="172" cy="42" r="5" fill="var(--c-bad)" />
        <circle cx="110" cy="18" r="6" fill="var(--c-pass)" />
      </g>
    {/if}
  </svg>
</div>

<style>
  .art {
    width: min(260px, 100%);
    margin: 0 auto;
    transition: filter var(--dur-fast) ease, transform var(--dur-fast) ease;
  }
  .art.compact {
    width: min(176px, 56vw);
  }
  .svg {
    width: 100%;
    height: auto;
    display: block;
    overflow: visible;
  }
  .aura {
    fill: color-mix(in srgb, var(--accent) 16%, transparent);
    transition: fill var(--dur) ease;
  }
  .core {
    fill: var(--c-gold);
    transition: fill var(--dur-fast) ease;
  }
  .rage-ring {
    fill: none;
    stroke: var(--c-bad);
    stroke-width: 3;
    stroke-dasharray: 12 8;
    transform-origin: 110px 78px;
    animation: spin 9s linear infinite;
  }
  .gear {
    transform-origin: 110px 64px;
    animation: spin 10s linear infinite;
  }

  /* Moods */
  .idle .rig { animation: float 2.8s ease-in-out infinite; }
  .charging .aura { fill: color-mix(in srgb, var(--c-bad) 30%, transparent); }
  .charging .core { fill: var(--c-bad); }
  .charging .rig { animation: chargeShake 0.35s ease-in-out infinite; }
  .danger-sparks { animation: pulse 0.55s ease-in-out infinite; }

  .stunned .aura { fill: color-mix(in srgb, var(--c-gold) 28%, transparent); }
  .stunned .rig { transform-origin: 110px 95px; animation: dizzy 1.4s ease-in-out infinite; }
  .stars { fill: var(--c-gold); animation: float 1s ease-in-out infinite; }

  .weakspot .aura { fill: color-mix(in srgb, var(--c-good) 24%, transparent); }
  .weakspot .core { fill: var(--c-good); }
  .reticle { transform-origin: 110px 94px; animation: reticlePulse 0.9s ease-in-out infinite; }

  .enraged .aura { fill: color-mix(in srgb, var(--c-bad) 24%, transparent); }
  .enraged.idle .rig { animation: float 1.7s ease-in-out infinite; }

  .hit .rig {
    filter: brightness(1.75) contrast(1.1);
    transform: translateY(-4px) scale(0.96);
  }
  .defeated {
    opacity: 0.55;
    filter: grayscale(0.75);
  }
  .defeated .rig {
    transform-origin: 110px 120px;
    transform: rotate(-8deg) translateY(8px);
  }

  @keyframes float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-6px); }
  }
  @keyframes chargeShake {
    0%, 100% { transform: translateX(0) scale(1.03); }
    25% { transform: translateX(-3px) scale(1.04); }
    75% { transform: translateX(3px) scale(1.04); }
  }
  @keyframes dizzy {
    0%, 100% { transform: rotate(-4deg); }
    50% { transform: rotate(4deg); }
  }
  @keyframes reticlePulse {
    0%, 100% { transform: scale(0.94); opacity: 0.85; }
    50% { transform: scale(1.08); opacity: 1; }
  }
  @keyframes pulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 1; }
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .rig, .gear, .rage-ring, .stars, .reticle, .danger-sparks {
      animation: none !important;
    }
  }
</style>
