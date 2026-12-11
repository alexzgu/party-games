<script lang="ts">
  import type { PackGameId } from '../app.config';
  import Button from './Button.svelte';
  import { clearThumb, setThumb, thumbFor } from '../lib/packThumbs.svelte';
  import { ownPack } from '../lib/packfile';
  import { isSvgBlob, isSvgType, readThumbFile, readThumbUrl, SVG_UNSUPPORTED } from '../lib/thumbResize';
  import { hasKey } from '../lib/claude';
  import {
    COVER_PALETTES,
    COVER_PATTERNS,
    PATTERN_LABELS,
    coverBackdropCss,
    coverBackdropSize,
    defaultCoverFor,
    extractEmojis,
    paletteFor,
    randomCover,
    renderCoverSpec,
    suggestCovers,
    type CoverSpec,
  } from '../lib/coverArt';
  import { sfx } from '../lib/sound';

  // Local thumbnail picture picker for a pack: resizes to a small square in IndexedDB and never
  // uploads to Community. A picture comes from the device, the clipboard (Paste, or pasting
  // anywhere in the picker), a best-effort https:// link, or the local Cover art generator; each
  // is decoded/rendered and encoded here, so only the local copy is kept, never a remote address.
  // When `packId` is empty (brand-new unsaved pack), stores the preview in `pending` via
  // `onpending` until the parent saves and flushes it.
  let {
    game,
    packId,
    fallbackIcon = '',
    showPreview = true,
    pending = null,
    onpending,
    packName = '',
    packEmoji = '',
    isPrivate = true,
  }: {
    game: PackGameId;
    packId: string;
    fallbackIcon?: string;
    showPreview?: boolean;
    pending?: string | null;
    onpending?: (url: string | null) => void;
    packName?: string;
    packEmoji?: string;
    isPrivate?: boolean;
  } = $props();

  let input: HTMLInputElement | undefined = $state();
  let busy = $state(false);
  let error = $state('');

  const thumb = $derived(packId ? thumbFor(game, packId) : (pending ?? undefined));
  const canAskWizard = $derived(hasKey());

  let linkOpen = $state(false);
  let link = $state('');
  const clipboardReadable = typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function';

  // Cover art generator state
  let coverOpen = $state(false);
  let spec = $state<CoverSpec>(defaultCoverFor());
  let emojiInput = $state('');
  let ideas = $state<CoverSpec[]>([]);
  let suggesting = $state(false);
  let ideaError = $state('');
  let ideaAbort: AbortController | null = null;

  const parsedEmojis = $derived(extractEmojis(emojiInput, 3));
  const liveSpec = $derived<CoverSpec>({
    palette: spec.palette,
    pattern: spec.pattern,
    emojis: parsedEmojis,
  });

  $effect(() => () => {
    ideaAbort?.abort();
  });

  function closeCover() {
    ideaAbort?.abort();
    ideaAbort = null;
    suggesting = false;
    coverOpen = false;
  }

  function toggleCover() {
    error = '';
    if (coverOpen) {
      closeCover();
      return;
    }
    linkOpen = false;
    const initial = defaultCoverFor(packName, packEmoji);
    spec = initial;
    emojiInput = initial.emojis.join(' ');
    ideas = [];
    ideaError = '';
    coverOpen = true;
  }

  function shuffleCover() {
    let next = randomCover();
    for (let i = 0; i < 4 && next.palette === spec.palette && next.pattern === spec.pattern; i++) {
      next = randomCover();
    }
    spec = next;
    emojiInput = next.emojis.join(' ');
    sfx.tick();
  }

  function pickIdea(idea: CoverSpec) {
    spec = { palette: idea.palette, pattern: idea.pattern, emojis: [...idea.emojis] };
    emojiInput = idea.emojis.join(' ');
    sfx.tick();
  }

  async function askFizzwick() {
    ideaAbort?.abort();
    const ctl = new AbortController();
    ideaAbort = ctl;
    suggesting = true;
    ideaError = '';
    ideas = [];
    try {
      const livePrivate = isPrivate === true || !packId || ownPack(game, packId)?.private === true;
      const list = await suggestCovers({
        packName,
        packEmoji,
        isPrivate: livePrivate,
        signal: ctl.signal,
        onIdea(idea) {
          if (ctl.signal.aborted) return;
          ideas = [...ideas, idea];
        },
      });
      if (!ctl.signal.aborted && list.length === 0) {
        ideaError = 'Fizzwick did not return any covers. Try again or tap Shuffle.';
      }
    } catch (err) {
      if (!ctl.signal.aborted) {
        ideaError = err instanceof Error ? err.message : 'Could not get cover ideas right now.';
      }
    } finally {
      if (ideaAbort === ctl) {
        ideaAbort = null;
        suggesting = false;
      }
    }
  }

  async function useCover() {
    if (parsedEmojis.length === 0) return;
    const finalSpec: CoverSpec = {
      palette: spec.palette,
      pattern: spec.pattern,
      emojis: parsedEmojis,
    };
    if (await keep(() => renderCoverSpec(finalSpec))) {
      closeCover();
    }
  }

  /** Reads a picture from `load` and keeps it (saved for this pack, or pending for a new one). */
  async function keep(load: () => Promise<string>): Promise<boolean> {
    if (busy) return false;
    error = '';
    busy = true;
    try {
      const url = await load();
      if (packId) {
        const ok = await setThumb(game, packId, url, (message) => { error = message; });
        if (!ok) {
          error ||= 'Could not save the picture on this device.';
          return false;
        }
      } else {
        onpending?.(url);
      }
      sfx.tick();
      return true;
    } catch (err) {
      error = err instanceof Error ? err.message : 'That file could not be read as a picture.';
      return false;
    } finally {
      busy = false;
    }
  }

  function picked(e: Event & { currentTarget: HTMLInputElement }) {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (isSvgBlob(file)) { error = SVG_UNSUPPORTED; return; }
    void keep(() => readThumbFile(file));
  }

  /** The Paste button: the first picture on the clipboard (asks permission on some browsers). */
  async function pasteButton() {
    error = '';
    let blob: Blob | null = null;
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/') && !isSvgType(t)) ?? item.types.find((t) => t.startsWith('image/'));
        if (type) { blob = await item.getType(type); break; }
      }
    } catch {
      error = 'Could not read the clipboard. Copy a picture, then press Ctrl+V or ⌘V here.';
      return;
    }
    if (!blob) { error = 'No picture on the clipboard. Copy an image first.'; return; }
    if (isSvgBlob(blob)) { error = SVG_UNSUPPORTED; return; }
    const pic = blob;
    void keep(() => readThumbFile(pic));
  }

  /** A paste anywhere in the picker (Ctrl+V, ⌘V or the phone's Paste): takes a picture if there is one. */
  function pasted(e: ClipboardEvent) {
    const items = [...(e.clipboardData?.items ?? [])].filter((x) => x.kind === 'file' && x.type.startsWith('image/'));
    const file = (items.find((x) => !isSvgType(x.type)) ?? items[0])?.getAsFile();
    if (!file) return; // text pastes (the link box) carry on as usual
    e.preventDefault();
    if (isSvgBlob(file)) { error = SVG_UNSUPPORTED; return; }
    void keep(() => readThumbFile(file));
  }

  async function importLink(e?: SubmitEvent) {
    e?.preventDefault();
    const url = link.trim();
    if (!url) return;
    if (await keep(() => readThumbUrl(url))) {
      link = '';
      linkOpen = false;
    }
  }

  async function remove() {
    error = '';
    if (packId) await clearThumb(game, packId);
    else onpending?.(null);
    sfx.tick();
  }
</script>

{#snippet coverArt(art: CoverSpec, small: boolean)}
  <span
    class="art-box"
    class:art-sm={small}
    style:background={coverBackdropCss(art)}
    style:background-size={coverBackdropSize(art.pattern)}
    aria-hidden="true"
  >
    {#if art.emojis.length === 1}
      <span class="art-e art-e1">{art.emojis[0]}</span>
    {:else if art.emojis.length === 2}
      <span class="art-e art-e2-b">{art.emojis[1]}</span>
      <span class="art-e art-e2-a">{art.emojis[0]}</span>
    {:else if art.emojis.length >= 3}
      <span class="art-e art-e3-b">{art.emojis[1]}</span>
      <span class="art-e art-e3-c">{art.emojis[2]}</span>
      <span class="art-e art-e3-a">{art.emojis[0]}</span>
    {/if}
  </span>
{/snippet}

<div class="picker" onpaste={pasted}>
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
      {#if clipboardReadable}
        <Button size="sm" variant="secondary" disabled={busy} onclick={pasteButton} tip="Uses a picture you copied (Copy Image), no need to save it first">Paste</Button>
      {/if}
      <Button size="sm" variant="secondary" disabled={busy} onclick={toggleCover} aria-expanded={coverOpen} tip="Generate a local square cover with gradients, patterns and emojis">
        🎨 Cover art
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onclick={() => { if (!linkOpen) closeCover(); linkOpen = !linkOpen; error = ''; }} aria-expanded={linkOpen} tip="Fetch a picture from an https:// link (many sites block this)">Link</Button>
      {#if thumb}
        <Button size="sm" variant="ghost" disabled={busy} onclick={remove} tip="Removes the picture from this device">Remove</Button>
      {/if}
    </div>
  </div>
  {#if linkOpen}
    <form class="link" onsubmit={importLink}>
      <input type="url" inputmode="url" placeholder="https://…" bind:value={link} aria-label="Picture link" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" />
      <Button size="sm" type="submit" disabled={busy || !link.trim()}>Import</Button>
    </form>
  {/if}
  {#if coverOpen}
    <div class="cover-panel" role="region" aria-label="Cover art generator">
      <div class="cover-top">
        {@render coverArt(liveSpec, false)}
        <div class="cover-controls">
          <input
            type="text"
            class="emoji-input"
            bind:value={emojiInput}
            maxlength={32}
            placeholder="🎉 ✨"
            aria-label="Cover emojis (1 to 3)"
            autocomplete="off"
            spellcheck="false"
          />
          <div class="cover-quick">
            <Button size="sm" variant="secondary" disabled={busy} onclick={shuffleCover} tip="Pick a random palette, pattern and emoji combo">
              🎲 Shuffle
            </Button>
            {#if canAskWizard}
              <Button size="sm" variant="secondary" disabled={busy || suggesting} onclick={askFizzwick} tip="Ask Fizzwick for 3 cover art ideas matching this pack">
                {suggesting ? '✨ Thinking…' : '✨ Fizzwick ideas'}
              </Button>
            {/if}
          </div>
        </div>
      </div>

      <div class="swatches" role="group" aria-label="Color palette">
        {#each COVER_PALETTES as p (p.id)}
          <button
            type="button"
            class="swatch"
            class:active={spec.palette === p.id}
            style:background={`linear-gradient(135deg, ${p.from}, ${p.to})`}
            aria-label={p.label}
            aria-pressed={spec.palette === p.id}
            title={p.label}
            onclick={() => { spec = { ...spec, palette: p.id }; sfx.tick(); }}
          ></button>
        {/each}
      </div>

      <div class="patterns" role="group" aria-label="Background pattern">
        {#each COVER_PATTERNS as pat (pat)}
          <button
            type="button"
            class="pill"
            class:active={spec.pattern === pat}
            aria-pressed={spec.pattern === pat}
            onclick={() => { spec = { ...spec, pattern: pat }; sfx.tick(); }}
          >
            {PATTERN_LABELS[pat]}
          </button>
        {/each}
      </div>

      {#if ideas.length > 0}
        <div class="ideas" role="group" aria-label="Fizzwick cover suggestions">
          {#each ideas as idea, idx (`${idea.palette}-${idea.pattern}-${idx}`)}
            <button
              type="button"
              class="idea-btn"
              aria-label={`Use ${paletteFor(idea.palette).label} ${PATTERN_LABELS[idea.pattern]} cover: ${idea.emojis.join(' ')}`}
              onclick={() => pickIdea(idea)}
            >
              {@render coverArt(idea, true)}
            </button>
          {/each}
        </div>
      {/if}
      {#if ideaError}<p class="bad" role="alert">{ideaError}</p>{/if}
      {#if parsedEmojis.length === 0}<p class="faint hint">Add 1–3 emojis above to generate this cover.</p>{/if}

      <div class="cover-footer">
        <Button size="sm" variant="primary" disabled={busy || parsedEmojis.length === 0} onclick={useCover}>
          {busy ? 'Saving…' : 'Use this cover'}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onclick={closeCover}>Cancel</Button>
      </div>
    </div>
  {/if}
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
  .link { display: flex; gap: var(--s-2); align-items: center; }
  .link input { flex: 1; min-width: 0; }
  .hint { margin: 0; font-size: 0.85rem; }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.88rem; }

  .cover-panel {
    margin-top: var(--s-2);
    padding: var(--s-3);
    border-radius: var(--r-md);
    background: var(--bg-raised);
    border: 1.5px solid var(--line);
    display: flex;
    flex-direction: column;
    gap: var(--s-3);
  }
  .cover-top {
    display: flex;
    align-items: center;
    gap: var(--s-3);
    flex-wrap: wrap;
  }
  .cover-controls {
    flex: 1;
    min-width: 170px;
    display: flex;
    flex-direction: column;
    gap: var(--s-2);
  }
  .emoji-input {
    width: 100%;
    min-width: 0;
    font-size: 1.15rem;
    letter-spacing: 0.08em;
  }
  .cover-quick {
    display: flex;
    gap: var(--s-2);
    flex-wrap: wrap;
  }

  .art-box {
    position: relative;
    flex: none;
    width: 88px;
    height: 88px;
    border-radius: var(--r-md);
    overflow: hidden;
    border: 1.5px solid var(--line-strong);
    display: block;
    user-select: none;
  }
  .art-sm {
    width: 64px;
    height: 64px;
    border-radius: var(--r-sm);
  }
  .art-e {
    position: absolute;
    line-height: 1;
    transform: translate(-50%, -50%);
    filter: drop-shadow(0 2px 4px rgb(0 0 0 / 0.32));
  }
  .art-e1 { left: 50%; top: 52%; font-size: 2.5rem; }
  .art-e2-a { left: 42%; top: 56%; font-size: 2.15rem; transform: translate(-50%, -50%) rotate(-6deg); }
  .art-e2-b { left: 68%; top: 36%; font-size: 1.45rem; transform: translate(-50%, -50%) rotate(8deg); }
  .art-e3-a { left: 50%; top: 53%; font-size: 2.05rem; }
  .art-e3-b { left: 25%; top: 30%; font-size: 1.2rem; transform: translate(-50%, -50%) rotate(-9deg); }
  .art-e3-c { left: 76%; top: 73%; font-size: 1.2rem; transform: translate(-50%, -50%) rotate(9deg); }

  .art-sm .art-e1 { font-size: 1.85rem; }
  .art-sm .art-e2-a { font-size: 1.55rem; }
  .art-sm .art-e2-b { font-size: 1.05rem; }
  .art-sm .art-e3-a { font-size: 1.45rem; }
  .art-sm .art-e3-b, .art-sm .art-e3-c { font-size: 0.9rem; }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
    align-items: center;
  }
  .pill, .swatch { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .swatch {
    position: relative;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 2px solid rgb(255 255 255 / 0.25);
    padding: 0;
    cursor: pointer;
    transition: transform var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) ease;
  }
  .swatch::after { content: ''; position: absolute; inset: -6px; }
  .swatch:active { transform: scale(0.92); }
  .swatch.active {
    border-color: var(--bg-raised);
    box-shadow: 0 0 0 2.5px var(--accent);
    transform: scale(1.06);
  }

  .patterns {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s-2);
  }
  .pill {
    min-height: var(--tap-min);
    padding: 0 var(--s-3);
    border-radius: var(--r-pill);
    border: 1.5px solid var(--line);
    background: var(--surface);
    color: var(--text-dim);
    font-family: var(--font-display);
    font-weight: 700;
    font-size: 0.88rem;
    cursor: pointer;
    transition: background var(--dur-fast) ease, color var(--dur-fast) ease, border-color var(--dur-fast) ease;
  }
  .pill.active {
    background: var(--accent);
    color: var(--on-accent);
    border-color: var(--accent);
  }

  .ideas {
    display: flex;
    gap: var(--s-2);
    flex-wrap: wrap;
    align-items: center;
  }
  .idea-btn {
    padding: 2px;
    border-radius: calc(var(--r-sm) + 3px);
    border: 2px solid transparent;
    background: transparent;
    cursor: pointer;
    transition: transform var(--dur-fast) var(--ease-out), border-color var(--dur-fast) ease;
  }
  .idea-btn:hover, .idea-btn:focus-visible {
    border-color: var(--accent);
    transform: translateY(-1px);
  }
  .idea-btn:active { transform: scale(0.96); }

  .cover-footer {
    display: flex;
    align-items: center;
    gap: var(--s-2);
    flex-wrap: wrap;
  }
</style>
