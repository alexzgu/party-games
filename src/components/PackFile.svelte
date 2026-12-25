<script lang="ts" module>
  import { forgetListings } from '../lib/communityCache';
  import { back, go, route } from '../lib/router.svelte';

  /** Opens Community over the current page (`?community=1`), so Back and imports stay here; `q` starts a search there. */
  export function openCommunityOverlay(q = '') {
    const params = new URLSearchParams(route.params);
    params.set('community', '1');
    if (q.trim()) params.set('cq', q.trim().slice(0, 100));
    forgetListings(); // opened anew: fresh lists
    go(`${route.path}?${params}`);
  }
</script>

<script lang="ts">
  // The row at the end of a game's pack list: one tap each to ✨ Make (the game's make page) and
  // 🌍 Community, then a compact "⋯" menu holding Import file / text and Export my packs. It sits under
  // the pack list, which scrolls above it, just over the start bar (components/PackList.svelte).
  // Import (PackImportModal, loaded on tap) reads a file or pasted text and saves the checked packs as the
  // player's own (never over a pack here); export (PackExportMenu) offers every saved pack. Text from a
  // file is only ever shown as text. For a game in the Community library (library.ts) Community
  // opens the Community packs over the page, at the same address plus `?community=1`, so Back
  // closes them (a preview there is a step of its own, so Back from it returns to the list,
  // scrolled as it was); a pack imported there goes through `onimported` like one from a file,
  // and Community closes whole. PackList opens the same overlay with `openCommunityOverlay`.
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import Community from './Community.svelte';
  import MenuButton, { type MenuItem } from './MenuButton.svelte';
  import { importMessage, savedPacks, savedTransferPacks, type ImportResult, type TransferPack } from '../lib/packfile';
  import { libraryOn } from '../lib/library';
  import { readView, withoutCommunity } from '../lib/communityView';

  let { game, onmake, makeHint = '', onimported }: { game: PackGameId; /** ✨ Make; left out when the page makes no packs. */ onmake?: () => void; /** The ways to make one there. */ makeHint?: string; onimported?: (ids: string[]) => void } = $props();

  // svelte-ignore state_referenced_locally
  let mine = $state(savedPacks(game).length);
  let status = $state('');
  let failed = $state(false);
  let menuOpen = $state(false);
  let ImportModal: typeof import('./PackImportModal.svelte').default | null = $state(null);
  let ExportMenu: typeof import('./PackExportMenu.svelte').default | null = $state(null);
  let importing = $state(false);
  let exporting = $state.raw<TransferPack[] | null>(null);

  const say = (msg: string, bad = false) => { status = msg; failed = bad; };

  async function openImport() {
    try { ImportModal ??= (await import('./PackImportModal.svelte')).default; importing = true; }
    catch { say('Import could not open. Check your connection and try again.', true); }
  }
  function imported(ids: string[]) {
    say(`Imported ${ids.length} ${ids.length === 1 ? 'pack' : 'packs'}.`);
    mine = savedPacks(game).length;
    onimported?.(ids);
  }

  const community = $derived(libraryOn(game));
  const browsing = $derived(community && route.params.get('community') === '1');
  const openCommunity = () => openCommunityOverlay();

  /** Back to the pack list; from a preview, past the Community list too. */
  const closeCommunity = () => back(withoutCommunity(route.path, route.params), readView(route.params).pack ? 2 : 1);

  function showCommunity(dialog: HTMLDialogElement) {
    const opener = document.activeElement;
    dialog.showModal();
    return {
      destroy() {
        dialog.close();
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      },
    };
  }

  function fromCommunity(r: Exclude<ImportResult, { error: string }>) {
    say(importMessage(game, r));
    mine = savedPacks(game).length;
    onimported?.(r.saved.map((p) => p.id));
    closeCommunity();
  }

  async function exportMine() {
    const packs = savedTransferPacks(game);
    if (!packs.length) return;
    try { ExportMenu ??= (await import('./PackExportMenu.svelte')).default; exporting = packs; }
    catch { say('Export could not open. Check your connection and try again.', true); }
  }

  const more: MenuItem[] = $derived([
    { icon: '📂', label: 'Import file / text', name: 'Import packs from a file or pasted text', tip: 'Adds packs from a file, spreadsheet or pasted text; you check them before saving', onselect: () => void openImport() },
    ...(mine > 0 ? [{ icon: '📤', label: 'Export my packs', name: 'Export my packs to a file', tip: 'Saves or sends all packs you made or edited, in one file', onselect: () => void exportMine() }] : []),
  ]);
</script>

<div class="packfile" class:open={menuOpen}>
  <div class="row">
    {#if onmake}<Button variant="secondary" size="sm" onclick={onmake} tip={makeHint || 'Make a pack yourself or with Fizzwick'}>✨ Make</Button>{/if}
    {#if community}<Button variant="secondary" size="sm" label="Community packs" onclick={openCommunity} tip="Browse packs other people shared and add them here">🌍 Community</Button>{/if}
    <span class="more"><MenuButton label="More pack actions" items={more} bind:open={menuOpen} tip={mine > 0 ? 'Import a pack file or export your packs' : 'Import a pack file'}>⋯</MenuButton></span>
  </div>
  <p class="status" class:failed role="status">{status}</p>
</div>
{#if importing && ImportModal}<ImportModal {game} onclose={() => (importing = false)} onimported={imported} />{/if}
{#if exporting && ExportMenu}<ExportMenu {game} packs={exporting} onclose={() => (exporting = null)} />{/if}

{#if browsing}
  <dialog use:showCommunity class="layer" data-keep-scroll="community" aria-label="Community packs"
    oncancel={(event) => { event.preventDefault(); closeCommunity(); }}>
    <Community {game} onclose={closeCommunity} onimport={fromCommunity} {onmake} />
  </dialog>
{/if}

<style>
  /* Relative so its open menu can rise over the page's pinned bars. */
  .packfile { position: relative; display: flex; flex-direction: column; gap: var(--s-2); padding: var(--s-2) 0; }
  /* Over the page's pinned bars while its menu is open, so a tap anywhere outside closes it. */
  .packfile.open { z-index: var(--z-raised); }
  .row { display: flex; gap: var(--s-2); }
  .row > :global(*) { flex: 1 1 0; }
  /* The "⋯" menu stays compact beside the two main buttons. */
  .row > .more { flex: none; min-width: var(--tap-min); display: flex; }
  .more > :global(*) { flex: 1; }
  /* At the row's right end, its menu grows leftward so it stays on screen. */
  .more :global(.menu) { left: auto; right: 0; }
  .status { margin: 0; color: var(--text-dim); font-size: 0.9rem; line-height: 1.3; overflow-wrap: anywhere; }
  .status:empty { display: none; }
  .failed { color: var(--bad-ink); font-weight: 600; }
  .layer { position: fixed; inset: 0; margin: 0; padding: 0; border: 0; width: 100%; height: 100dvh; max-width: none; max-height: none; color: inherit; overflow-y: auto; overscroll-behavior: contain; background: var(--bg); }
</style>
