<script lang="ts">
  // A compact "Import file / text" button for any game's packs. The import sheet (PackImportModal)
  // loads on the first tap, so none of it is fetched until then.
  import Button from './Button.svelte';
  import type { PackTransferGameId } from '../lib/packTypes';

  let { game, onimported, label = '📂 Import file / text' }: { game: PackTransferGameId; onimported?: (ids: string[]) => void; label?: string } = $props();
  let Modal: typeof import('./PackImportModal.svelte').default | null = $state(null);
  let open = $state(false);
  let failed = $state('');

  async function show() {
    failed = '';
    try { Modal ??= (await import('./PackImportModal.svelte')).default; open = true; }
    catch { failed = 'Import could not open. Check your connection and try again.'; }
  }
</script>

<Button variant="secondary" size="sm" onclick={show} tip="Adds packs from a file, a spreadsheet or pasted text">{label}</Button>
{#if failed}<p class="failed" role="status">{failed}</p>{/if}
{#if open && Modal}<Modal {game} onclose={() => (open = false)} onimported={(ids: string[]) => onimported?.(ids)} />{/if}

<style>
  .failed { margin: var(--s-1) 0 0; color: var(--bad-ink); font-size: 0.9rem; font-weight: 600; }
</style>
