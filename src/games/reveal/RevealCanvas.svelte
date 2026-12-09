<script lang="ts">
  import { albums } from '../../lib/pictures/albums.svelte';
  import { renderReveal } from '../../lib/pictures/render';
  import { resolvePicture } from '../../lib/pictures/resolve';
  import { PICTURE_HEIGHT, PICTURE_WIDTH, type PictureRef, type RevealStyle } from '../../lib/pictures/types';

  // Fixed 512×384 display canvas. Decoded source and downscale scratch stay detached from the DOM;
  // no CSS blur filter and no <img> carrying a sharp photo are ever placed in the page.
  let { picture, style, stage, seed, label = 'Hidden picture' }: {
    picture?: PictureRef;
    style: RevealStyle;
    stage: number;
    seed: number;
    label?: string;
  } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let source = $state<HTMLCanvasElement | null>(null);
  let status = $state<'loading' | 'ready' | 'missing'>('loading');
  let scratch: HTMLCanvasElement | undefined;

  function refKey(ref?: PictureRef): string {
    if (!ref) return '';
    if (ref.kind === 'builtin') return `b:${ref.id}`;
    if (ref.kind === 'photo') return `p:${ref.albumId}:${ref.itemId}`;
    return `i:${ref.drawing.length}:${ref.drawing[0]?.p.length ?? 0}`;
  }

  $effect(() => {
    const ref = picture;
    void refKey(ref);
    let cancelled = false;
    if (!ref) {
      source = null;
      status = 'missing';
      return;
    }
    status = 'loading';
    source = null;
    void resolvePicture(ref, (albumId, itemId) => albums.getPhoto(albumId, itemId))
      .then((resolved) => {
        if (cancelled) return;
        source = resolved;
        status = resolved ? 'ready' : 'missing';
      })
      .catch(() => {
        if (cancelled) return;
        source = null;
        status = 'missing';
      });
    return () => { cancelled = true; };
  });

  $effect(() => {
    const el = canvas;
    const src = source;
    const st = style;
    const step = stage;
    const s = seed;
    if (!el || !src) return;
    scratch ??= el.ownerDocument.createElement('canvas');
    renderReveal(src, st, step, s, el, scratch);
  });
</script>

<div class="frame">
  <canvas
    bind:this={canvas}
    width={PICTURE_WIDTH}
    height={PICTURE_HEIGHT}
    aria-label={label}
    class:hidden={status !== 'ready'}
  ></canvas>
  {#if status === 'loading'}
    <div class="fallback" role="status">Loading picture…</div>
  {:else if status === 'missing'}
    <div class="fallback" role="status">Picture unavailable on this device.</div>
  {/if}
</div>

<style>
  .frame {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 3;
    border-radius: var(--r-lg);
    overflow: hidden;
    background: var(--bg-sunk);
    border: 2px solid var(--line-strong);
    box-shadow: var(--shadow);
  }
  canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  canvas.hidden {
    opacity: 0;
  }
  .fallback {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: var(--s-4);
    text-align: center;
    color: var(--text-dim);
    font-weight: 600;
  }
</style>
