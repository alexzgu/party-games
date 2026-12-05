import { afterEach, describe, expect, it, vi } from 'vitest';
import { isThumbDataUrl, squareCrop, THUMB_MAX_DATA_CHARS, THUMB_PX } from './thumbResize';

const SAMPLE_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

afterEach(() => vi.unstubAllGlobals());

describe('thumbResize helpers', () => {
  it('center-crops rectangular pictures to a square and caps output at THUMB_PX without upscaling', () => {
    expect(squareCrop(1200, 800)).toEqual({ sx: 200, sy: 0, size: 800, out: THUMB_PX });
    expect(squareCrop(600, 1000)).toEqual({ sx: 0, sy: 200, size: 600, out: THUMB_PX });
    expect(squareCrop(120, 80)).toEqual({ sx: 20, sy: 0, size: 80, out: 80 });
    expect(squareCrop(0, 100)).toBeNull();
    expect(squareCrop(-10, 10)).toBeNull();
  });

  it('validates thumbnail data URLs strictly (raster base64 only, bounded length)', () => {
    expect(isThumbDataUrl(SAMPLE_PNG)).toBe(true);
    expect(isThumbDataUrl('data:image/webp;base64,UklGRh4AAABXRUJQ')).toBe(true);
    expect(isThumbDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true);
    expect(isThumbDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(false);
    expect(isThumbDataUrl('https://example.com/pic.png')).toBe(false);
    expect(isThumbDataUrl('')).toBe(false);
    expect(isThumbDataUrl('data:image/png;base64,' + 'A'.repeat(THUMB_MAX_DATA_CHARS))).toBe(false);
  });
});

describe('packThumbs store', () => {
  it('stores, reads, and clears validated thumbnails per game and pack id without IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.resetModules();
    const { clearThumb, setThumb, thumbFor } = await import('./packThumbs.svelte');

    expect(thumbFor('forehead', 'movies')).toBeUndefined();
    expect(await setThumb('forehead', 'movies', 'https://evil.test/x.png')).toBe(false);
    expect(thumbFor('forehead', 'movies')).toBeUndefined();

    expect(await setThumb('forehead', 'movies', SAMPLE_PNG)).toBe(true);
    expect(thumbFor('forehead', 'movies')).toBe(SAMPLE_PNG);
    expect(thumbFor('dial', 'movies')).toBeUndefined();

    await clearThumb('forehead', 'movies');
    expect(thumbFor('forehead', 'movies')).toBeUndefined();
  });
});
