<script lang="ts">
  import Popup from './Popup.svelte';
  import Button from './Button.svelte';
  import { cardPicCrop, isCardPicDataUrl } from '../lib/cardPics.svelte';
  import { isSvgBlob, SVG_UNSUPPORTED, THUMB_MAX_INPUT_BYTES } from '../lib/thumbResize';

  // Frames a picture as a 4:3 landscape card: drag to move it, the slider zooms around the
  // middle. Save draws exactly the framed box (at most 640×480, never upscaled) and hands back a
  // checked data URL. No dependencies: one decoded bitmap, one canvas on Save.
  let { file, onsave, onclose }: { file: Blob; onsave: (dataUrl: string) => void | Promise<void>; onclose: () => void } = $props();

  type Decoded = { source: CanvasImageSource; url: string; width: number; height: number; close: () => void };

  let img = $state<Decoded | null>(null);
  let error = $state('');
  let busy = $state(false);
  let zoom = $state(1);
  /** Centre of the framed box, in source pixels. */
  let cx = $state(0);
  let cy = $state(0);
  let frameW = $state(0);

  const crop = $derived(img ? cardPicCrop(img.width, img.height, zoom, cx, cy) : null);
  /** The picture drawn inside the frame: scaled so the crop box fills the frame exactly. */
  const view = $derived.by(() => {
    if (!img || !crop || !frameW) return null;
    const k = frameW / crop.sw;
    return { w: img.width * k, h: img.height * k, x: -crop.sx * k, y: -crop.sy * k };
  });

  async function decode(blob: Blob): Promise<Decoded> {
    const url = URL.createObjectURL(blob);
    try {
      const el = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('decode'));
        i.src = url;
      });
      if (!(el.naturalWidth > 0 && el.naturalHeight > 0)) throw new Error('size');
      return { source: el, url, width: el.naturalWidth, height: el.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  $effect(() => {
    const blob = file;
    let gone = false;
    let got: Decoded | null = null;
    error = '';
    img = null;
    if (blob.size <= 0) { error = 'That picture is empty.'; return; }
    if (blob.size > THUMB_MAX_INPUT_BYTES) { error = 'That picture is too large (20 MB max).'; return; }
    if (isSvgBlob(blob)) { error = SVG_UNSUPPORTED; return; }
    if (blob.type && !blob.type.startsWith('image/')) { error = 'Please choose a picture file.'; return; }
    decode(blob).then(
      (d) => {
        if (gone) { d.close(); return; }
        got = d;
        zoom = 1;
        cx = d.width / 2;
        cy = d.height / 2;
        img = d;
      },
      () => { if (!gone) error = 'That file could not be read as a picture.'; },
    );
    return () => { gone = true; got?.close(); };
  });

  /** Moves the framed box by source pixels, from where it shows now, kept inside the picture. */
  function nudge(dx: number, dy: number) {
    if (!img || !crop) return;
    const next = cardPicCrop(img.width, img.height, zoom, crop.cx + dx, crop.cy + dy);
    if (!next) return;
    cx = next.cx;
    cy = next.cy;
  }

  let drag: { id: number; x: number; y: number } | null = null;
  function down(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!img || busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    e.preventDefault();
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id || !crop || !frameW) return;
    const k = crop.sw / frameW; // source px per screen px
    nudge(-(e.clientX - drag.x) * k, -(e.clientY - drag.y) * k);
    drag.x = e.clientX;
    drag.y = e.clientY;
  }
  function up(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!drag || e.pointerId !== drag.id) return;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    drag = null;
  }
  function key(e: KeyboardEvent) {
    if (!crop) return;
    const step = crop.sw / 20;
    const d: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = d[e.key];
    if (!m) return;
    nudge(m[0], m[1]);
    e.preventDefault();
  }

  async function save() {
    if (!img || !crop || busy) return;
    busy = true;
    error = '';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = crop.outW;
      canvas.height = crop.outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser could not frame the picture.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.outW, crop.outH);
      const webp = canvas.toDataURL('image/webp', 0.82);
      let out = webp.startsWith('data:image/webp;') && isCardPicDataUrl(webp) ? webp : canvas.toDataURL('image/jpeg', 0.82);
      if (!isCardPicDataUrl(out)) out = canvas.toDataURL('image/jpeg', 0.6);
      if (!isCardPicDataUrl(out)) throw new Error('That picture could not be compressed small enough.');
      await onsave(out);
    } catch (err) {
      error = err instanceof Error ? err.message : 'That picture could not be saved.';
    } finally {
      busy = false;
    }
  }
</script>

<Popup title="Frame picture" {onclose}>
  <div class="crop">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="frame" class:ready={!!img} bind:clientWidth={frameW} role="img" aria-label="Picture framing area. Drag or use the arrow keys to move the picture."
      tabindex="0" onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={key}>
      {#if img && view}
        <img src={img.url} alt="" draggable="false"
          style:width="{view.w}px" style:height="{view.h}px" style:transform="translate({view.x}px, {view.y}px)" />
      {:else if !error}
        <span class="faint">Loading…</span>
      {/if}
    </div>
    <label class="zoom">
      <span class="lbl">Zoom</span>
      <input type="range" min="1" max="3" step="0.01" bind:value={zoom} disabled={!img || busy} aria-label="Zoom" />
      <span class="val">{zoom.toFixed(1)}×</span>
    </label>
    <p class="faint hint">Drag to move it. What is inside the frame shows on the card.</p>
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
  </div>
  {#snippet footer()}
    <div class="acts">
      <Button variant="ghost" onclick={onclose} disabled={busy}>Cancel</Button>
      <Button onclick={save} disabled={!img || busy}>{busy ? 'Saving…' : 'Save'}</Button>
    </div>
  {/snippet}
</Popup>

<style>
  .crop { display: flex; flex-direction: column; gap: var(--s-3); }
  .frame {
    position: relative; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; border-radius: var(--r-md);
    background: var(--bg-sunk); display: grid; place-items: center; touch-action: none; user-select: none; -webkit-user-select: none;
    outline: 2px solid var(--line-strong); outline-offset: -2px;
  }
  .frame.ready { cursor: grab; }
  .frame.ready:active { cursor: grabbing; }
  .frame:focus-visible { outline: 3px solid var(--accent); }
  .frame img {
    position: absolute; left: 0; top: 0; max-width: none; transform-origin: 0 0; pointer-events: none; display: block;
  }
  .zoom { display: flex; align-items: center; gap: var(--s-3); min-height: var(--tap-min); }
  .zoom input { flex: 1; min-width: 0; accent-color: var(--accent); }
  .lbl { font-weight: 600; font-size: 0.92rem; color: var(--text-dim); }
  .val { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 3.2ch; text-align: right; color: var(--text-dim); }
  .hint { margin: 0; font-size: 0.88rem; }
  .bad { margin: 0; color: var(--bad-ink); font-weight: 600; font-size: 0.9rem; }
  .acts { display: flex; justify-content: flex-end; gap: var(--s-2); }
</style>
