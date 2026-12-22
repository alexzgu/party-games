import { fakeIdb } from './fakeIdb.test-helper';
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
  it('keeps the editable design across a reload and allows replacing it with a photo and clearing it', async () => {
    const db = fakeIdb();
    vi.resetModules();
    const first = await import('./packThumbs.svelte');
    const design = { palette: 'ocean', pattern: 'waves', emojis: ['🏄🏿‍♀️', '🌊', '🇦🇺'] } as const;
    const draft = { ...design, emojis: [...design.emojis], title: 'local only' };
    expect(await first.setThumb('forehead', 'surf', draft)).toBe(true);
    draft.emojis.pop();
    expect(db.data('thumbs').get('forehead:surf')).toEqual(design);
    vi.resetModules();
    const next = await import('./packThumbs.svelte');
    await next.ensureThumbs();
    expect(next.thumbFor('forehead', 'surf')).toEqual(design);
    expect(await next.setThumb('forehead', 'surf', SAMPLE_PNG)).toBe(true);
    expect(next.thumbFor('forehead', 'surf')).toBe(SAMPLE_PNG);
    await next.clearThumb('forehead', 'surf');
    expect(next.thumbFor('forehead', 'surf')).toBeUndefined();
  });

  it('rejects malformed designs on both write and read without losing legacy images', async () => {
    const db = fakeIdb();
    const bad = [
      { palette: 'url(x)' }, { pattern: 'unknown' }, { emojis: [] }, { emojis: ['x'] },
      { emojis: ['🎉🎉'] }, { emojis: ['🎉', '🎉', '🎉', '🎉'] }, { emojis: [null] },
    ].map(fields => ({ palette: 'gold', pattern: 'glow', emojis: ['🎈'], ...fields }));
    bad.forEach((value, i) => db.data('thumbs').set('dial:' + i, value));
    db.data('thumbs').set('dial:old', SAMPLE_PNG);
    vi.resetModules();
    const { ensureThumbs, thumbFor, setThumb } = await import('./packThumbs.svelte');
    await ensureThumbs();
    for (const [i, value] of bad.entries()) {
      expect(thumbFor('dial', String(i))).toBeUndefined();
      expect(await setThumb('dial', 'old', value as Parameters<typeof setThumb>[2])).toBe(false);
    }
    expect(thumbFor('dial', 'old')).toBe(SAMPLE_PNG);
  });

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

describe('thumbnail IndexedDB recovery', () => {
  it.each(['onerror', 'onblocked', 'throw'] as const)('does not cache a failed write after open %s', async (failure) => {
    const db = fakeIdb();
    db.fault.open = failure;
    vi.resetModules();
    const { setThumb, thumbFor } = await import('./packThumbs.svelte');
    expect(await setThumb('dial', 'custom', SAMPLE_PNG)).toBe(false);
    expect(thumbFor('dial', 'custom')).toBeUndefined();
    expect(await setThumb('dial', 'custom', SAMPLE_PNG)).toBe(true);
    expect(db.open).toHaveBeenCalledTimes(2);
    expect(db.data('thumbs').get('dial:custom')).toBe(SAMPLE_PNG);
    if (failure === 'onblocked') expect(db.connections[0].close).toHaveBeenCalledOnce();
  });

  it('retries cursor reads and reopens on close', async () => {
    const db = fakeIdb();
    db.data('thumbs').set('dial:custom', SAMPLE_PNG);
    db.fault.read = true;
    vi.resetModules();
    const { ensureThumbs, setThumb, thumbFor } = await import('./packThumbs.svelte');
    await ensureThumbs();
    expect(thumbFor('dial', 'custom')).toBeUndefined();
    await ensureThumbs();
    expect(thumbFor('dial', 'custom')).toBe(SAMPLE_PNG);
    db.connections[0].onclose?.();
    expect(await setThumb('dial', 'other', SAMPLE_PNG)).toBe(true);
    expect(db.open).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['request', { name: 'NS_ERROR_DOM_QUOTA_REACHED' }, true],
    ['transaction', { name: 'QuotaExceededError' }, true],
    ['throw', { code: 22 }, true],
    ['request', { name: 'UnknownError' }, false],
  ] as const)('does not replace a saved thumbnail on %s write failure (%j)', async (source, error, quota) => {
    const db = fakeIdb();
    vi.resetModules();
    const { setThumb, thumbFor } = await import('./packThumbs.svelte');
    expect(await setThumb('dial', 'custom', SAMPLE_PNG)).toBe(true);
    db.fault.write = { source, error };
    const report = vi.fn();
    expect(await setThumb('dial', 'custom', 'data:image/png;base64,AAAA', report)).toBe(false);
    expect(thumbFor('dial', 'custom')).toBe(SAMPLE_PNG);
    expect(db.data('thumbs').get('dial:custom')).toBe(SAMPLE_PNG);
    expect(report.mock.calls).toEqual(quota ? [['There is no room left on this device to save this picture.']] : []);
  });
});
