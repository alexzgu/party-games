<script lang="ts">
  // One game's tile, shared by Home and the Games list: its emoji and name, with how many can play
  // as a sticker on the corner. What the game is waits on its first screen (and in the mouse tip).
  let { emoji, name, players, description, accent, delay = 0, onclick }: {
    emoji: string;
    name: string;
    /** "3–8", "2+" or "1". */
    players: string;
    description: string;
    accent: string;
    /** When its pop-in starts, so a list comes in one tile after another. */
    delay?: number;
    onclick: () => void;
  } = $props();
</script>

<button class="card pop-in" style:--accent={accent} style:animation-delay="{delay}ms" {onclick} data-tip={description}>
  <span class="emoji" aria-hidden="true">{emoji}</span>
  <span class="name">{name}</span>
  <span class="sticker"><span class="sr-only">, players: </span>{players}</span>
</button>

<style>
  .card {
    position: relative; width: 100%; min-height: 108px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--s-1);
    padding: var(--s-3) var(--s-2); text-align: center; border-radius: var(--r-lg); border: 1.5px solid color-mix(in srgb, var(--accent) 40%, transparent);
    background:
      radial-gradient(140% 120% at 0% 0%, color-mix(in srgb, var(--accent) 26%, transparent), transparent 60%),
      var(--bg-raised);
    box-shadow: var(--shadow);
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .card:active { transform: scale(0.97); }
  .emoji { font-size: 2.3rem; line-height: 1.15; filter: drop-shadow(0 4px 10px color-mix(in srgb, var(--shade) 40%, transparent)); }
  .name {
    max-width: 100%; font-family: var(--font-display); font-weight: 800; font-size: 1.15rem; line-height: 1.15; color: var(--accent);
    letter-spacing: -0.01em; overflow-wrap: anywhere; text-wrap: balance;
  }
  /* Stuck on a little crooked, over the tile's edge. */
  .sticker {
    position: absolute; top: -7px; right: -5px; min-width: 2.1rem; padding: 3px var(--s-2); border-radius: var(--r-pill); transform: rotate(7deg);
    background: var(--accent); color: var(--on-accent); border: 2px solid var(--bg); box-shadow: var(--shadow);
    font-family: var(--font-display); font-weight: 800; font-size: 0.9rem; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums;
  }
</style>
