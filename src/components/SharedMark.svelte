<script lang="ts">
  // In a pack editor's header, at the end of its title line: this pack is in the Community library.
  // Tapping or holding it says so (components/Tooltip.svelte).
</script>

<button type="button" aria-label="Shared in Community" data-tip-tap
  data-tip="Shared in the Community library. Edits, Fizzwick's included, go out when you tap Share changes.">🌍</button>

<style>
  button {
    width: 44px; height: 44px; padding: 0; display: grid; place-items: center; border-radius: 50%; font-size: 1.15rem; line-height: 1;
    border: 1.5px solid var(--c-good); background: color-mix(in srgb, var(--c-good) 13%, var(--surface));
  }
</style>
