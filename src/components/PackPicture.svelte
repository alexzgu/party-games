<script lang="ts">
  import { coverBackdropCss, coverBackdropSize } from '../lib/coverArt';
  import type { PackThumb } from '../lib/packThumbs.svelte';

  // Use native text for the emoji at every size. Canvas can flatten color glyphs to silhouettes.
  let { picture, tile = false }: { picture: PackThumb; tile?: boolean } = $props();
</script>

{#if typeof picture === 'string'}
  <img src={picture} alt="" />
{:else}
  <span class="art" class:tile aria-hidden="true"
    style:background={coverBackdropCss(picture)} style:background-size={coverBackdropSize(picture.pattern)}>
    <span class="glyphs" class:pair={picture.emojis.length === 2} class:trio={picture.emojis.length === 3}>
      {#each picture.emojis as emoji}<span>{emoji}</span>{/each}
    </span>
  </span>
{/if}

<style>
  img, .art { display: block; width: 100%; height: 100%; object-fit: cover; }
  .art { position: relative; overflow: hidden; user-select: none; }
  .glyphs { position: absolute; inset: 0; container-type: size; }
  /* Leave the bottom of a tile free for the pack name and count. */
  .tile .glyphs { bottom: auto; height: var(--art-height); }
  .glyphs span {
    position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
    font-family: "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif;
    font-variant-emoji: emoji; font-size: 1.5rem; font-size: 48cqmin; line-height: 1; font-weight: normal;
    filter: drop-shadow(0 0.04em 0.06em rgb(0 0 0 / 0.32));
  }
  .glyphs span:first-child { z-index: 1; }
  .pair span:first-child { left: 42%; top: 56%; font-size: 42cqmin; transform: translate(-50%, -50%) rotate(-6deg); }
  .pair span:last-child { left: 68%; top: 36%; font-size: 27cqmin; transform: translate(-50%, -50%) rotate(8deg); }
  .trio span:first-child { top: 53%; font-size: 40cqmin; }
  .trio span:nth-child(2) { left: 25%; top: 30%; font-size: 22cqmin; transform: translate(-50%, -50%) rotate(-9deg); }
  .trio span:last-child { left: 76%; top: 73%; font-size: 22cqmin; transform: translate(-50%, -50%) rotate(9deg); }
  .tile .trio span:nth-child(2) { left: 28%; top: 42%; }
  .tile .trio span:last-child { left: 72%; top: 58%; }
</style>
