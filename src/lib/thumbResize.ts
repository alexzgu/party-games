// Client-side square thumbnail resizing and validation for pack pictures.
// Pictures stay local in IndexedDB and are never sent to the Community library.

/** Maximum width and height (CSS/device px) of a stored pack thumbnail. */
export const THUMB_PX = 384;
/** Maximum raw upload size accepted from the device picker (20 MB). */
export const THUMB_MAX_INPUT_BYTES = 20 * 1024 * 1024;
/** Maximum length of a stored base64 data URL (~195 KB decoded); older 256 px pictures stay valid. */
export const THUMB_MAX_DATA_CHARS = 260_000;
/** Timeout for remote picture downloads (15 seconds). */
export const IMAGE_FETCH_TIMEOUT_MS = 15_000;
export const SVG_UNSUPPORTED = 'That kind of picture is not supported. Try a photo (JPEG, PNG or WebP).';

const DATA_URL_RE = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/;

/** True when a MIME type is SVG. */
export const isSvgType = (type: string): boolean => type.split(';')[0].trim().toLowerCase() === 'image/svg+xml';

/** True when a Blob/File is an SVG (by MIME type or filename). */
export function isSvgBlob(blob: Blob): boolean {
  if (blob.type && isSvgType(blob.type)) return true;
  const name = 'name' in blob && typeof (blob as { name?: unknown }).name === 'string' ? (blob as { name: string }).name : '';
  return /\.svgz?$/i.test(name);
}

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

/** Reads an image file from the device, center-crops to a square <= THUMB_PX, and returns a data URL. */
export async function readThumbFile(file: Blob): Promise<string> {
  if (file.size <= 0) throw new Error('That file is empty.');
  if (file.size > THUMB_MAX_INPUT_BYTES) throw new Error('That picture is too large (20 MB max).');
  if (isSvgBlob(file)) throw new Error(SVG_UNSUPPORTED);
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

/** Shown when a site refuses to hand its picture to another page (CORS) or the network fails. */
export const THUMB_URL_BLOCKED = 'That site blocks direct links — copy the image and tap Paste instead.';

async function readLimitedBlob(
  res: Response,
  type: string,
  maxBytes: number,
  signal: AbortSignal,
  blockedMessage: string,
): Promise<Blob> {
  if (!res.body) {
    let blob: Blob;
    try {
      blob = await res.blob();
    } catch {
      throw new Error(signal.aborted ? 'That picture took too long to load.' : blockedMessage);
    }
    if (blob.size > maxBytes) throw new Error('That picture is too large (20 MB max).');
    return blob.type ? blob : new Blob([blob], { type });
  }
  const reader = res.body.getReader();
  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    for (;;) {
      let next: ReadableStreamReadResult<Uint8Array>;
      try {
        next = await reader.read();
      } catch {
        throw new Error(signal.aborted ? 'That picture took too long to load.' : blockedMessage);
      }
      if (signal.aborted) throw new Error('That picture took too long to load.');
      if (next.done) break;
      const chunk = next.value;
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('That picture is too large (20 MB max).');
      }
      chunks.push(chunk.slice());
    }
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock();
  }
  return new Blob(chunks, { type });
}

/**
 * Downloads a raster image from a validated `https://` URL with a 15-second timeout and a
 * streaming byte cap so slow or oversized bodies are cancelled before filling memory.
 */
export async function fetchImageBlob(
  url: URL,
  messages: { blocked: string; http: (status: number) => string; notImage: string; empty: string },
): Promise<Blob> {
  if (url.protocol !== 'https:') throw new Error('Only https:// picture links work.');
  if (url.username || url.password) throw new Error('That link cannot be used.');

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), IMAGE_FETCH_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(url.href, {
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        signal: ctl.signal,
      });
    } catch {
      throw new Error(ctl.signal.aborted ? 'That picture took too long to load.' : messages.blocked);
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new Error(messages.http(res.status));
    }
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!type.startsWith('image/')) {
      await res.body?.cancel().catch(() => {});
      throw new Error(messages.notImage);
    }
    if (isSvgType(type)) {
      await res.body?.cancel().catch(() => {});
      throw new Error(SVG_UNSUPPORTED);
    }
    const declared = Number(res.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > THUMB_MAX_INPUT_BYTES) {
      await res.body?.cancel().catch(() => {});
      throw new Error('That picture is too large (20 MB max).');
    }
    const blob = await readLimitedBlob(res, type, THUMB_MAX_INPUT_BYTES, ctl.signal, messages.blocked);
    if (blob.size <= 0) throw new Error(messages.empty);
    return blob;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Downloads a picture from an https:// link and runs it through `readThumbFile`, so only the
 * resized local copy is ever stored (never the remote address). Best effort: most sites block
 * other pages from reading their pictures, which ends in `THUMB_URL_BLOCKED`.
 */
export async function readThumbUrl(rawUrl: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('Paste a full link starting with https://');
  }
  const blob = await fetchImageBlob(url, {
    blocked: THUMB_URL_BLOCKED,
    http: () => 'That link did not return a picture.',
    notImage: 'That link is not a picture.',
    empty: 'That file is empty.',
  });
  return readThumbFile(blob);
}
