// Compact thumbnail downscaling and validation for sharing My Photos boards peer-to-peer
// between two linked phones over DuetRoom. Photos never touch any server.
import { isPhotoDataUrl } from '../../lib/pictures/albums.svelte';

/** Square thumbnail size sent over P2P (compact, crisp on a phone grid). */
export const SYNC_PHOTO_PX = 160;
/** Max base64 data URL length per synced tile (~30 KB decoded). */
export const SYNC_PHOTO_MAX_CHARS = 40_000;
/** Max characters for a synced face label. */
export const SYNC_NAME_MAX = 40;

export interface SyncPhotoTile {
  i: number;
  id: string;
  name: string;
  dataUrl: string;
}

/** True when `value` is a safe, compact raster data URL suitable for peer-to-peer sync. */
export function isSyncPhotoUrl(value: unknown): value is string {
  return isPhotoDataUrl(value) && value.length <= SYNC_PHOTO_MAX_CHARS;
}

/** Validates an incoming peer photo message strictly before rendering it. */
export function parseSyncPhotoTile(raw: unknown, maxTotal: number): SyncPhotoTile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.i !== 'number' || !Number.isInteger(r.i) || r.i < 0 || r.i >= maxTotal) return null;
  if (typeof r.id !== 'string' || !r.id || r.id.length > 64) return null;
  if (typeof r.name !== 'string' || !r.name.trim()) return null;
  if (!isSyncPhotoUrl(r.dataUrl)) return null;
  return {
    i: r.i,
    id: r.id,
    name: r.name.trim().slice(0, SYNC_NAME_MAX),
    dataUrl: r.dataUrl,
  };
}

/** Downscales a local album photo data URL to a compact square thumbnail for direct P2P transfer. */
export async function shrinkPhotoForSync(dataUrl: string): Promise<string | null> {
  if (!isPhotoDataUrl(dataUrl)) return null;
  if (typeof document === 'undefined') return isSyncPhotoUrl(dataUrl) ? dataUrl : null;

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => resolve(null);
    el.src = dataUrl;
  });
  if (!img || !(img.naturalWidth > 0 && img.naturalHeight > 0)) {
    return isSyncPhotoUrl(dataUrl) ? dataUrl : null;
  }

  const size = Math.min(img.naturalWidth, img.naturalHeight);
  const sx = Math.floor((img.naturalWidth - size) / 2);
  const sy = Math.floor((img.naturalHeight - size) / 2);
  const out = Math.min(SYNC_PHOTO_PX, size);

  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) return isSyncPhotoUrl(dataUrl) ? dataUrl : null;

  ctx.drawImage(img, sx, sy, size, size, 0, 0, out, out);

  const candidates = [
    canvas.toDataURL('image/webp', 0.72),
    canvas.toDataURL('image/jpeg', 0.72),
    canvas.toDataURL('image/jpeg', 0.55),
  ];
  for (const c of candidates) {
    if (isSyncPhotoUrl(c)) return c;
  }
  return null;
}
