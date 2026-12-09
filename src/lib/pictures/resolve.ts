// Resolves any PictureRef into an offscreen 512×384 HTMLCanvasElement for renderReveal().
// Photos are decoded off-DOM and cover-drawn into a detached canvas so the sharp image never
// enters the DOM tree and any image metadata is stripped.
import { paint } from '../ink';
import { isPhotoDataUrl } from './albums.svelte';
import { drawBuiltin } from './builtin';
import { PICTURE_HEIGHT, PICTURE_WIDTH, type PictureRef } from './types';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const MAX_IMAGE_DIM = 4096;

async function decodeDataUrl(dataUrl: string): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void } | null> {
  // Decode off-DOM via Image (never appended to document) or createImageBitmap.
  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = dataUrl;
  });
  if (
    !img ||
    !(
      img.naturalWidth > 0 &&
      img.naturalHeight > 0 &&
      img.naturalWidth <= MAX_IMAGE_DIM &&
      img.naturalHeight <= MAX_IMAGE_DIM
    )
  ) {
    return null;
  }
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(img);
      if (!(bmp.width > 0 && bmp.height > 0 && bmp.width <= MAX_IMAGE_DIM && bmp.height <= MAX_IMAGE_DIM)) {
        bmp.close();
        return null;
      }
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Fall back to the detached Image element.
    }
  }
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
}

/** Cover-crop box for drawing a `sw × sh` image to fill a `dw × dh` canvas cleanly. */
export function coverCrop(sw: number, sh: number, dw: number, dh: number) {
  const srcRatio = sw / sh;
  const dstRatio = dw / dh;
  if (srcRatio > dstRatio) {
    const cw = sh * dstRatio;
    return { sx: (sw - cw) / 2, sy: 0, sw: cw, sh };
  }
  const ch = sw / dstRatio;
  return { sx: 0, sy: (sh - ch) / 2, sw, sh: ch };
}

export async function resolvePicture(
  ref: PictureRef,
  getPhoto: (albumId: string, itemId: string) => Promise<string | null>,
): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined') return null;

  if (ref.kind === 'builtin') {
    const canvas = makeCanvas(PICTURE_WIDTH, PICTURE_HEIGHT);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return drawBuiltin(ref.id, ctx, PICTURE_WIDTH, PICTURE_HEIGHT) ? canvas : null;
  }

  if (ref.kind === 'ink') {
    const canvas = makeCanvas(PICTURE_WIDTH, PICTURE_HEIGHT);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const paper = (typeof getComputedStyle === 'function'
      ? getComputedStyle(document.documentElement).getPropertyValue('--ink-paper').trim()
      : '') || '#faf8f4';
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);
    const sq = makeCanvas(PICTURE_HEIGHT, PICTURE_HEIGHT);
    paint(sq, ref.drawing, PICTURE_HEIGHT);
    const offsetX = Math.round((PICTURE_WIDTH - PICTURE_HEIGHT) / 2);
    ctx.drawImage(sq, offsetX, 0, PICTURE_HEIGHT, PICTURE_HEIGHT);
    return canvas;
  }

  if (ref.kind === 'photo') {
    const dataUrl = await getPhoto(ref.albumId, ref.itemId);
    if (!isPhotoDataUrl(dataUrl)) return null;
    const decoded = await decodeDataUrl(dataUrl);
    if (!decoded) return null;
    try {
      const canvas = makeCanvas(PICTURE_WIDTH, PICTURE_HEIGHT);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      const crop = coverCrop(decoded.width, decoded.height, PICTURE_WIDTH, PICTURE_HEIGHT);
      ctx.drawImage(decoded.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);
      return canvas;
    } finally {
      decoded.close();
    }
  }

  return null;
}
