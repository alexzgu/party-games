import { afterEach, describe, expect, it, vi } from 'vitest';
import { readThumbFile, readThumbUrl, squareCrop, THUMB_MAX_DATA_CHARS, THUMB_MAX_INPUT_BYTES, THUMB_PX, THUMB_URL_BLOCKED } from './thumbResize';

afterEach(() => vi.unstubAllGlobals());

describe('thumbnail size', () => {
  it('stores sharper 384 px squares with room for their data URLs', () => {
    expect(THUMB_PX).toBe(384);
    expect(THUMB_MAX_DATA_CHARS).toBe(260_000);
  });

  it('center-crops to a 384 px square and never upscales', () => {
    expect(squareCrop(4000, 3000)).toEqual({ sx: 500, sy: 0, size: 3000, out: 384 });
    expect(squareCrop(384, 1000)).toEqual({ sx: 0, sy: 308, size: 384, out: 384 });
    expect(squareCrop(300, 500)).toEqual({ sx: 0, sy: 100, size: 300, out: 300 });
    expect(squareCrop(385, 385)).toEqual({ sx: 0, sy: 0, size: 385, out: 384 });
  });
});

describe('readThumbUrl', () => {
  it('rejects anything but a full https:// link without credentials before fetching', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(readThumbUrl('http://example.com/a.png')).rejects.toThrow('Only https://');
    await expect(readThumbUrl('javascript:alert(1)')).rejects.toThrow('Only https://');
    await expect(readThumbUrl('data:image/png;base64,AAAA')).rejects.toThrow('Only https://');
    await expect(readThumbUrl('file:///etc/passwd')).rejects.toThrow('Only https://');
    await expect(readThumbUrl('https://user:pass@example.com/a.png')).rejects.toThrow('cannot be used');
    await expect(readThumbUrl('https://user@example.com/a.png')).rejects.toThrow('cannot be used');
    await expect(readThumbUrl('example.com/a.png')).rejects.toThrow('https://');
    await expect(readThumbUrl('')).rejects.toThrow('https://');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fetches without credentials, referrer or cache, and with an abort signal', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response('nope', { status: 404 }));
    vi.stubGlobal('fetch', fetcher);
    await expect(readThumbUrl('  https://example.com/a.png ')).rejects.toThrow('did not return a picture');
    expect(fetcher).toHaveBeenCalledWith('https://example.com/a.png', expect.objectContaining({
      mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: expect.any(AbortSignal),
    }));
  });

  it('explains a CORS or network block in friendly words', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(readThumbUrl('https://example.com/a.png')).rejects.toThrow(THUMB_URL_BLOCKED);
    expect(THUMB_URL_BLOCKED).toBe('That site blocks direct links — copy the image and tap Paste instead.');
  });

  it('refuses links that are not pictures, missing content-type, SVG, or too large', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { headers: { 'content-type': 'text/html' } })));
    await expect(readThumbUrl('https://example.com/page')).rejects.toThrow('not a picture');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('raw bytes')));
    await expect(readThumbUrl('https://example.com/no-type')).rejects.toThrow('not a picture');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml; charset=utf-8' } })));
    await expect(readThumbUrl('https://example.com/pic.svg')).rejects.toThrow('not supported');

    await expect(readThumbFile(new Blob(['<svg/>'], { type: 'image/svg+xml' }))).rejects.toThrow('not supported');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', {
      headers: { 'content-type': 'image/png', 'content-length': String(THUMB_MAX_INPUT_BYTES + 1) },
    })));
    await expect(readThumbUrl('https://example.com/huge.png')).rejects.toThrow('too large');
  });

  it('cancels an oversized streamed body without buffering past the limit', async () => {
    const cancel = vi.fn();
    let pulls = 0;
    const chunk = new Uint8Array(4 * 1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        pulls++;
        ctrl.enqueue(chunk);
      },
      cancel,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, { headers: { 'content-type': 'image/png' } })));
    await expect(readThumbUrl('https://example.com/stream.png')).rejects.toThrow('too large');
    expect(cancel).toHaveBeenCalledOnce();
    expect(pulls).toBeLessThanOrEqual(7);
  });

  it('hands the downloaded picture to the local resizer, never keeping the link', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array(0), { headers: { 'content-type': 'image/png' } })));
    // An empty body reaches readThumbFile, which checks it before decoding.
    await expect(readThumbUrl('https://example.com/empty.png')).rejects.toThrow('That file is empty.');
  });
});
