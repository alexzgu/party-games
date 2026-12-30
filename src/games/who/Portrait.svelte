<script lang="ts">
  // Expressive, high-contrast SVG character portrait for "Who's That?".
  // Every askable trait (glasses, hat, earrings, hair color/style, beard/mustache,
  // freckles, smile, shirt color) is bold and unmistakable at phone-grid thumbnail size.
  import type { Character, HairColor, ShirtColor, SkinTone } from './roster';

  let { char }: { char: Character } = $props();

  const SKIN: Record<SkinTone, { base: string; shade: string; freckle: string }> = {
    1: { base: '#fde2cc', shade: '#e8bfa0', freckle: '#b06338' },
    2: { base: '#f2c6a0', shade: '#d9a47a', freckle: '#9c5229' },
    3: { base: '#d99e70', shade: '#bd8052', freckle: '#783a19' },
    4: { base: '#b8784a', shade: '#995c32', freckle: '#5c290f' },
    5: { base: '#8e552e', shade: '#703f1d', freckle: '#3f1c08' },
    6: { base: '#62391f', shade: '#492712', freckle: '#2b1205' },
  };

  const HAIR: Record<HairColor, { fill: string; dark: string; stroke: string }> = {
    black: { fill: '#221d30', dark: '#130f1c', stroke: '#0d0a14' },
    brown: { fill: '#6f3f24', dark: '#4f2a15', stroke: '#3a1d0d' },
    blonde: { fill: '#ecc358', dark: '#c99b31', stroke: '#9c7319' },
    red: { fill: '#cc4a26', dark: '#9e3214', stroke: '#78220b' },
    silver: { fill: '#d2dae6', dark: '#9ca8ba', stroke: '#6c778a' },
    bald: { fill: '#352b29', dark: '#241c1a', stroke: '#181210' },
  };

  const SHIRT: Record<ShirtColor, { fill: string; shade: string; bg: string }> = {
    red: { fill: '#e0424f', shade: '#b52834', bg: '#f8e6e8' },
    blue: { fill: '#2f7be6', shade: '#1f5bb5', bg: '#e4effc' },
    green: { fill: '#299e5b', shade: '#1b7843', bg: '#e2f5ea' },
    gold: { fill: '#e8a81c', shade: '#bd8209', bg: '#faf1dc' },
    purple: { fill: '#884ce0', shade: '#6330b5', bg: '#efe8fb' },
  };

  const skin = $derived(SKIN[char.skin]);
  const hair = $derived(HAIR[char.hairColor]);
  const shirt = $derived(SHIRT[char.shirt]);
  const browColor = $derived(char.hairColor === 'blonde' || char.hairColor === 'silver' ? hair.stroke : hair.fill);
  const facialFill = $derived(char.hairColor === 'bald' ? '#362a26' : hair.fill);
  const facialStroke = $derived(char.hairColor === 'bald' ? '#1c1513' : hair.stroke);
</script>

<svg class="portrait" viewBox="0 0 100 100" aria-hidden="true">
  <!-- Clean light studio backdrop so every trait pops in both dark & light themes -->
  <rect width="100" height="100" rx="12" fill={shirt.bg} />
  <circle cx="50" cy="54" r="42" fill="#ffffff" opacity="0.55" />

  <!-- Back hair layer (behind head & shoulders) -->
  {#if char.hairStyle === 'long'}
    <path
      d="M23 44 C22 25, 34 19, 50 19 C66 19, 78 25, 77 44 L80 86 C70 90, 62 88, 60 80 L40 80 C38 88, 30 90, 20 86 Z"
      fill={hair.fill}
      stroke={hair.stroke}
      stroke-width="1.6"
    />
  {:else if char.hairStyle === 'curly'}
    <g fill={hair.fill} stroke={hair.stroke} stroke-width="1.4">
      <circle cx="24" cy="48" r="10" />
      <circle cx="76" cy="48" r="10" />
      <circle cx="25" cy="36" r="10.5" />
      <circle cx="75" cy="36" r="10.5" />
      <circle cx="33" cy="25" r="11" />
      <circle cx="67" cy="25" r="11" />
      <circle cx="50" cy="22" r="12" />
      <circle cx="27" cy="58" r="8" />
      <circle cx="73" cy="58" r="8" />
    </g>
  {:else if char.hairStyle === 'bun'}
    <circle cx="50" cy="14" r="12.5" fill={hair.fill} stroke={hair.stroke} stroke-width="1.6" />
    <rect x="41" y="21" width="18" height="4.5" rx="2.2" fill={shirt.fill} />
  {/if}

  <!-- Shirt & shoulders -->
  <path
    d="M11 100 C12 79, 28 73, 50 73 C72 73, 88 79, 89 100 Z"
    fill={shirt.fill}
    stroke={shirt.shade}
    stroke-width="1.8"
  />
  <path d="M38 74 Q50 84 62 74" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity="0.55" />

  <!-- Neck -->
  <rect x="42.5" y="65" width="15" height="14" rx="5" fill={skin.shade} />

  <!-- Ears -->
  <ellipse cx="26.5" cy="50.5" rx="5.5" ry="7.2" fill={skin.base} stroke={skin.shade} stroke-width="1.4" />
  <ellipse cx="73.5" cy="50.5" rx="5.5" ry="7.2" fill={skin.base} stroke={skin.shade} stroke-width="1.4" />

  <!-- Earrings (bold gold hoops clearly visible below ears) -->
  {#if char.earrings}
    <g fill="none">
      <circle cx="25" cy="59.5" r="4.6" stroke="#7a4c00" stroke-width="4.2" />
      <circle cx="25" cy="59.5" r="4.6" stroke="#ffd447" stroke-width="2.4" />
      <circle cx="75" cy="59.5" r="4.6" stroke="#7a4c00" stroke-width="4.2" />
      <circle cx="75" cy="59.5" r="4.6" stroke="#ffd447" stroke-width="2.4" />
    </g>
  {/if}

  <!-- Head -->
  <rect x="28" y="25" width="44" height="47" rx="22" fill={skin.base} stroke={skin.shade} stroke-width="1.4" />

  <!-- Bald head shine -->
  {#if char.hairStyle === 'bald'}
    <path d="M36 33 Q41 28 48 29" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" opacity="0.7" />
  {/if}

  <!-- Front hair -->
  {#if char.hairStyle === 'short'}
    <path
      d="M27 44 C26 27, 36 21, 50 21 C64 21, 74 27, 73 44 C71 36, 65 32, 56 32 C46 32, 37 35, 31 38 C29 39, 28 41, 27 44 Z"
      fill={hair.fill}
      stroke={hair.stroke}
      stroke-width="1.4"
    />
  {:else if char.hairStyle === 'long'}
    <path
      d="M27 45 C26 27, 36 21, 50 21 C64 21, 74 27, 73 45 C69 35, 62 32, 55 31 C50 36, 38 35, 31 39 Z"
      fill={hair.fill}
      stroke={hair.stroke}
      stroke-width="1.4"
    />
  {:else if char.hairStyle === 'curly'}
    <g fill={hair.fill} stroke={hair.stroke} stroke-width="1.2">
      <circle cx="33" cy="31" r="7.5" />
      <circle cx="43" cy="27.5" r="8" />
      <circle cx="55" cy="27.5" r="8" />
      <circle cx="66" cy="31" r="7.5" />
    </g>
  {:else if char.hairStyle === 'bun'}
    <path
      d="M28 43 C27 28, 37 22, 50 22 C63 22, 73 28, 72 43 C68 34, 60 31, 50 31 C40 31, 32 34, 28 43 Z"
      fill={hair.fill}
      stroke={hair.stroke}
      stroke-width="1.4"
    />
  {/if}

  <!-- Eyebrows -->
  <path d="M34 42 Q40 39 45 41.5" fill="none" stroke={browColor} stroke-width="2.4" stroke-linecap="round" />
  <path d="M55 41.5 Q60 39 66 42" fill="none" stroke={browColor} stroke-width="2.4" stroke-linecap="round" />

  <!-- Eyes -->
  <circle cx="40" cy="48" r="3.2" fill="#181326" />
  <circle cx="60" cy="48" r="3.2" fill="#181326" />
  <circle cx="41.1" cy="46.9" r="1.15" fill="#ffffff" />
  <circle cx="61.1" cy="46.9" r="1.15" fill="#ffffff" />

  <!-- Nose -->
  <path d="M48.5 53.5 Q50 55.5 51.5 53.5" fill="none" stroke={skin.shade} stroke-width="2" stroke-linecap="round" />

  <!-- Freckles -->
  {#if char.freckles}
    <g fill={skin.freckle}>
      <circle cx="33.5" cy="54.5" r="1.45" />
      <circle cx="37.5" cy="55.8" r="1.45" />
      <circle cx="35" cy="58" r="1.35" />
      <circle cx="66.5" cy="54.5" r="1.45" />
      <circle cx="62.5" cy="55.8" r="1.45" />
      <circle cx="65" cy="58" r="1.35" />
    </g>
  {/if}

  <!-- Full beard (under mouth so smile stays readable) -->
  {#if char.facialHair === 'beard'}
    <path
      d="M28 53 C28 66, 36 75, 50 75 C64 75, 72 66, 72 53 C70 57, 65 59, 60 58 C56 56, 44 56, 40 58 C35 59, 30 57, 28 53 Z"
      fill={facialFill}
      stroke={facialStroke}
      stroke-width="1.4"
    />
  {/if}

  <!-- Smile -->
  {#if char.smile === 'open'}
    <path d="M40.5 59.5 Q50 61.5 59.5 59.5 Q59.5 68.5 50 68.5 Q40.5 68.5 40.5 59.5 Z" fill="#8f1d2c" stroke="#471019" stroke-width="1.3" />
    <path d="M42.5 60.2 Q50 61.7 57.5 60.2 L56.8 63 Q50 63.8 43.2 63 Z" fill="#ffffff" />
    <ellipse cx="50" cy="66.4" rx="4.2" ry="1.8" fill="#f06779" />
  {:else if char.smile === 'grin'}
    <path
      d="M41.5 60.5 Q50 67 58.5 60.5"
      fill="none"
      stroke={char.facialHair === 'beard' ? '#ffffff' : '#4a1d1f'}
      stroke-width="2.5"
      stroke-linecap="round"
    />
  {:else}
    <path
      d="M44 62.5 Q52 63.5 58.5 59"
      fill="none"
      stroke={char.facialHair === 'beard' ? '#ffffff' : '#4a1d1f'}
      stroke-width="2.5"
      stroke-linecap="round"
    />
  {/if}

  <!-- Mustache (only when mustache-only; full beard already frames lip) -->
  {#if char.facialHair === 'mustache'}
    <path
      d="M39 59.5 C41 55.5, 47 55.5, 50 58 C53 55.5, 59 55.5, 61 59.5 C57 60.5, 53 60, 50 59 C47 60, 43 60.5, 39 59.5 Z"
      fill={facialFill}
      stroke={facialStroke}
      stroke-width="1.3"
    />
  {/if}

  <!-- Glasses (bold chunky dark frames + lens glint) -->
  {#if char.glasses}
    <g>
      <rect x="31" y="42.5" width="16.5" height="11.5" rx="4" fill="#ffffff" fill-opacity="0.34" stroke="#181326" stroke-width="2.8" />
      <rect x="52.5" y="42.5" width="16.5" height="11.5" rx="4" fill="#ffffff" fill-opacity="0.34" stroke="#181326" stroke-width="2.8" />
      <line x1="47.5" y1="47.5" x2="52.5" y2="47.5" stroke="#181326" stroke-width="2.8" />
      <line x1="27.5" y1="46.5" x2="31" y2="47" stroke="#181326" stroke-width="2.4" />
      <line x1="69" y1="47" x2="72.5" y2="46.5" stroke="#181326" stroke-width="2.4" />
      <line x1="34" y1="45" x2="37.5" y2="48.5" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" opacity="0.85" />
      <line x1="55.5" y1="45" x2="59" y2="48.5" stroke="#ffffff" stroke-width="1.5" stroke-linecap="round" opacity="0.85" />
    </g>
  {/if}

  <!-- Hats -->
  {#if char.hat === 'beanie'}
    <g>
      <circle cx="50" cy="9.5" r="5.5" fill="#f59e0b" stroke="#925800" stroke-width="1.5" />
      <path d="M26 30 C26 14, 37 11, 50 11 C63 11, 74 14, 74 30 Z" fill="#1e6f78" stroke="#10444a" stroke-width="1.6" />
      <path d="M28 24 H72" stroke="#f59e0b" stroke-width="3.2" />
      <rect x="24" y="26" width="52" height="8" rx="4" fill="#15545c" stroke="#0d383d" stroke-width="1.6" />
      <line x1="34" y1="26.5" x2="34" y2="33.5" stroke="#2a8c96" stroke-width="1.6" />
      <line x1="44" y1="26.5" x2="44" y2="33.5" stroke="#2a8c96" stroke-width="1.6" />
      <line x1="56" y1="26.5" x2="56" y2="33.5" stroke="#2a8c96" stroke-width="1.6" />
      <line x1="66" y1="26.5" x2="66" y2="33.5" stroke="#2a8c96" stroke-width="1.6" />
    </g>
  {:else if char.hat === 'cap'}
    <g>
      <circle cx="50" cy="13" r="2.6" fill="#1f3b70" />
      <path d="M26 30 C27 16, 37 13, 50 13 C63 13, 73 16, 74 30 Z" fill="#2c5cc5" stroke="#19367a" stroke-width="1.6" />
      <path d="M25 29 Q52 24 83 31 Q74 35 25 32 Z" fill="#19367a" stroke="#0f2352" stroke-width="1.4" />
      <circle cx="50" cy="22" r="3.4" fill="#ffd166" />
    </g>
  {:else if char.hat === 'beret'}
    <g>
      <path d="M47 13 Q49 8 53 10" fill="none" stroke="#6b1839" stroke-width="2.6" stroke-linecap="round" />
      <ellipse cx="47" cy="22" rx="25" ry="10.5" transform="rotate(-9 47 22)" fill="#b8295e" stroke="#6b1839" stroke-width="1.6" />
      <path d="M26 29 Q48 24 72 28" fill="none" stroke="#6b1839" stroke-width="2.6" stroke-linecap="round" />
    </g>
  {/if}
</svg>

<style>
  .portrait {
    width: 100%;
    height: 100%;
    display: block;
  }
</style>
