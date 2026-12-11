<script lang="ts">
  import ListTools from './ListTools.svelte';
  import type { SortKey } from '../lib/listing';
  import { NEW_PACK, packRows, saveLabel, type SavePack } from '../lib/saveTo';
  import { sfx } from '../lib/sound';

  // "Save to" in the pack makers: a compact box showing the choice; open, a panel under it with
  // "A new pack" pinned on top and the player's own packs below it, searchable and sortable.
  let {
    value = $bindable(NEW_PACK),
    packs,
    key,
  }: {
    /** 'new' or a pack's id. */
    value?: string;
    packs: readonly SavePack[];
    /** Remembers the list's search and sort, e.g. 'forehead:saveto'. */
    key: string;
  } = $props();

  let open = $state(false);
  let panel = $state<HTMLDivElement>();
  let query = $state('');
  let sort = $state<SortKey>('suggested');
  const rows = $derived(packRows(packs, query, sort));

  function pick(id: string) {
    sfx.tap();
    value = id;
    open = false;
    query = '';
  }
  /** Opening brings the whole panel into view: the box often sits low on a phone's screen. */
  function toggle() {
    open = !open;
    if (open) requestAnimationFrame(() => panel?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  const keys = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { e.stopPropagation(); open = false; } };
</script>

<svelte:window onkeydown={keys} />

<div class="saveto" class:open>
  <span class="lbl" id="{key}-lbl">Save to</span>
  <button type="button" class="box" aria-haspopup="listbox" aria-expanded={open} aria-labelledby="{key}-lbl {key}-val" onclick={toggle}>
    <span class="val" id="{key}-val">{saveLabel(packs, value)}</span>
    <svg class="arrow" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
  {#if open}
    <div class="outside" role="presentation" onclick={() => (open = false)}></div>
    <div class="panel" bind:this={panel}>
      <ListTools {key} bind:query bind:sort placeholder="Search your packs" shown={rows.length} total={packs.length} />
      <!-- One list of choices: "A new pack" pinned on top, then the player's packs, which scroll. -->
      <div class="opts" role="listbox" aria-label="Save to">
        <button type="button" class="row pinned" role="option" aria-selected={value === NEW_PACK} onclick={() => pick(NEW_PACK)}>
          <span class="name">A new pack</span>{#if value === NEW_PACK}<span aria-hidden="true">✓</span>{/if}
        </button>
        <div class="list" role="group" aria-label="Your packs">
          {#each rows as p (p.id)}
            <button type="button" class="row" role="option" aria-selected={value === p.id} onclick={() => pick(p.id)}>
              {#if p.emoji}<span class="emoji" aria-hidden="true">{p.emoji}</span>{/if}
              <span class="name">{p.name}</span>{#if value === p.id}<span aria-hidden="true">✓</span>{/if}
            </button>
          {:else}
            <p class="none">No packs match.</p>
          {/each}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .saveto { position: relative; display: flex; flex-direction: column; gap: var(--s-1); }
  .saveto.open { z-index: var(--z-raised); }
  .lbl { font-weight: 600; color: var(--text-dim); font-size: 0.92rem; }
  .box {
    width: 100%; min-height: var(--tap); display: flex; align-items: center; gap: var(--s-3); padding: var(--s-3) var(--s-3) var(--s-3) var(--s-4);
    background: var(--bg-sunk); border: 1.5px solid var(--line-strong); border-radius: var(--r-md); color: var(--text); text-align: left; font-size: max(16px, 1rem);
  }
  .open .box { border-color: var(--accent); }
  .val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .arrow { flex: none; color: var(--text-dim); transition: transform var(--dur) var(--ease-out); }
  .open .arrow { transform: rotate(180deg); }
  .outside { position: fixed; inset: 0; touch-action: none; }
  .panel {
    position: absolute; top: 100%; left: 0; right: 0; margin-top: 4px; display: flex; flex-direction: column; gap: var(--s-1);
    padding: var(--s-2); background: var(--bg-raised); border: 1.5px solid var(--line-strong); border-radius: var(--r-md); box-shadow: var(--shadow);
  }
  /* The header's own bottom margin is the gap to the rows. */
  .panel :global(.tools) { margin-bottom: 0; }
  .opts { display: flex; flex-direction: column; gap: var(--s-1); }
  .list { max-height: min(40dvh, 280px); overflow-y: auto; overscroll-behavior: contain; display: flex; flex-direction: column; gap: 2px; }
  .row {
    width: 100%; min-height: var(--tap-sm); display: flex; align-items: center; gap: var(--s-3); padding: 0 var(--s-3);
    border-radius: var(--r-sm); background: transparent; color: var(--text); font-weight: 700; text-align: left;
  }
  .row:hover, .row[aria-selected='true'] { background: var(--overlay-strong); }
  .pinned { border-bottom: 1px solid var(--line); border-radius: var(--r-sm) var(--r-sm) 0 0; flex: none; }
  .emoji { flex: none; width: 1.6rem; text-align: center; font-size: 1.3rem; }
  .name { flex: 1; min-width: 0; overflow-wrap: anywhere; padding-block: var(--s-1); }
  .none { padding: var(--s-3); color: var(--text-dim); font-weight: 600; margin: 0; }
  @media (prefers-reduced-motion: reduce) { .arrow { transition: none; } }
</style>
