// Client-side square thumbnail resizing and validation for pack pictures.
// Pictures stay local in IndexedDB and are never sent to the Community library.

/** Maximum width and height (CSS/device px) of a stored pack thumbnail. */
export const THUMB_PX = 256;
/** Maximum raw upload size accepted from the device picker (20 MB). */
export const THUMB_MAX_INPUT_BYTES = 20 * 1024 * 1024;
/** Maximum length of a stored base64 data URL (~120 KB decoded). */
export const THUMB_MAX_DATA_CHARS = 160_000;

const DATA_URL_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;

/** Center-cropped square source box and downscaled output edge (never upscales). */
export function squareCrop(width: number, height: number): { sx: number; sy: number; size: number; out: number } | null {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null;
  const size = Math.min(width, height);
  return {
    sx: Math.floor((width - size) / 2),
    sy: Math.floor((height - size) / 2),
    size,
    out: Math.min(THUMB_PX, Math.round(size)),
  };
}

/** True when `value` is a safe, bounded raster image data URL suitable for a pack thumbnail. */
export function isThumbDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= THUMB_MAX_DATA_CHARS && DATA_URL_RE.test(value);
}

async function decodeImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Fall through to <img> decoding for formats createImageBitmap doesn't handle.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/** Reads an image file from the device, center-crops to a square <= 256 px, and returns a data URL. */
export async function readThumbFile(file: Blob): Promise<string> {
  if (file.size <= 0) throw new Error('That file is empty.');
  if (file.size > THUMB_MAX_INPUT_BYTES) throw new Error('That picture is too large (20 MB max).');
  if (file.type && !file.type.startsWith('image/')) throw new Error('Please choose a picture file.');

  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw new Error('That file could not be read as a picture.');
  }

  try {
    const crop = squareCrop(decoded.width, decoded.height);
    if (!crop) throw new Error('That picture has an invalid size.');
    const canvas = document.createElement('canvas');
    canvas.width = crop.out;
    canvas.height = crop.out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser could not resize the picture.');
    ctx.drawImage(decoded.source, crop.sx, crop.sy, crop.size, crop.size, 0, 0, crop.out, crop.out);

    const webp = canvas.toDataURL('image/webp', 0.82);
    const out = webp.startsWith('data:image/webp;') && isThumbDataUrl(webp)
      ? webp
      : canvas.toDataURL('image/jpeg', 0.82);
    if (!isThumbDataUrl(out)) {
      const smaller = canvas.toDataURL('image/jpeg', 0.6);
      if (!isThumbDataUrl(smaller)) throw new Error('That picture could not be compressed small enough.');
      return smaller;
    }
    return out;
  } finally {
    decoded.close();
  }
}
