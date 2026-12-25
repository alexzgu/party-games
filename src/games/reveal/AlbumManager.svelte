<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '../../components/Button.svelte';
  import CardPicCropper from '../../components/CardPicCropper.svelte';
  import Popup from '../../components/Popup.svelte';
  import Screen from '../../components/Screen.svelte';
  import { ALBUM_NAME_MAX, ANSWER_MAX, HINT_MAX, albums, type PhotoAlbum } from '../../lib/pictures/albums.svelte';
  import { fetchImageBlob, isSvgBlob, SVG_UNSUPPORTED, THUMB_MAX_INPUT_BYTES } from '../../lib/thumbResize';

  let { onback }: { onback: () => void } = $props();

  let selectedId = $state('');
  let newName = $state('');
  let renameText = $state('');
  let renaming = $state(false);
  let confirmingDelete = $state<PhotoAlbum | null>(null);

  let urlInput = $state('');
  let loadingUrl = $state(false);
  let error = $state('');
  let notice = $state('');

  // Pending crop & metadata entry for a new photo.
  let pendingBlob = $state<Blob | null>(null);
  let croppedUrl = $state('');
  let answer = $state('');
  let hint = $state('');
  let alsoText = $state('');
  let savingItem = $state(false);

  // Local thumbnails cache for the editor list only (never used in gameplay).
  let thumbs = $state<Record<string, string>>({});
  let fileInput = $state<HTMLInputElement>();

  const selected = $derived(albums.list.find((a) => a.id === selectedId) ?? albums.list[0] ?? null);

  $effect(() => {
    untrack(() => {
      void albums.load().then((list) => {
        if (!selectedId && list.length) selectedId = list[0].id;
      });
    });
  });

  // Load thumbnail previews for the currently selected album inside the editor.
  $effect(() => {
    const alb = selected;
    if (!alb) return;
    let gone = false;
    for (const item of alb.items) {
      const key = `${alb.id}:${item.id}`;
      if (thumbs[key]) continue;
      void albums.getPhoto(alb.id, item.id).then((url) => {
        if (!gone && url) thumbs = { ...thumbs, [key]: url };
      });
    }
    return () => { gone = true; };
  });

  function clearFeedback() {
    error = '';
    notice = '';
  }

  async function createAlbum(e: SubmitEvent) {
    e.preventDefault();
    clearFeedback();
    const created = await albums.create(newName, (message) => { error = message; });
    if (!created) {
      error ||= newName.trim() ? 'Could not create the album on this device.' : 'Enter a name for the album.';
      return;
    }
    newName = '';
    selectedId = created.id;
    notice = `Created "${created.name}".`;
  }

  function startRename() {
    if (!selected) return;
    renameText = selected.name;
    renaming = true;
    clearFeedback();
  }

  async function saveRename(e: SubmitEvent) {
    e.preventDefault();
    if (!selected) return;
    const ok = await albums.rename(selected.id, renameText, (message) => { error = message; });
    if (!ok) {
      error ||= renameText.trim() ? 'Could not rename the album on this device.' : 'Enter a new album name.';
      return;
    }
    renaming = false;
    notice = 'Album renamed.';
  }

  async function deleteAlbum(alb: PhotoAlbum) {
    confirmingDelete = null;
    await albums.remove(alb.id);
    if (selectedId === alb.id) selectedId = albums.list[0]?.id ?? '';
    notice = `Deleted "${alb.name}".`;
  }

  function acceptBlob(blob: Blob) {
    clearFeedback();
    if (blob.size <= 0) { error = 'That picture is empty.'; return; }
    if (blob.size > THUMB_MAX_INPUT_BYTES) { error = 'That picture is too large (20 MB max).'; return; }
    if (isSvgBlob(blob)) { error = SVG_UNSUPPORTED; return; }
    if (blob.type && !blob.type.startsWith('image/')) { error = 'Please choose a photo (JPEG, PNG, or WebP).'; return; }
    pendingBlob = blob;
  }

  function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) acceptBlob(file);
  }

  async function onPasteButton() {
    clearFeedback();
    try {
      if (!navigator.clipboard?.read) {
        error = 'Press Ctrl+V (or Cmd+V) to paste a copied picture.';
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          acceptBlob(blob);
          return;
        }
      }
      error = 'No picture found in your clipboard. Copy an image first.';
    } catch {
      error = 'Clipboard blocked — press Ctrl+V (or Cmd+V) instead.';
    }
  }

  function onWindowPaste(e: ClipboardEvent) {
    if (!selected || pendingBlob) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          acceptBlob(file);
          return;
        }
      }
    }
  }

  async function loadFromUrl(e: SubmitEvent) {
    e.preventDefault();
    clearFeedback();
    const raw = urlInput.trim();
    if (!raw) return;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      error = 'Paste a full picture link starting with https://';
      return;
    }
    loadingUrl = true;
    try {
      const blob = await fetchImageBlob(parsed, {
        blocked: 'That site blocks direct links. Copy the picture and paste it, or save it and tap Choose file.',
        http: (s) => `That link could not be loaded (error ${s}).`,
        notImage: 'That link is not a picture.',
        empty: 'That picture is empty.',
      });
      if (isSvgBlob(blob)) throw new Error(SVG_UNSUPPORTED);
      urlInput = '';
      acceptBlob(blob);
    } catch (err) {
      error = err instanceof Error ? err.message : 'Could not load that picture.';
    } finally {
      loadingUrl = false;
    }
  }

  function onCropped(dataUrl: string) {
    pendingBlob = null;
    croppedUrl = dataUrl;
    answer = '';
    hint = '';
    alsoText = '';
    clearFeedback();
  }

  async function savePhotoItem(e: SubmitEvent) {
    e.preventDefault();
    if (!selected || !croppedUrl || savingItem) return;
    const cleanAns = answer.trim();
    if (!cleanAns) {
      error = 'Enter the answer players need to guess.';
      return;
    }
    savingItem = true;
    clearFeedback();
    try {
      const also = alsoText.split(',').map((s) => s.trim()).filter(Boolean);
      const item = await albums.addItem(selected.id, {
        answer: cleanAns,
        also: also.length ? also : undefined,
        hint: hint.trim() || undefined,
        dataUrl: croppedUrl,
      }, (message) => { error = message; });
      if (!item) {
        error ||= 'Could not save the photo on this device.';
        return;
      }
      thumbs = { ...thumbs, [`${selected.id}:${item.id}`]: croppedUrl };
      croppedUrl = '';
      answer = '';
      hint = '';
      alsoText = '';
      notice = `Added "${item.answer}".`;
    } finally {
      savingItem = false;
    }
  }

  async function removePhotoItem(itemId: string) {
    if (!selected) return;
    await albums.removeItem(selected.id, itemId);
    const copy = { ...thumbs };
    delete copy[`${selected.id}:${itemId}`];
    thumbs = copy;
  }
</script>

<svelte:window onpaste={onWindowPaste} />

<Screen title="Photo Albums" {onback}>
  <div class="wrap">
    <p class="privacy" role="note">
      🔒 Your photos stay on this device and are never uploaded. In a room, the host can choose to show them on everyone’s phones while you play.
    </p>

    <form class="row" onsubmit={createAlbum}>
      <input
        bind:value={newName}
        maxlength={ALBUM_NAME_MAX}
        placeholder="New album name (e.g. Road Trip)"
        aria-label="New album name"
      />
      <Button size="sm" type="submit" disabled={!newName.trim()}>Create</Button>
    </form>

    {#if albums.list.length}
      <div class="chips" role="tablist" aria-label="Local photo albums">
        {#each albums.list as alb (alb.id)}
          <button
            type="button"
            class="chip"
            role="tab"
            aria-selected={selected?.id === alb.id}
            onclick={() => { selectedId = alb.id; renaming = false; croppedUrl = ''; clearFeedback(); }}
          >
            <span>{alb.name}</span>
            <small>{alb.items.length}</small>
          </button>
        {/each}
      </div>
    {:else}
      <p class="muted empty">No photo albums yet. Create one above to add your own photos.</p>
    {/if}

    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    {#if notice}<p class="good" role="status">{notice}</p>{/if}

    {#if selected}
      <section class="panel">
        <div class="panel-head">
          {#if renaming}
            <form class="row grow" onsubmit={saveRename}>
              <input bind:value={renameText} maxlength={ALBUM_NAME_MAX} aria-label="Rename album" />
              <Button size="sm" type="submit">Save</Button>
              <Button size="sm" variant="ghost" onclick={() => (renaming = false)}>Cancel</Button>
            </form>
          {:else}
            <h2>{selected.name} <span class="muted">({selected.items.length})</span></h2>
            <div class="head-acts">
              <Button size="sm" variant="ghost" onclick={startRename}>Rename</Button>
              <Button size="sm" variant="ghost" onclick={() => (confirmingDelete = selected)}>Delete</Button>
            </div>
          {/if}
        </div>

        {#if croppedUrl}
          <form class="add-form" onsubmit={savePhotoItem}>
            <div class="preview">
              <img src={croppedUrl} alt="Framed preview" />
            </div>
            <label>
              Answer <span class="req">*</span>
              <input bind:value={answer} maxlength={ANSWER_MAX} placeholder="What is this picture?" required />
            </label>
            <label>
              Hint <span class="muted">(optional, shown from stage 2)</span>
              <input bind:value={hint} maxlength={HINT_MAX} placeholder="e.g. Vacation, Pet, Food" />
            </label>
            <label>
              Also accept <span class="muted">(optional, comma-separated)</span>
              <input bind:value={alsoText} placeholder="e.g. Golden Gate, SF Bridge" />
            </label>
            <div class="form-acts">
              <Button variant="ghost" onclick={() => (croppedUrl = '')} disabled={savingItem}>Cancel</Button>
              <Button type="submit" disabled={!answer.trim() || savingItem}>{savingItem ? 'Saving…' : 'Save photo'}</Button>
            </div>
          </form>
        {:else}
          <div class="import-box">
            <input
              bind:this={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              class="sr"
              onchange={onFileChange}
            />
            <div class="import-btns">
              <Button size="sm" onclick={() => fileInput?.click()}>Choose file</Button>
              <Button size="sm" variant="secondary" onclick={onPasteButton}>Paste image (Ctrl+V)</Button>
            </div>
            <form class="row" onsubmit={loadFromUrl}>
              <input
                bind:value={urlInput}
                type="url"
                placeholder="Or paste an https:// picture link"
                aria-label="Picture URL"
                disabled={loadingUrl}
              />
              <Button size="sm" variant="secondary" type="submit" disabled={!urlInput.trim() || loadingUrl}>
                {loadingUrl ? 'Loading…' : 'Load'}
              </Button>
            </form>
          </div>
        {/if}

        {#if selected.items.length}
          <ul class="items">
            {#each selected.items as item (item.id)}
              {@const thumb = thumbs[`${selected.id}:${item.id}`]}
              <li>
                <div class="thumb">
                  {#if thumb}<img src={thumb} alt={item.answer} />{:else}<span class="muted">🖼️</span>{/if}
                </div>
                <div class="meta">
                  <strong>{item.answer}</strong>
                  {#if item.hint}<span class="sub">Hint: {item.hint}</span>{/if}
                  {#if item.also?.length}<span class="sub">Also: {item.also.join(', ')}</span>{/if}
                </div>
                <Button size="sm" variant="ghost" label="Remove {item.answer}" onclick={() => removePhotoItem(item.id)}>✕</Button>
              </li>
            {/each}
          </ul>
        {:else if !croppedUrl}
          <p class="muted empty">No photos in this album yet. Add at least one photo to play with it.</p>
        {/if}
      </section>
    {/if}
  </div>
</Screen>

{#if pendingBlob}
  <CardPicCropper file={pendingBlob} onsave={onCropped} onclose={() => (pendingBlob = null)} />
{/if}

{#if confirmingDelete}
  {@const alb = confirmingDelete}
  <Popup title="Delete {alb.name}?" onclose={() => (confirmingDelete = null)}>
    <p>This permanently deletes the album and all {alb.items.length} {alb.items.length === 1 ? 'photo' : 'photos'} inside it from this device.</p>
    <Button variant="danger" onclick={() => deleteAlbum(alb)}>Delete album</Button>
    <Button variant="secondary" onclick={() => (confirmingDelete = null)}>Cancel</Button>
  </Popup>
{/if}

<style>
  .wrap { display: grid; gap: var(--s-3); padding-bottom: var(--s-5); }
  .privacy {
    margin: 0;
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    border: 1px solid color-mix(in srgb, var(--accent) 35%, transparent);
    font-weight: 600;
    font-size: 0.92rem;
  }
  .row { display: flex; gap: var(--s-2); align-items: center; }
  .row input { flex: 1; min-width: 0; min-height: 44px; }
  .grow { flex: 1; }
  .chips { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .chip {
    display: inline-flex; align-items: center; gap: var(--s-2);
    min-height: var(--tap-min); padding: 0 var(--s-3);
    border-radius: var(--r-pill); background: var(--surface);
    border: 2px solid var(--line); font-weight: 700;
  }
  .chip[aria-selected='true'] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 16%, var(--surface)); }
  .chip small { color: var(--text-dim); font-size: 0.85rem; }
  .panel { display: grid; gap: var(--s-3); padding: var(--s-3); border-radius: var(--r-lg); background: var(--surface); border: 1px solid var(--line); }
  .panel-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-2); flex-wrap: wrap; }
  .panel-head h2 { margin: 0; font-size: 1.15rem; overflow-wrap: anywhere; }
  .head-acts { display: flex; gap: var(--s-1); }
  .import-box { display: grid; gap: var(--s-2); padding: var(--s-3); border-radius: var(--r-md); background: var(--bg-sunk); }
  .import-btns { display: flex; flex-wrap: wrap; gap: var(--s-2); }
  .add-form { display: grid; gap: var(--s-3); padding: var(--s-3); border-radius: var(--r-md); background: var(--bg-sunk); }
  .add-form label { display: grid; gap: var(--s-1); font-weight: 600; font-size: 0.92rem; }
  .add-form input { min-height: 44px; }
  .req { color: var(--accent); }
  .preview { width: min(100%, 280px); aspect-ratio: 4 / 3; border-radius: var(--r-md); overflow: hidden; margin-inline: auto; background: var(--surface); }
  .preview img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .form-acts { display: flex; justify-content: flex-end; gap: var(--s-2); }
  .items { list-style: none; padding: 0; margin: 0; display: grid; gap: var(--s-2); }
  .items li { display: flex; align-items: center; gap: var(--s-3); padding: var(--s-2); border-radius: var(--r-md); background: var(--bg-sunk); }
  .thumb { width: 72px; height: 54px; flex: none; border-radius: var(--r-sm); overflow: hidden; background: var(--surface); display: grid; place-items: center; }
  .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .meta { flex: 1; min-width: 0; display: grid; gap: 2px; }
  .meta strong { overflow-wrap: anywhere; }
  .sub { color: var(--text-dim); font-size: 0.85rem; overflow-wrap: anywhere; }
  .empty { text-align: center; padding: var(--s-3); }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; }
  .good { margin: 0; color: var(--c-good); font-weight: 600; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
