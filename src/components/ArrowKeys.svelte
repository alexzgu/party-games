<script lang="ts">
  import { arrows } from '../lib/arrowPads.svelte';

  // Under an arcade board on a computer: which keys steer, and the switch for the arrow buttons.
  // The switch leaves while a game runs, so it is never hit by mistake.
  let { keys, playing }: { keys: string; playing: boolean } = $props();
</script>

<div class="keys">
  <span>{keys}</span>
  {#if !playing}<button type="button" onclick={() => (arrows.shown = !arrows.shown)}>{arrows.shown ? 'Hide' : 'Show'} arrow buttons</button>{/if}
</div>

<style>
  .keys { min-height: var(--tap-min); display: flex; flex-wrap: wrap; align-items: center; justify-content: center; column-gap: 12px; font-size: 0.9rem; font-weight: 600; color: var(--text-dim); }
  button { min-height: var(--tap-min); padding: 0 8px; background: none; color: var(--accent); font: inherit; text-decoration: underline; text-underline-offset: 3px; }
</style>
