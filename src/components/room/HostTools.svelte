<script lang="ts" module>
  import { load, save } from '../../lib/storage';
  const KEY = 'host:tools';
  /** Open or folded away, on every game's screen alike and remembered on this device. Until then: open, but folded on a phone, where the hand needs the room. */
  const tools = $state({ open: load<string>(KEY, innerWidth < 600 ? 'folded' : 'open') !== 'folded' });
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';

  // The host's buttons (pause, move on, players, close), kept apart from the game in a marked strip
  // that folds away, for a host who is playing too. It lays out as two items of the row it is in:
  // the "Host" tab, and the strip on a line of its own below (the row has to wrap).
  let { children }: { children: Snippet } = $props();
  const id = $props.id();
  function toggle() {
    tools.open = !tools.open;
    save(KEY, tools.open ? 'open' : 'folded');
  }
</script>

<button type="button" class="tab" class:open={tools.open} aria-expanded={tools.open} aria-controls={id} onclick={toggle}
  data-tip={tools.open ? 'Folds the host buttons away' : 'Shows the host buttons'}>👑 Host<span class="arrow" aria-hidden="true">▾</span></button>
<div {id} class="strip" role="group" aria-label="Host controls" hidden={!tools.open}>{@render children()}</div>

<style>
  .tab {
    flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: 36px; padding: 0 12px; border-radius: var(--r-pill);
    border: 1.5px dashed var(--c-gold); background: color-mix(in srgb, var(--c-gold) 10%, var(--surface)); color: var(--text); font-weight: 700; font-size: 0.85rem; cursor: pointer;
  }
  .arrow { transition: transform var(--dur) var(--ease-out); transform: rotate(-90deg); }
  .open .arrow { transform: none; }
  .strip {
    order: 9; flex: 1 0 100%; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); padding: 6px 8px;
    border: 1.5px dashed color-mix(in srgb, var(--c-gold) 70%, transparent); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-gold) 7%, transparent);
  }
  .strip[hidden] { display: none; }
</style>
