<script lang="ts">
  // Export sheet for one or more packs of any game: a pack file (JSON) to import anywhere, a
  // spreadsheet (CSV) or readable text (Markdown), to download, copy or send. The File is made
  // as the format is picked, before Send is tapped, so the share sheet keeps the tap's activation.
  import Popup from './Popup.svelte';
  import Button from './Button.svelte';
  import type { PackTransferGameId } from '../lib/packTypes';
  import type { TransferPack } from '../lib/packfile';
  import { countTransferItems, exportFileName, formatPackExport, type PackExportFormat } from '../lib/packTransfer';
  import { exportWarning } from '../lib/packExport';
  import { downloadFile } from '../lib/share';

  let { game, packs, packId, onclose }: { game: PackTransferGameId; packs: TransferPack[]; /** Names a one-pack file. */ packId?: string; onclose: () => void } = $props();

  // Chrome on Android shares text/plain and text/csv files but not JSON or Markdown ones.
  const FORMATS: { id: PackExportFormat; label: string; hint: string; shareType: string }[] = [
    { id: 'json', label: '📦 JSON pack file', hint: 'Keeps all pack details for import', shareType: 'text/plain' },
    { id: 'csv', label: '📊 CSV spreadsheet', hint: 'Opens in Sheets, Excel or Numbers', shareType: 'text/csv' },
    { id: 'text', label: '📝 Markdown / text', hint: 'Readable list to paste anywhere', shareType: 'text/plain' },
  ];

  let format: PackExportFormat = $state('json');
  let status = $state('');
  let failed = $state(false);
  const kind = $derived(FORMATS.find((f) => f.id === format) ?? FORMATS[0]);
  const exported = $derived(formatPackExport(game, packs, format));
  const text = $derived(exported.text);
  const file = $derived(new File([text], exportFileName(game, format, packId, false), { type: exported.mime }));
  const warning = $derived(exportWarning(packs.length, file.size));
  const shareFile = $derived(new File([text], exportFileName(game, format, packId, true), { type: kind.shareType }));
  const canSend = $derived(typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [shareFile] }));
  const items = $derived(packs.reduce((n, p) => n + countTransferItems(game, p), 0));

  const say = (msg: string, bad = false) => { status = msg; failed = bad; };

  function download() {
    downloadFile(file);
    say(`Saved ${file.name}`);
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); say('Copied to the clipboard ✓'); }
    catch { say('Could not copy: select the text above and copy it.', true); }
  }

  async function send() {
    try { await navigator.share({ files: [shareFile], title: shareFile.name }); say('Sent ✓'); }
    catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) say('Could not send it. Try Download instead.', true); }
  }
</script>

<Popup title={packs.length === 1 ? `Export “${packs[0].name}”` : `Export ${packs.length} packs`} {onclose}>
  <p class="meta">{packs.length} {packs.length === 1 ? 'pack' : 'packs'} · {items} {items === 1 ? 'item' : 'items'}</p>
  <fieldset class="formats">
    <legend>Format</legend>
    {#each FORMATS as f (f.id)}
      <label class:on={format === f.id}>
        <input type="radio" name="pack-export-format" value={f.id} bind:group={format} onchange={() => say('')} />
        <span><b>{f.label}</b><small>{f.hint}</small></span>
      </label>
    {/each}
  </fieldset>
  <p class="meta">{file.name}</p>
  <textarea readonly rows="6" value={text} aria-label="Exported text" onfocus={(e) => e.currentTarget.select()}></textarea>
  {#snippet footer()}
    {#if warning}<p class="status failed" role="alert">{warning}</p>{/if}
    <p class="status" class:failed role="status">{status}</p>
    <div class="acts">
      <Button size="sm" onclick={download}>⬇️ Download</Button>
      <Button variant="secondary" size="sm" onclick={copy}>📋 Copy text</Button>
      {#if canSend}<Button variant="secondary" size="sm" onclick={send}>📤 Send</Button>{/if}
    </div>
  {/snippet}
</Popup>

<style>
  .meta { margin: 0 0 var(--s-2); color: var(--text-dim); font-size: 0.9rem; overflow-wrap: anywhere; }
  .formats { display: flex; flex-direction: column; gap: var(--s-2); margin: 0 0 var(--s-3); padding: 0; border: 0; }
  legend { font-weight: 700; margin-bottom: var(--s-2); }
  label { display: flex; gap: var(--s-3); align-items: center; padding: var(--s-2) var(--s-3); border: 1.5px solid var(--line); border-radius: var(--r-lg); }
  label.on { border-color: var(--accent); }
  label span { display: flex; flex-direction: column; }
  small { color: var(--text-dim); }
  textarea { width: 100%; box-sizing: border-box; font: 0.8rem/1.4 ui-monospace, monospace; resize: vertical; }
  .status { margin: 0 0 var(--s-2); font-size: 0.9rem; color: var(--text-dim); }
  .status:empty { display: none; }
  .failed { color: var(--bad-ink); font-weight: 600; }
  .acts { display: flex; flex-wrap: wrap; gap: var(--s-2); }
</style>
