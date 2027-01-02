<script lang="ts">
  // Standalone Mahjong tile renderer with custom inline SVG art for all 34 kinds (0..33).
  // Matches the shared TileKind contract:
  //   0..8   Characters (1-9 Wan / 萬)
  //   9..17  Dots / Circles (1-9 Tong / 筒)
  //   18..26 Bamboo (1-9 Suo / 索)
  //   27..30 Winds (East 東, South 南, West 西, North 北)
  //   31..33 Dragons (Red 中, Green 發, White 白)
  // Physical TileId (0..135) maps via `tile >> 2` when `byKind` is false.

  let {
    tile = 0,
    byKind = false,
    size = 'md',
    labeled = true,
    hideBadge = false,
    back = false,
    selected = false,
    fresh = false,
    highlighted = false,
    matched = false,
    dim = false,
    disabled = false,
    pose = 'hand',
    depth = 'flat',
    onclick,
    tip,
  }: {
    tile?: number;
    byKind?: boolean;
    size?: 'xs' | 'sm' | 'md' | 'lg' | 'wall';
    labeled?: boolean;
    hideBadge?: boolean;
    back?: boolean;
    selected?: boolean;
    fresh?: boolean;
    highlighted?: boolean;
    matched?: boolean;
    dim?: boolean;
    disabled?: boolean;
    pose?: 'hand' | 'flat' | 'upright' | 'wall';
    depth?: 'flat' | '3d';
    onclick?: () => void;
    tip?: string;
  } = $props();

  const R = 'var(--tile-red)';
  const G = 'var(--tile-green)';
  const B = 'var(--tile-blue)';
  const K = 'var(--tile-ink)';

  const CHAR_NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
  const WIND_GLYPHS = ['東', '南', '西', '北'] as const;
  const WIND_NAMES = ['East Wind', 'South Wind', 'West Wind', 'North Wind'] as const;
  const WIND_BADGES = ['E', 'S', 'W', 'N'] as const;
  const DRAGON_NAMES = ['Red Dragon', 'Green Dragon', 'White Dragon'] as const;
  const DRAGON_BADGES = ['R', 'G', 'W'] as const;
  const DRAGON_COLORS = [R, G, B] as const;

  type DotSpec = readonly [cx: number, cy: number, r: number, color: string];
  const DOT_LAYOUTS: Record<number, readonly DotSpec[]> = {
    2: [
      [22, 22, 7.6, G],
      [22, 44, 7.6, B],
    ],
    3: [
      [12.5, 20, 5.9, B],
      [22, 33, 5.9, R],
      [31.5, 46, 5.9, G],
    ],
    4: [
      [13.5, 22.5, 6.2, B],
      [30.5, 22.5, 6.2, G],
      [13.5, 43.5, 6.2, G],
      [30.5, 43.5, 6.2, B],
    ],
    5: [
      [12.5, 20.5, 5.4, B],
      [31.5, 20.5, 5.4, G],
      [22, 33, 5.4, R],
      [12.5, 45.5, 5.4, G],
      [31.5, 45.5, 5.4, B],
    ],
    6: [
      [14, 19.5, 5.2, G],
      [30, 19.5, 5.2, G],
      [14, 34.5, 5.2, R],
      [30, 34.5, 5.2, R],
      [14, 46.5, 5.2, R],
      [30, 46.5, 5.2, R],
    ],
    7: [
      [11.5, 17.5, 4.5, G],
      [22, 21.5, 4.5, G],
      [32.5, 25.5, 4.5, G],
      [14, 36.5, 4.7, R],
      [30, 36.5, 4.7, R],
      [14, 47.5, 4.7, R],
      [30, 47.5, 4.7, R],
    ],
    8: [
      [14, 16.5, 4.5, B],
      [30, 16.5, 4.5, B],
      [14, 27.5, 4.5, B],
      [30, 27.5, 4.5, B],
      [14, 38.5, 4.5, B],
      [30, 38.5, 4.5, B],
      [14, 49.5, 4.5, B],
      [30, 49.5, 4.5, B],
    ],
    9: [
      [11, 18.5, 4.5, G],
      [22, 18.5, 4.5, G],
      [33, 18.5, 4.5, G],
      [11, 33, 4.5, R],
      [22, 33, 4.5, R],
      [33, 33, 4.5, R],
      [11, 47.5, 4.5, B],
      [22, 47.5, 4.5, B],
      [33, 47.5, 4.5, B],
    ],
  };

  type StalkSpec = readonly [cx: number, cy: number, h: number, color: string, rot?: number];
  const BAMBOO_LAYOUTS: Record<number, readonly StalkSpec[]> = {
    2: [
      [22, 22.5, 16, B],
      [22, 43, 16, G],
    ],
    3: [
      [22, 22, 16, B],
      [14, 42.5, 16, G],
      [30, 42.5, 16, G],
    ],
    4: [
      [14.5, 22.5, 16, B],
      [29.5, 22.5, 16, G],
      [14.5, 43, 16, G],
      [29.5, 43, 16, B],
    ],
    5: [
      [12, 22.5, 15.5, G],
      [32, 22.5, 15.5, B],
      [22, 33, 15.5, R],
      [12, 43.5, 15.5, B],
      [32, 43.5, 15.5, G],
    ],
    6: [
      [12, 22.5, 15.5, G],
      [22, 22.5, 15.5, G],
      [32, 22.5, 15.5, G],
      [12, 43, 15.5, B],
      [22, 43, 15.5, B],
      [32, 43, 15.5, B],
    ],
    7: [
      [22, 18, 12, R],
      [12, 33, 12, G],
      [22, 33, 12, B],
      [32, 33, 12, G],
      [12, 48, 12, G],
      [22, 48, 12, B],
      [32, 48, 12, G],
    ],
    8: [
      [10.5, 22, 13.5, G],
      [17.5, 22, 13.5, G, 26],
      [26.5, 22, 13.5, G, -26],
      [33.5, 22, 13.5, G],
      [10.5, 43.5, 13.5, B],
      [17.5, 43.5, 13.5, B, -26],
      [26.5, 43.5, 13.5, B, 26],
      [33.5, 43.5, 13.5, B],
    ],
    9: [
      [12, 18, 12, G],
      [22, 18, 12, R],
      [32, 18, 12, B],
      [12, 33, 12, G],
      [22, 33, 12, R],
      [32, 33, 12, B],
      [12, 48, 12, G],
      [22, 48, 12, R],
      [32, 48, 12, B],
    ],
  };

  const PETALS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

  const rawKind = $derived(byKind ? tile : tile >> 2);
  const kind = $derived(Number.isFinite(rawKind) ? Math.max(0, Math.min(33, Math.trunc(rawKind))) : 0);

  const label = $derived.by(() => {
    if (back) return 'Face-down tile';
    if (kind <= 8) return `${kind + 1} Character`;
    if (kind <= 17) return `${kind - 8} Dot`;
    if (kind <= 26) return `${kind - 17} Bamboo`;
    if (kind <= 30) return WIND_NAMES[kind - 27];
    return DRAGON_NAMES[kind - 31];
  });

  const badge = $derived.by(() => {
    if (kind <= 8) return { text: String(kind + 1), color: R };
    if (kind <= 17) return { text: String(kind - 8), color: B };
    if (kind <= 26) return { text: String(kind - 17), color: G };
    if (kind <= 30) return { text: WIND_BADGES[kind - 27], color: K };
    return { text: DRAGON_BADGES[kind - 31], color: DRAGON_COLORS[kind - 31] };
  });
</script>

{#snippet dotPip(cx: number, cy: number, r: number, color: string)}
  <g>
    <circle {cx} {cy} {r} fill={color} />
    <circle {cx} {cy} r={r * 0.67} fill="none" stroke="var(--tile-face)" stroke-width={Math.max(0.85, r * 0.19)} />
    <circle {cx} {cy} r={r * 0.27} fill="var(--tile-face)" />
    {#if r >= 5.2}
      <circle {cx} {cy} r={r * 0.13} fill={color} />
    {/if}
  </g>
{/snippet}

{#snippet bambooStalk(cx: number, cy: number, h: number, color: string, rot = 0)}
  {@const hh = h / 2}
  {@const w = h >= 14 ? 4.8 : 4.2}
  {@const hw = w / 2}
  <g transform="translate({cx}, {cy}){rot ? ` rotate(${rot})` : ''}">
    <rect x={-hw * 0.72} y={-hh + 1.1} width={w * 0.72} height={h - 2.2} rx={hw * 0.35} fill={color} />
    <ellipse cx="0" cy={-hh + 1.5} rx={hw} ry="1.45" fill={color} />
    <ellipse cx="0" cy="0" rx={hw * 0.96} ry="1.3" fill={color} />
    <ellipse cx="0" cy={hh - 1.5} rx={hw} ry="1.45" fill={color} />
    <line x1="0" y1={-hh + 2.4} x2="0" y2="-1.5" stroke="var(--tile-face)" stroke-width="1.05" stroke-linecap="round" />
    <line x1="0" y1="1.5" x2="0" y2={hh - 2.4} stroke="var(--tile-face)" stroke-width="1.05" stroke-linecap="round" />
    <line x1={-hw * 0.52} y1="0" x2={hw * 0.52} y2="0" stroke="var(--tile-face)" stroke-width="0.7" stroke-linecap="round" opacity="0.88" />
  </g>
{/snippet}

{#snippet tileBody()}
  {#if back}
    <span class="back-face" aria-hidden="true">
      <svg class="art" viewBox="0 0 44 60" fill="none">
        <rect x="4.5" y="4.5" width="35" height="51" rx="4.5" stroke="rgb(255 255 255 / 0.24)" stroke-width="1.2" />
        <rect x="8" y="8" width="28" height="44" rx="2.5" stroke="rgb(255 255 255 / 0.14)" stroke-width="1" />
        <path d="M22 18 L28 30 L22 42 L16 30 Z" stroke="rgb(255 255 255 / 0.22)" stroke-width="1.2" fill="rgb(255 255 255 / 0.06)" />
        <circle cx="22" cy="30" r="2.4" fill="rgb(255 255 255 / 0.24)" />
      </svg>
    </span>
  {:else}
    {#if pose !== 'flat'}
      <span class="jade-rim" aria-hidden="true"></span>
    {/if}
    <span class="face" aria-hidden="true">
      {#if labeled && size !== 'xs' && !hideBadge}
        <span class="badge" style:color={badge.color}>{badge.text}</span>
      {/if}
      <svg class="art" viewBox="0 0 44 60" fill="none">
        {#if kind <= 8}
          <!-- Characters (1-9 Wan / 萬) -->
          <text
            x="22"
            y="24.5"
            text-anchor="middle"
            dominant-baseline="central"
            fill={K}
            class="glyph num"
          >{CHAR_NUMS[kind]}</text>
          <text
            x="22"
            y="45.5"
            text-anchor="middle"
            dominant-baseline="central"
            fill={R}
            class="glyph wan"
          >萬</text>
        {:else if kind === 9}
          <!-- 1 Dot: Ornate floral medallion -->
          <g transform="translate(22, 33)">
            <circle r="14.6" fill={B} />
            <circle r="12.5" fill="var(--tile-face)" />
            <circle r="11.4" fill="none" stroke={G} stroke-width="1.7" stroke-dasharray="3.1 1.9" />
            {#each PETALS as deg, i (deg)}
              <ellipse
                cx="0"
                cy="-8.1"
                rx="2.1"
                ry="3.1"
                fill={i % 2 === 0 ? R : G}
                transform="rotate({deg})"
              />
            {/each}
            <circle r="5.3" fill={R} />
            <circle r="3.2" fill="none" stroke="var(--tile-face)" stroke-width="1.05" />
            <circle r="1.25" fill="var(--tile-face)" />
          </g>
        {:else if kind <= 17}
          <!-- 2-9 Dots / Circles -->
          {#each DOT_LAYOUTS[kind - 8] as [cx, cy, r, color], i (`d${i}`)}
            {@render dotPip(cx, cy, r, color)}
          {/each}
        {:else if kind === 18}
          <!-- 1 Bamboo: Stylized sparrow / peacock bird -->
          <g>
            <!-- Perch twig -->
            <line x1="10" y1="51.5" x2="34" y2="51.5" stroke={G} stroke-width="2.2" stroke-linecap="round" />
            <line x1="17" y1="50.3" x2="17" y2="52.7" stroke="var(--tile-face)" stroke-width="0.8" />
            <line x1="27" y1="50.3" x2="27" y2="52.7" stroke="var(--tile-face)" stroke-width="0.8" />
            <!-- Legs -->
            <path d="M21 43.5 L19.5 51 M25.5 43.5 L26.5 51" stroke={R} stroke-width="1.5" stroke-linecap="round" />
            <!-- Tail plumes -->
            <path d="M17.5 35 Q9 36.5 7 42 Q12.5 40.5 18.5 38.5 Z" fill={B} />
            <path d="M18 37 Q10 41 7.5 47.5 Q12.5 45 19.5 41 Z" fill={R} />
            <path d="M19 39 Q12 45 10.5 51 Q16 47.5 21 42 Z" fill={G} />
            <!-- Body -->
            <path
              d="M17 34 C17 26.5 23 23.5 28 24.5 C32 25.5 33.5 30 32.5 35 C31.5 41 26.5 45 21 44.5 C17.5 44 16.5 39 17 34 Z"
              fill={G}
            />
            <!-- Crimson breast -->
            <path
              d="M27 26.8 C31 28 32.4 32.5 31 37 C29.5 40.5 26 42.5 23.6 42 C26.6 38.5 28 33 27 26.8 Z"
              fill={R}
            />
            <!-- Layered wing -->
            <path d="M18 33 C20 29 25 29.5 27.5 33.5 C26 37.5 21.5 39.5 17.8 38 Z" fill={B} />
            <path d="M19.8 33.5 Q22.5 32 25 34 M19.5 36 Q22 35 24.2 36.5" stroke="var(--tile-face)" stroke-width="1" stroke-linecap="round" />
            <!-- Crest -->
            <path d="M23.5 17.8 Q21.5 13 24.5 14 Q26 11.5 27.5 14.5 Q30 13.5 29 17.8 Z" fill={R} />
            <!-- Head & beak -->
            <path d="M30.6 20.5 L36.4 21.8 L30.6 23.5 Z" fill={R} />
            <circle cx="26.5" cy="21.5" r="4.8" fill={G} />
            <circle cx="28.2" cy="20.8" r="1.55" fill="var(--tile-face)" />
            <circle cx="28.6" cy="20.8" r="0.85" fill={K} />
          </g>
        {:else if kind <= 26}
          <!-- 2-9 Bamboo stalks -->
          {#each BAMBOO_LAYOUTS[kind - 17] as [cx, cy, h, color, rot], i (`b${i}`)}
            {@render bambooStalk(cx, cy, h, color, rot)}
          {/each}
        {:else if kind <= 30}
          <!-- Winds (East 東, South 南, West 西, North 北) -->
          <text
            x="22"
            y="35"
            text-anchor="middle"
            dominant-baseline="central"
            fill={K}
            class="glyph honor"
          >{WIND_GLYPHS[kind - 27]}</text>
        {:else if kind === 31}
          <!-- Red Dragon (中) -->
          <text
            x="22"
            y="35"
            text-anchor="middle"
            dominant-baseline="central"
            fill={R}
            class="glyph honor"
          >中</text>
        {:else if kind === 32}
          <!-- Green Dragon (發) -->
          <text
            x="22"
            y="35"
            text-anchor="middle"
            dominant-baseline="central"
            fill={G}
            class="glyph honor"
          >發</text>
        {:else}
          <!-- White Dragon (白板): ornate indigo double rectangle frame -->
          <g stroke={B} fill="none">
            <rect x="9.5" y="15" width="25" height="36" rx="2.5" stroke-width="2.7" />
            <rect x="13" y="18.5" width="18" height="29" rx="1.2" stroke-width="1.5" />
            <!-- Traditional corner key-fret accents -->
            <path d="M13 23.5 H17.5 V18.5 M31 23.5 H26.5 V18.5 M13 42.5 H17.5 V47.5 M31 42.5 H26.5 V47.5" stroke-width="1.6" />
            <path d="M9.5 33 H13 M31 33 H34.5 M22 15 V18.5 M22 47.5 V51" stroke-width="1.6" />
          </g>
        {/if}
      </svg>
    </span>
  {/if}
{/snippet}

{#if onclick}
  <button
    type="button"
    class="tile {size} pose-{pose}"
    class:back
    class:selected
    class:fresh
    class:highlighted
    class:matched
    class:depth-3d={depth === '3d'}
    class:dim
    {disabled}
    data-no-hold=""
    data-tip={tip}
    aria-label={label}
    aria-pressed={selected}
    {onclick}
  >
    {@render tileBody()}
  </button>
{:else}
  <span
    class="tile {size} pose-{pose}"
    class:back
    class:selected
    class:fresh
    class:highlighted
    class:matched
    class:depth-3d={depth === '3d'}
    class:dim
    role="img"
    aria-label={label}
    data-tip={tip}
  >
    {@render tileBody()}
  </span>
{/if}

<style>
  .tile {
    --tw: 44px;
    --r: calc(var(--tile-w, var(--tw)) * 0.14);
    --depth: 3px;
    position: relative;
    display: inline-flex;
    flex-direction: column;
    flex: none;
    width: var(--tile-w, var(--tw));
    aspect-ratio: 44 / 60;
    padding: 0;
    margin: 0;
    border: none;
    border-radius: var(--r);
    background: transparent;
    font: inherit;
    color: var(--tile-ink);
    user-select: none;
    -webkit-user-select: none;
    vertical-align: middle;
    transition:
      transform var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out),
      filter var(--dur-fast) var(--ease-out);
    box-shadow:
      0 var(--depth) 0 var(--tile-edge),
      0 6px 12px rgb(0 0 0 / 0.3);
  }

  .tile.pose-flat {
    --depth: 2px;
    box-shadow:
      0 var(--depth) 0 var(--tile-edge),
      0 3px 6px rgb(0 0 0 / 0.26);
  }

  .tile.pose-wall {
    --depth: 3px;
    aspect-ratio: 44 / 58;
  }

  .tile.depth-3d {
    --depth: 4px;
    box-shadow:
      0 1px 0 #e6dcc7,
      0 var(--depth) 0 var(--tile-edge),
      0 calc(var(--depth) + 1.5px) 0 #155c3f,
      0 calc(var(--depth) + 5px) 10px rgb(0 0 0 / 0.42);
  }

  .tile.pose-flat.depth-3d {
    --depth: 3px;
    box-shadow:
      0 1px 0 #e6dcc7,
      0 var(--depth) 0 var(--tile-edge),
      0 calc(var(--depth) + 1.5px) 0 #155c3f,
      0 calc(var(--depth) + 5px) 10px rgb(0 0 0 / 0.42);
  }

  .wall { --tw: 16px; }
  .xs { --tw: 26px; }
  .sm { --tw: 34px; }
  .md { --tw: 44px; }
  .lg { --tw: 62px; }

  .tile.xs .badge,
  .tile.wall .badge,
  .tile.pose-wall .badge { display: none; }

  button.tile {
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }
  button.tile:focus-visible {
    outline: 2.5px solid var(--c-mahjong);
    outline-offset: 2px;
  }
  button.tile:active:not(:disabled) {
    transform: translateY(1.5px);
  }
  button.tile.selected:active:not(:disabled) {
    transform: translateY(-6px);
  }
  button.tile:disabled {
    cursor: default;
  }

  /* Subtle jade backing rim visible along the top edge of an upright ivory tile. */
  .jade-rim {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    background: linear-gradient(180deg, var(--tile-back-hi) 0%, var(--tile-back) 24%, var(--tile-edge) 100%);
    pointer-events: none;
  }

  .face {
    position: relative;
    z-index: 1;
    width: 100%;
    height: calc(100% - max(2px, calc(var(--tile-w, var(--tw)) * 0.065)));
    margin-top: max(2px, calc(var(--tile-w, var(--tw)) * 0.065));
    border-radius: calc(var(--r) * 0.88);
    background: linear-gradient(168deg, #fffdf8 0%, var(--tile-face) 58%, #f1e8d6 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.92),
      inset 0 -1px 0 color-mix(in srgb, var(--tile-edge) 80%, #b5a689),
      inset 0 0 0 1px color-mix(in srgb, var(--tile-edge) 72%, transparent);
    overflow: hidden;
    display: block;
  }

  .tile.pose-flat .face {
    height: 100%;
    margin-top: 0;
    border-radius: var(--r);
  }

  .tile.depth-3d .face {
    box-shadow:
      inset 0 1.5px 0 rgb(255 255 255 / 0.98),
      inset 0 -1px 0 color-mix(in srgb, var(--tile-edge) 86%, #a89776),
      inset 0 0 0 1px color-mix(in srgb, var(--tile-edge) 78%, transparent);
  }

  .back-face {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: var(--r);
    background: linear-gradient(158deg, var(--tile-back-hi) 0%, var(--tile-back) 56%, #135a3d 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.34),
      inset 0 -1px 0 rgb(0 0 0 / 0.28),
      inset 0 0 0 1px rgb(255 255 255 / 0.14);
    overflow: hidden;
    display: block;
  }

  .tile.back {
    box-shadow:
      0 var(--depth) 0 #125237,
      0 6px 12px rgb(0 0 0 / 0.3);
  }
  .tile.pose-flat.back {
    box-shadow:
      0 var(--depth) 0 #125237,
      0 3px 6px rgb(0 0 0 / 0.26);
  }
  .tile.depth-3d.back {
    box-shadow:
      0 var(--depth) 0 #0e442d,
      0 calc(var(--depth) + 3px) 8px rgb(0 0 0 / 0.42);
  }
  .tile.pose-wall.back {
    box-shadow:
      inset 0 2px 0 rgb(255 250 238 / 0.35),
      inset 0 -1px 0 rgb(0 0 0 / 0.32),
      0 var(--depth) 0 #0e452e,
      0 5px 8px rgb(0 0 0 / 0.38);
  }
  .tile.pose-wall.back .back-face {
    background: linear-gradient(172deg, color-mix(in srgb, var(--tile-back-hi) 92%, #fff8eb) 0%, var(--tile-back) 48%, #104e34 100%);
    box-shadow:
      inset 0 2px 0 rgb(255 250 238 / 0.35),
      inset 0 -1px 0 rgb(0 0 0 / 0.32),
      inset 0 0 0 1px rgb(255 255 255 / 0.16);
  }

  .art {
    width: 100%;
    height: 100%;
    display: block;
  }

  .badge {
    position: absolute;
    top: 3%;
    left: 6%;
    z-index: 2;
    font-family: var(--font-display);
    font-size: max(8px, calc(var(--tile-w, var(--tw)) * 0.23));
    font-weight: 900;
    line-height: 1;
    letter-spacing: -0.03em;
    pointer-events: none;
    text-shadow:
      0 0 2px var(--tile-face),
      0 0 3px var(--tile-face);
  }

  .glyph {
    font-family: 'Songti SC', 'Noto Serif TC', 'Noto Serif CJK TC', 'Hiragino Mincho ProN', 'PMingLiU', 'PingFang TC', Georgia, serif;
    font-weight: 900;
  }
  .glyph.num { font-size: 18px; }
  .glyph.wan { font-size: 21.5px; }
  .glyph.honor { font-size: 28px; }

  /* Visual states */
  .tile.highlighted:not(.selected) {
    transform: translateY(-3px);
    box-shadow:
      0 0 0 2px var(--c-gold),
      0 0 12px color-mix(in srgb, var(--c-gold) calc(45% * var(--glow)), transparent),
      0 var(--depth) 0 var(--tile-edge),
      0 6px 12px rgb(0 0 0 / 0.3);
    z-index: 1;
  }

  .tile.selected {
    transform: translateY(-8px);
    box-shadow:
      0 0 0 2.5px var(--c-gold),
      0 var(--depth) 0 var(--tile-edge),
      0 10px 18px rgb(0 0 0 / 0.38);
    z-index: 2;
  }

  .tile.fresh {
    box-shadow:
      0 0 0 2px color-mix(in srgb, var(--c-gold) 88%, transparent),
      0 0 14px color-mix(in srgb, var(--c-gold) calc(52% * var(--glow)), transparent),
      0 var(--depth) 0 var(--tile-edge),
      0 6px 12px rgb(0 0 0 / 0.3);
    animation: tileGlow 2s ease-in-out infinite;
  }

  .tile.pose-flat.fresh {
    box-shadow:
      0 0 0 2px color-mix(in srgb, var(--c-gold) 90%, transparent),
      0 0 12px color-mix(in srgb, var(--c-gold) calc(48% * var(--glow)), transparent),
      0 var(--depth) 0 var(--tile-edge),
      0 3px 6px rgb(0 0 0 / 0.26);
  }

  .tile.fresh.selected {
    box-shadow:
      0 0 0 2.5px var(--c-gold),
      0 0 16px color-mix(in srgb, var(--c-gold) calc(58% * var(--glow)), transparent),
      0 var(--depth) 0 var(--tile-edge),
      0 10px 18px rgb(0 0 0 / 0.38);
  }

  .tile.matched:not(.selected):not(.back) {
    transform: translateY(-2px);
    filter: brightness(1.08);
    box-shadow:
      0 0 0 2px #38bdf8,
      0 0 12px rgb(56 189 248 / 0.7),
      0 var(--depth) 0 var(--tile-edge),
      0 6px 12px rgb(0 0 0 / 0.3);
    z-index: 2;
  }

  .tile.pose-flat.matched:not(.selected):not(.back) {
    transform: none;
    box-shadow:
      0 0 0 2px #38bdf8,
      0 0 12px rgb(56 189 248 / 0.7),
      0 var(--depth) 0 var(--tile-edge),
      0 3px 6px rgb(0 0 0 / 0.26);
  }

  .tile.depth-3d.matched:not(.selected):not(.back) {
    box-shadow:
      0 0 0 2px #38bdf8,
      0 0 12px rgb(56 189 248 / 0.7),
      0 1px 0 #e6dcc7,
      0 var(--depth) 0 var(--tile-edge),
      0 calc(var(--depth) + 1.5px) 0 #155c3f,
      0 calc(var(--depth) + 5px) 10px rgb(0 0 0 / 0.42);
  }

  .tile.dim {
    opacity: 0.52;
    filter: saturate(0.72);
  }

  @keyframes tileGlow {
    0%, 100% { filter: brightness(1); }
    50% { filter: brightness(1.06); }
  }

  @media (prefers-reduced-motion: reduce) {
    .tile.fresh { animation: none; }
    .tile.highlighted:not(.selected),
    .tile.matched:not(.selected):not(.back) { transition: none; }
  }
</style>
