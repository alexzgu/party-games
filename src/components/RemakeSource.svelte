<script lang="ts">
  // The pack a maker remakes, as one short line at the top of the maker, whatever the wizard's
  // state: "From Heads Down. · 2000s Cartoons"; ✕ detaches it and the maker works as usual
  // (lib/remake.ts). `gone`: the address named a pack that cannot be found, so one quiet line says
  // so instead, until ✕ or the next thing typed (which clear the maker's `gone`).
  import { gameName } from '../app.config';
  import type { RemakeSource } from '../lib/remake';

  let { source, gone = $bindable(false), ondetach }: { source: RemakeSource | null; gone?: boolean; ondetach: () => void } = $props();
</script>

<svelte:window oninput={() => { if (gone) gone = false; }} />

{#if source}
  <p class="from">
    <span class="text">From {gameName(source.game)} · <b>{source.pack.name}</b></span>
    <button type="button" class="x" aria-label="Detach {source.pack.name}" title="Make it without this pack" onclick={ondetach}>✕</button>
  </p>
{:else if gone}
  <p class="gone faint" role="status">
    <span class="text">That pack is gone, so this is an ordinary new pack.</span>
    <button type="button" class="x" aria-label="Dismiss" title="Dismiss" onclick={() => (gone = false)}>✕</button>
  </p>
{/if}

<style>
  .from, .gone { margin: 0; display: flex; align-items: center; gap: var(--s-2); min-height: 32px; font-size: 0.9rem; }
  .from { padding: 0 0 0 var(--s-3); border-radius: var(--r-pill); background: var(--surface-hi); color: var(--text-dim); }
  .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gone .text { white-space: normal; }
  .text b { color: var(--text); }
  /* A small mark with a full-size tap area that takes no room. */
  .x { position: relative; flex: none; width: 32px; height: 32px; border: 0; border-radius: 50%; background: transparent; color: var(--text-dim); font-size: 0.95rem; }
  .x::after { content: ''; position: absolute; inset: -6px; }
</style>
