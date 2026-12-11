<script lang="ts">
  // "Export" in a pack editor: the pack as stored on this phone now (every editor saves each
  // change), in a file to keep or send to friends; never the editor's copy, which may be stale.
  import type { PackTransferGameId } from '../lib/packTypes';
  import Button from './Button.svelte';
  import { currentTransferPack, type TransferPack } from '../lib/packfile';

  let { game, pack, disabled = false }: { game: PackTransferGameId; pack: TransferPack; disabled?: boolean } = $props();
  let note = $state('');
  let ExportMenu: typeof import('./PackExportMenu.svelte').default | null = $state(null);
  let exporting = $state.raw<TransferPack | null>(null);

  async function openExport() {
    note = '';
    try {
      ExportMenu ??= (await import('./PackExportMenu.svelte')).default;
      if (disabled) return;
      exporting = currentTransferPack(game, pack.id);
      if (!exporting) note = 'This pack is no longer on this phone.';
    } catch {
      note = 'Export could not open. Check your connection and try again.';
    }
  }
</script>

<div class="export">
  <Button variant="secondary" size="sm" onclick={openExport} {disabled} tip="Saves or sends this pack as a file">Export</Button>
  <p class="note" role="status">{note}</p>
</div>
{#if exporting && ExportMenu}
  <ExportMenu {game} packs={[exporting]} packId={exporting.id} onclose={() => (exporting = null)} />
{/if}

<style>
  .export { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-1); }
  .note { margin: 0; color: var(--text-dim); font-size: 0.85rem; overflow-wrap: anywhere; }
  .note:empty { display: none; }
</style>
