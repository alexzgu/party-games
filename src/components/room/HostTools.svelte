<script lang="ts" module>
  import { load, save } from '../../lib/storage';
  const KEY = 'host:tools';
  /** Open or folded away, on every game's screen alike and remembered on this device; null until the host first chooses. */
  const saved = load<string>(KEY, '');
  const tools = $state<{ open: boolean | null }>({ open: saved ? saved !== 'folded' : null });
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';

  // The host's buttons (pause, move on, players, close), kept apart from the game in a marked strip
  // that folds away, for a host who is playing too. It lays out as two items of the row it is in:
  // the "Host" tab, and the strip on a line of its own below (the row has to wrap).
  let { children, folds = false, onresume }: {
    children: Snippet;
    /** Until the host chooses: folded on a phone, where a hand of cards needs the room. */
    folds?: boolean;
    /** Set while the game is paused: folded, the strip still offers to go on. */
    onresume?: () => void;
  } = $props();
  const narrow = typeof matchMedia === 'function' ? new MediaQuery('(max-width: 599px)', false) : { current: false };
  const open = $derived(tools.open ?? !(folds && narrow.current));
  const id = $props.id();
  function toggle() {
    tools.open = !open;
    save(KEY, tools.open ? 'open' : 'folded');
  }
</script>

{#if onresume && !open}<button type="button" class="tab resume" onclick={onresume}>▶ Resume</button>{/if}
<button type="button" class="tab" class:open aria-expanded={open} aria-controls={id} onclick={toggle}
  data-tip={open ? 'Folds the host buttons away' : 'Shows the host buttons'}>👑 Host<span class="arrow" aria-hidden="true">▾</span></button>
<div {id} class="strip" role="group" aria-label="Host controls" hidden={!open}>{@render children()}</div>

<style>
  .tab {
    flex: none; display: inline-flex; align-items: center; gap: 5px; min-height: var(--tap-min); padding: 0 12px; border-radius: var(--r-pill);
    border: 1.5px dashed var(--c-gold); background: color-mix(in srgb, var(--c-gold) 10%, var(--surface)); color: var(--text); font-weight: 700; font-size: 0.85rem; cursor: pointer;
  }
  .resume { border-style: solid; background: var(--c-gold); color: var(--card-black); }
  .arrow { transition: transform var(--dur) var(--ease-out); transform: rotate(-90deg); }
  .open .arrow { transform: none; }
  .strip {
    order: 9; flex: 1 0 100%; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); padding: 6px 8px;
    border: 1.5px dashed color-mix(in srgb, var(--c-gold) 70%, transparent); border-radius: var(--r-md); background: color-mix(in srgb, var(--c-gold) 7%, transparent);
  }
  .strip[hidden] { display: none; }
</style>
