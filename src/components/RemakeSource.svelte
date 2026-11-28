<script lang="ts">
  // The pack a maker remakes, as one short line above the request box: "From Heads Down. ·
  // 2000s Cartoons"; ✕ detaches it and the maker works as usual (lib/remake.ts).
  import { gameName } from '../app.config';
  import type { RemakeSource } from '../lib/remake';

  let { source, ondetach }: { source: RemakeSource; ondetach: () => void } = $props();
</script>

<p class="from">
  <span class="text">From {gameName(source.game)} · <b>{source.pack.name}</b></span>
  <button type="button" class="x" aria-label="Detach {source.pack.name}" title="Make it without this pack" onclick={ondetach}>✕</button>
</p>

<style>
  .from {
    margin: 0; display: flex; align-items: center; gap: var(--s-2); padding: 0 0 0 var(--s-3); min-height: 32px;
    border-radius: var(--r-pill); background: var(--surface-hi); color: var(--text-dim); font-size: 0.9rem;
  }
  .text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .text b { color: var(--text); }
  /* A small mark with a full-size tap area that takes no room. */
  .x { position: relative; flex: none; width: 32px; height: 32px; border: 0; border-radius: 50%; background: transparent; color: var(--text-dim); font-size: 0.95rem; }
  .x::after { content: ''; position: absolute; inset: -6px; }
</style>
