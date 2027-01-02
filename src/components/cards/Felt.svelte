<script lang="ts">
  import type { Snippet } from 'svelte';

  // A card table's cloth, in the game's own colour, with a wooden rim. `glow`: it is this player's
  // turn. `oval`: the big screen's table, for seats around it.
  let { game, glow = false, oval = false, label = 'The table', children }: { game: 'big2' | 'fish' | 'holdem' | 'spoons' | 'eights' | 'mahjong'; glow?: boolean; oval?: boolean; label?: string; children?: Snippet } = $props();
</script>

<section class="felt" class:glow class:oval style:--cloth="var(--felt-{game})" aria-label={label}>{@render children?.()}</section>

<style>
  .felt {
    position: relative; min-width: 0; display: grid; align-content: space-between; gap: var(--s-2); padding: var(--s-3);
    border-radius: 28px; border: 5px solid var(--felt-rim); color: var(--felt-text);
    background:
      repeating-linear-gradient(45deg, rgb(255 255 255 / 0.018) 0 2px, transparent 2px 4px),
      radial-gradient(ellipse at 50% 42%, color-mix(in srgb, var(--cloth) 86%, white), var(--cloth) 45%, color-mix(in srgb, var(--cloth) 62%, black));
    box-shadow: 0 0 0 1.5px var(--felt-rim-2), inset 0 0 0 1.5px var(--felt-rim-2), inset 0 10px 34px rgb(0 0 0 / 0.45), var(--shadow);
    transition: box-shadow var(--dur-slow) var(--ease-out);
  }
  @media (max-height: 640px) { .felt:not(.oval) { padding: var(--s-2); gap: 4px; border-radius: 22px; border-width: 4px; } }
  .oval { border-radius: 999px; border-width: 12px; padding: 0; }
  .glow { box-shadow: 0 0 0 2.5px var(--felt-turn), 0 0 26px color-mix(in srgb, var(--felt-turn) 45%, transparent), inset 0 0 0 1.5px var(--felt-rim-2), inset 0 10px 34px rgb(0 0 0 / 0.35); }
</style>
