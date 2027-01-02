<script lang="ts">
  import Avatar from '../../components/room/Avatar.svelte';
  import type { CutIn } from './cutin.svelte';

  let { cutIn }: { cutIn: CutIn | null } = $props();
</script>

{#if cutIn}
  {#key cutIn.key}
    <div
      class="cutin-layer"
      class:is-win={cutIn.theme === 'win'}
      data-theme={cutIn.theme}
      style:--ci-out-delay="{cutIn.outDelayMs}ms"
      style:--ci-out-dur="{cutIn.outDurMs}ms"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div class="flash-scrim" aria-hidden="true"></div>

      <div class="ribbon">
        <!-- Layered Kōkasen (効果線) speed lines (duplicated for seamless GPU scroll) -->
        <div class="lines-track lines-slow" aria-hidden="true">
          {#each [0, 1] as copy (copy)}
            <svg class="speedlines" viewBox="0 0 1200 220" preserveAspectRatio="none">
              <polygon points="0,14 680,10 0,21" fill="var(--ci-hi)" opacity="0.26" />
              <polygon points="1200,30 420,35 1200,42" fill="var(--ci-accent)" opacity="0.32" />
              <polygon points="0,58 840,54 0,65" fill="#fff" opacity="0.18" />
              <polygon points="1200,82 260,86 1200,93" fill="var(--ci-hi)" opacity="0.22" />
              <polygon points="0,118 760,115 0,126" fill="var(--ci-accent)" opacity="0.28" />
              <polygon points="1200,146 380,142 1200,154" fill="#fff" opacity="0.22" />
              <polygon points="0,174 900,171 0,183" fill="var(--ci-hi)" opacity="0.26" />
              <polygon points="1200,196 460,199 1200,208" fill="var(--ci-accent)" opacity="0.34" />
            </svg>
          {/each}
        </div>

        <div class="lines-track lines-fast" aria-hidden="true">
          {#each [0, 1] as copy (copy)}
            <svg class="speedlines" viewBox="0 0 1200 220" preserveAspectRatio="none">
              <rect x="40" y="24" width="380" height="2.5" fill="var(--ci-hi)" opacity="0.55" />
              <rect x="540" y="44" width="520" height="2" fill="#fff" opacity="0.48" />
              <rect x="180" y="70" width="460" height="3" fill="var(--ci-spark)" opacity="0.52" />
              <rect x="740" y="102" width="420" height="2" fill="var(--ci-hi)" opacity="0.6" />
              <rect x="0" y="132" width="500" height="2.5" fill="#fff" opacity="0.44" />
              <rect x="460" y="160" width="600" height="3" fill="var(--ci-spark)" opacity="0.5" />
              <rect x="120" y="188" width="420" height="2" fill="var(--ci-hi)" opacity="0.52" />
              <rect x="660" y="206" width="340" height="2" fill="#fff" opacity="0.45" />
              <rect x="40" y="24" width="120" height="2.5" transform="translate(600 0)" fill="#fff" opacity="0.6" />
            </svg>
          {/each}
        </div>

        <div class="radial-flare" aria-hidden="true"></div>
        <div class="slash-sweep" aria-hidden="true"></div>

        {#if cutIn.theme === 'win'}
          <div class="glints" aria-hidden="true">
            <span class="glint g1"></span>
            <span class="glint g2"></span>
            <span class="glint g3"></span>
            <span class="glint g4"></span>
          </div>
        {/if}

        <div class="ribbon-border top" aria-hidden="true"></div>
        <div class="ribbon-border bottom" aria-hidden="true"></div>

        <div class="ribbon-inner">
          <div class="player-badge">
            <div class="avatar-halo">
              <div class="avatar-scale">
                <Avatar name={cutIn.name} color={cutIn.seat} size={60} />
              </div>
            </div>
            <div class="identity">
              <span class="wind-pill" aria-hidden="true">{cutIn.windHanzi}</span>
              <span class="player-name">{cutIn.name}</span>
            </div>
          </div>

          <div class="calligraphy">
            <div class="hanzi-wrap">
              <span class="hanzi-glow" aria-hidden="true">{cutIn.hanzi}</span>
              <span class="hanzi">{cutIn.hanzi}</span>
            </div>
            <span class="sublabel">{cutIn.sublabel}</span>
          </div>
        </div>
      </div>
    </div>
  {/key}
{/if}

<style>
  .cutin-layer {
    --ci-deep: #022c22;
    --ci-primary: #059669;
    --ci-accent: #10b981;
    --ci-hi: #6ee7b7;
    --ci-spark: #d1fae5;
    --ci-text-top: #ffffff;
    --ci-text-bot: #a7f3d0;
    --ci-stroke: #011e17;
    --ci-out-delay: 1090ms;
    --ci-out-dur: 260ms;

    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: var(--z-overlay);
    display: grid;
    place-items: center;
    overflow: hidden;
  }

  .cutin-layer[data-theme='chow'] {
    --ci-deep: #022c22;
    --ci-primary: #059669;
    --ci-accent: #10b981;
    --ci-hi: #6ee7b7;
    --ci-spark: #a7f3d0;
    --ci-text-top: #f0fdf4;
    --ci-text-bot: #6ee7b7;
    --ci-stroke: #021d16;
  }

  .cutin-layer[data-theme='pong'] {
    --ci-deep: #082f49;
    --ci-primary: #0369a1;
    --ci-accent: #38bdf8;
    --ci-hi: #bae6fd;
    --ci-spark: #e0f2fe;
    --ci-text-top: #f0f9ff;
    --ci-text-bot: #7dd3fc;
    --ci-stroke: #051e30;
  }

  .cutin-layer[data-theme='kong'] {
    --ci-deep: #2e1065;
    --ci-primary: #6d28d9;
    --ci-accent: #c084fc;
    --ci-hi: #fde047;
    --ci-spark: #fef08a;
    --ci-text-top: #fefce8;
    --ci-text-bot: #e9d5ff;
    --ci-stroke: #19073b;
  }

  .cutin-layer[data-theme='tenpai'] {
    --ci-deep: #451a03;
    --ci-primary: #b45309;
    --ci-accent: #fbbf24;
    --ci-hi: #fef08a;
    --ci-spark: #ffffff;
    --ci-text-top: #ffffff;
    --ci-text-bot: #fcd34d;
    --ci-stroke: #290e02;
  }

  .cutin-layer[data-theme='win'] {
    --ci-deep: #450a0a;
    --ci-primary: #991b1b;
    --ci-accent: #ef4444;
    --ci-hi: #fde047;
    --ci-spark: #fef9c3;
    --ci-text-top: #fffbeb;
    --ci-text-bot: #fde047;
    --ci-stroke: #2b0404;
  }

  .flash-scrim {
    position: absolute;
    inset: 0;
    background: radial-gradient(
      ellipse 85% 42% at 50% 50%,
      color-mix(in srgb, var(--ci-accent) 28%, transparent) 0%,
      rgb(4 3 12 / 0.56) 65%,
      rgb(4 3 12 / 0.34) 100%
    );
    animation: scrim-flash 260ms var(--ease-out) both,
      layer-out var(--ci-out-dur, 260ms) ease-in var(--ci-out-delay) forwards;
  }

  .is-win .flash-scrim {
    background: radial-gradient(
      ellipse 95% 48% at 50% 50%,
      color-mix(in srgb, var(--ci-hi) 30%, transparent) 0%,
      color-mix(in srgb, var(--ci-primary) 42%, rgb(6 3 14 / 0.64)) 55%,
      rgb(4 3 12 / 0.5) 100%
    );
  }

  .ribbon {
    position: relative;
    width: 118vw;
    min-height: clamp(148px, 24vh, 212px);
    display: grid;
    place-items: center;
    overflow: hidden;
    transform: rotate(-3deg);
    background: linear-gradient(
      102deg,
      color-mix(in srgb, var(--ci-deep) 96%, #000) 0%,
      color-mix(in srgb, var(--ci-primary) 92%, #000) 42%,
      color-mix(in srgb, var(--ci-deep) 90%, var(--ci-accent)) 74%,
      color-mix(in srgb, var(--ci-deep) 96%, #000) 100%
    );
    box-shadow:
      0 18px 60px rgb(0 0 0 / 0.68),
      0 0 42px color-mix(in srgb, var(--ci-accent) 44%, transparent),
      inset 0 0 56px color-mix(in srgb, var(--ci-hi) 18%, transparent);
    animation:
      ribbon-in 240ms var(--ease-out) both,
      ribbon-out var(--ci-out-dur, 260ms) ease-in var(--ci-out-delay) forwards;
    will-change: transform, opacity;
  }

  .is-win .ribbon {
    min-height: clamp(164px, 27vh, 232px);
    box-shadow:
      0 22px 72px rgb(0 0 0 / 0.78),
      0 0 64px color-mix(in srgb, var(--ci-hi) 52%, transparent),
      0 0 110px color-mix(in srgb, var(--ci-accent) 45%, transparent),
      inset 0 0 70px color-mix(in srgb, var(--ci-hi) 26%, transparent);
  }

  .ribbon-border {
    position: absolute;
    left: 0;
    right: 0;
    height: 6px;
    z-index: 4;
    pointer-events: none;
  }

  .ribbon-border.top {
    top: 0;
    background: linear-gradient(90deg, var(--ci-accent), var(--ci-hi) 35%, #fff 50%, var(--ci-hi) 65%, var(--ci-accent));
    box-shadow:
      0 2px 14px color-mix(in srgb, var(--ci-hi) 85%, transparent),
      0 4px 0 rgb(0 0 0 / 0.45);
  }

  .ribbon-border.bottom {
    bottom: 0;
    background: linear-gradient(90deg, var(--ci-accent), var(--ci-hi) 30%, #fff 50%, var(--ci-hi) 70%, var(--ci-accent));
    box-shadow:
      0 -2px 14px color-mix(in srgb, var(--ci-hi) 85%, transparent),
      0 -4px 0 rgb(0 0 0 / 0.45);
  }

  .lines-track {
    position: absolute;
    inset: 0;
    width: 200%;
    display: flex;
    z-index: 1;
    will-change: transform;
  }

  .speedlines {
    width: 50%;
    height: 100%;
    flex: none;
  }

  .lines-slow {
    animation: lines-stream 680ms linear infinite;
  }

  .lines-fast {
    animation: lines-stream-fast 340ms steps(6, end) infinite;
    mix-blend-mode: screen;
  }

  .radial-flare {
    position: absolute;
    inset: -20% 8%;
    z-index: 1;
    background:
      linear-gradient(
        108deg,
        transparent 18%,
        color-mix(in srgb, var(--ci-hi) 24%, transparent) 30%,
        transparent 38%,
        color-mix(in srgb, var(--ci-accent) 28%, transparent) 58%,
        transparent 68%
      ),
      radial-gradient(
        ellipse 42% 90% at 62% 50%,
        color-mix(in srgb, var(--ci-hi) 34%, transparent) 0%,
        transparent 72%
      );
    opacity: 0.9;
  }

  .slash-sweep {
    position: absolute;
    top: -40%;
    bottom: -40%;
    left: 0;
    width: 22vw;
    z-index: 3;
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgb(255 255 255 / 0.14) 30%,
      rgb(255 255 255 / 0.85) 50%,
      color-mix(in srgb, var(--ci-hi) 55%, transparent) 66%,
      transparent 100%
    );
    transform: translate3d(-35vw, 0, 0) skewX(-24deg);
    animation: slash-zip 460ms var(--ease-out) 60ms both;
    will-change: transform, opacity;
  }

  .is-win .slash-sweep {
    animation: slash-zip 520ms var(--ease-out) 60ms both,
      slash-zip 560ms var(--ease-out) 760ms forwards;
  }

  .glints {
    position: absolute;
    inset: 0;
    z-index: 3;
  }

  .glint {
    position: absolute;
    width: 18px;
    height: 18px;
    background: var(--ci-spark);
    clip-path: polygon(50% 0%, 62% 38%, 100% 50%, 62% 62%, 50% 100%, 38% 62%, 0% 50%, 38% 38%);
    filter: drop-shadow(0 0 8px var(--ci-hi));
    animation: glint-twinkle 620ms var(--ease-spring) both;
  }

  .g1 { top: 18%; left: 16%; animation-delay: 140ms; transform: scale(1.1); }
  .g2 { bottom: 20%; left: 32%; animation-delay: 260ms; transform: scale(0.8); }
  .g3 { top: 22%; right: 17%; animation-delay: 200ms; transform: scale(1.3); }
  .g4 { bottom: 18%; right: 28%; animation-delay: 320ms; transform: scale(0.95); }

  .ribbon-inner {
    position: relative;
    z-index: 5;
    width: min(92vw, 900px);
    padding: 16px 24px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: clamp(20px, 5vw, 56px);
    transform: rotate(3deg);
  }

  /* Left impact player badge */
  .player-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 0 1 auto;
    animation: badge-slam 320ms var(--ease-spring) 40ms both;
    will-change: transform, opacity;
  }

  .avatar-halo {
    position: relative;
    padding: 5px;
    border-radius: 50%;
    background: linear-gradient(145deg, #fff, var(--ci-hi) 40%, var(--ci-accent));
    box-shadow:
      0 0 0 3px var(--ci-stroke),
      0 0 26px color-mix(in srgb, var(--ci-hi) 80%, transparent),
      0 8px 22px rgb(0 0 0 / 0.55);
  }

  .avatar-scale {
    display: grid;
    place-items: center;
    border-radius: 50%;
  }

  .identity {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: min(40vw, 220px);
    padding: 4px 12px 4px 6px;
    border-radius: 999px;
    background: rgb(5 4 14 / 0.78);
    border: 1.5px solid color-mix(in srgb, var(--ci-hi) 72%, transparent);
    box-shadow: 0 4px 12px rgb(0 0 0 / 0.45);
  }

  .wind-pill {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: linear-gradient(145deg, var(--ci-hi), var(--ci-accent));
    color: var(--ci-stroke);
    font-family: 'Noto Serif TC', 'PingFang TC', 'Hiragino Mincho ProN', var(--font-display), serif;
    font-weight: 900;
    font-size: 0.9rem;
    line-height: 1;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.65);
  }

  .player-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-body);
    font-weight: 800;
    font-size: 0.92rem;
    letter-spacing: 0.02em;
    color: #ffffff;
    text-shadow: 0 1px 4px rgb(0 0 0 / 0.65);
  }

  /* Hero calligraphy */
  .calligraphy {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 0;
    animation: hanzi-slam 360ms var(--ease-spring) 20ms both;
    will-change: transform, opacity;
  }

  .hanzi-wrap {
    position: relative;
    display: grid;
    place-items: center;
  }

  .hanzi,
  .hanzi-glow {
    font-family: 'Noto Serif TC', 'PingFang TC', 'Hiragino Mincho ProN', var(--font-display), serif;
    font-weight: 900;
    font-size: clamp(3.4rem, 11vw, 6.2rem);
    line-height: 1.02;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }

  .is-win .hanzi,
  .is-win .hanzi-glow {
    font-size: clamp(3.6rem, 12vw, 6.8rem);
  }

  .hanzi-glow {
    position: absolute;
    inset: 0;
    color: transparent;
    -webkit-text-stroke: 12px var(--ci-stroke);
    filter: drop-shadow(0 0 22px var(--ci-hi)) drop-shadow(0 6px 0 rgb(0 0 0 / 0.65));
    user-select: none;
  }

  .hanzi {
    position: relative;
    background: linear-gradient(180deg, var(--ci-text-top) 18%, var(--ci-hi) 68%, var(--ci-text-bot) 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    -webkit-text-stroke: 3px var(--ci-stroke);
    paint-order: stroke fill;
    filter: drop-shadow(0 4px 0 var(--ci-stroke)) drop-shadow(0 10px 24px rgb(0 0 0 / 0.55));
  }

  .sublabel {
    padding: 5px 16px;
    border-radius: 6px;
    background: linear-gradient(90deg, rgb(5 4 14 / 0.88), color-mix(in srgb, var(--ci-deep) 92%, #000));
    border: 1.5px solid color-mix(in srgb, var(--ci-hi) 80%, transparent);
    box-shadow:
      0 4px 0 rgb(0 0 0 / 0.55),
      0 0 18px color-mix(in srgb, var(--ci-accent) 45%, transparent);
    color: var(--ci-spark);
    font-family: var(--font-display);
    font-weight: 900;
    font-size: clamp(0.8rem, 2.3vw, 1.05rem);
    letter-spacing: 0.2em;
    text-transform: uppercase;
    white-space: nowrap;
    line-height: 1.1;
  }

  .is-win .sublabel {
    color: #fffbeb;
    border-color: var(--ci-hi);
    background: linear-gradient(90deg, #450a0a, #7f1d1d 50%, #450a0a);
    box-shadow:
      0 4px 0 rgb(0 0 0 / 0.65),
      0 0 24px color-mix(in srgb, var(--ci-hi) 65%, transparent);
  }

  @keyframes scrim-flash {
    from { opacity: 0; }
    to { opacity: 1; }
  }

  @keyframes layer-out {
    from { opacity: 1; }
    to { opacity: 0; }
  }

  @keyframes ribbon-in {
    0% {
      opacity: 0;
      transform: rotate(-3deg) scaleY(0.12) translate3d(-12vw, 0, 0);
    }
    55% {
      opacity: 1;
      transform: rotate(-3deg) scaleY(1.06) translate3d(0, 0, 0);
    }
    100% {
      opacity: 1;
      transform: rotate(-3deg) scaleY(1) translate3d(0, 0, 0);
    }
  }

  @keyframes ribbon-out {
    0% {
      opacity: 1;
      transform: rotate(-3deg) scaleY(1) translate3d(0, 0, 0);
    }
    100% {
      opacity: 0;
      transform: rotate(-3deg) scaleY(0.2) translate3d(14vw, 0, 0);
    }
  }

  @keyframes lines-stream {
    from { transform: translate3d(0, 0, 0); }
    to { transform: translate3d(-50%, 0, 0); }
  }

  @keyframes lines-stream-fast {
    from { transform: translate3d(-50%, 0, 0); }
    to { transform: translate3d(0, 0, 0); }
  }

  @keyframes slash-zip {
    0% {
      opacity: 0;
      transform: translate3d(-35vw, 0, 0) skewX(-24deg);
    }
    20% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(135vw, 0, 0) skewX(-24deg);
    }
  }

  @keyframes badge-slam {
    0% {
      opacity: 0;
      transform: translate3d(-36px, 0, 0) scale(0.76);
    }
    100% {
      opacity: 1;
      transform: translate3d(0, 0, 0) scale(1);
    }
  }

  @keyframes hanzi-slam {
    0% {
      opacity: 0;
      transform: scale(1.38) translate3d(16px, -6px, 0);
    }
    65% {
      opacity: 1;
      transform: scale(0.96) translate3d(0, 0, 0);
    }
    100% {
      opacity: 1;
      transform: scale(1) translate3d(0, 0, 0);
    }
  }

  @keyframes glint-twinkle {
    0% { opacity: 0; scale: 0.2; rotate: -45deg; }
    45% { opacity: 1; scale: 1.2; rotate: 12deg; }
    100% { opacity: 0.78; scale: 1; rotate: 0deg; }
  }

  @media (max-width: 560px) {
    .ribbon {
      min-height: 132px;
      width: 124vw;
    }

    .is-win .ribbon {
      min-height: 146px;
    }

    .ribbon-inner {
      width: 96vw;
      padding: 12px 14px;
      gap: 14px;
    }

    .player-badge {
      gap: 6px;
    }

    .avatar-halo {
      padding: 4px;
    }

    .avatar-scale {
      width: 50px;
      height: 50px;
    }

    .avatar-scale :global(.avatar) {
      transform: scale(0.833);
    }

    .identity {
      max-width: 34vw;
      padding: 3px 9px 3px 4px;
      gap: 4px;
    }

    .wind-pill {
      width: 20px;
      height: 20px;
      font-size: 0.8rem;
    }

    .player-name {
      font-size: 0.8rem;
    }

    .hanzi,
    .hanzi-glow {
      font-size: clamp(2.6rem, 14vw, 3.8rem);
    }

    .is-win .hanzi,
    .is-win .hanzi-glow {
      font-size: clamp(2.75rem, 14.5vw, 4rem);
    }

    .hanzi-glow {
      -webkit-text-stroke: 9px var(--ci-stroke);
    }

    .hanzi {
      -webkit-text-stroke: 2px var(--ci-stroke);
    }

    .sublabel {
      padding: 4px 10px;
      font-size: max(min(var(--text-floor), calc(0.68rem / var(--text-scale))), 0.68rem);
      letter-spacing: 0.13em;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .flash-scrim,
    .ribbon,
    .player-badge,
    .calligraphy {
      animation: reduced-fade 200ms ease both;
    }

    .lines-slow,
    .lines-fast,
    .slash-sweep,
    .glint {
      animation: none;
    }

    .slash-sweep {
      opacity: 0;
    }

    .ribbon {
      transform: rotate(-3deg);
    }
  }

  @keyframes reduced-fade {
    from { opacity: 0; }
    to { opacity: 1; }
  }
</style>
