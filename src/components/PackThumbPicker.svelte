<script lang="ts">
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import { clearThumb, setThumb, thumbFor } from '../lib/packThumbs.svelte';
  import { readThumbFile } from '../lib/thumbResize';
  import { sfx } from '../lib/sound';

  // Local thumbnail picture picker for a pack: resizes to a small square in IndexedDB and never
  // uploads to Community. When `packId` is empty (brand-new unsaved pack), stores the preview in
  // `pending` via `onpending` until the parent saves and flushes it.
  let {
    game,
    packId,
    fallbackIcon = '',
    showPreview = true,
    pending = null,
    onpending,
  }: {
    game: PackGameId;
    packId: string;
    fallbackIcon?: string;
    showPreview?: boolean;
    pending?: string | null;
    onpending?: (url: string | null) => void;
  } = $props();

  let input: HTMLInputElement | undefined = $state();
  let busy = $state(false);
  let error = $state('');

  const thumb = $derived(packId ? thumbFor(game, packId) : (pending ?? undefined));

  async function picked(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    error = '';
    busy = true;
    try {
      const url = await readThumbFile(file);
      if (packId) {
        const ok = await setThumb(game, packId, url);
        if (!ok) {
          error = 'Could not save the picture on this device.';
          return;
        }
      } else {
        onpending?.(url);
      }
      sfx.tick();
    } catch (err) {
      error = err instanceof Error ? err.message : 'That file could not be read as a picture.';
    } finally {
      busy = false;
    }
  }

  async function remove() {
    error = '';
    if (packId) await clearThumb(game, packId);
    else onpending?.(null);
    sfx.tick();
  }
</script>

<div class="picker">
  <div class="row">
    {#if showPreview}
      <span class="preview" aria-hidden="true">
        {#if thumb}
          <img src={thumb} alt="" />
        {:else}
          <span class="fallback">{fallbackIcon || '🖼️'}</span>
        {/if}
      </span>
    {/if}
    <div class="actions">
      <input bind:this={input} type="file" accept="image/*" class="hidden" onchange={picked} aria-label="Choose pack picture" />
      <Button size="sm" variant="secondary" disabled={busy} onclick={() => input?.click()} tip="Pick a thumbnail picture from your device">
        {busy ? 'Saving…' : thumb ? 'Change picture' : 'Add picture'}
      </Button>
      {#if thumb}
        <Button size="sm" variant="ghost" disabled={busy} onclick={remove} tip="Removes the picture from this device">Remove</Button>
      {/if}
    </div>
  </div>
  <p class="faint hint">Saved on this device only (never shared to Community).</p>
  {#if error}<p class="bad" role="alert">{error}</p>{/if}
</div>

<style>
  .picker { display: flex; flex-direction: column; gap: var(--s-1); }
  .row { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; }
  .preview {
    flex: none; width: 56px; height: 56px; border-radius: var(--r-md); overflow: hidden;
    background: var(--surface); display: grid; place-items: center; border: 1.5px solid var(--line);
  }
  .preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .fallback { font-size: 1.7rem; line-height: 1; opacity: 0.75; }
  .actions { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
  .hidden { display: none; }
  .hint { margin: 0; font-size: 0.85rem; }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.88rem; }
</style>
