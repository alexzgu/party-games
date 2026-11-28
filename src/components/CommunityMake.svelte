<script lang="ts">
  // The round "+" at the bottom right of the Community list: makes a pack for the game shown. It
  // sticks to the bottom of the list's scroller (so it sits above any bar pinned under it and
  // clear of the home bar) and the list ends with room under its last row for it.
  let { onmake }: { onmake: () => void } = $props();
</script>

<div class="dock">
  <button type="button" class="plus" aria-label="Make a pack" data-tip="Make a pack" onclick={onmake}>
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>
  </button>
</div>

<style>
  /* Takes no room of its own: it sticks where the scroller ends, the button rising from there. */
  .dock { position: sticky; bottom: var(--s-3); height: 0; align-self: flex-end; z-index: 1; }
  .plus {
    position: absolute; right: 0; bottom: 0; width: 54px; height: 54px; display: grid; place-items: center;
    border: 0; border-radius: var(--r-pill); background: var(--accent); color: var(--on-accent); box-shadow: var(--shadow);
  }
  .plus:active { filter: brightness(0.92); }
</style>
