import { fakeIdb } from './fakeIdb.test-helper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _cardPicsInMemory, _forgetCardPicMemory, _setCardPicBackend, CARD_PIC_H, CARD_PIC_MAX_CHARS, CARD_PIC_MAX_DECKS, CARD_PIC_W,
  cardPicCrop, cardPicFor, cardPicKey, clearCardPic, clearDeckPics, deckHasPics, ensureCardPicIndex, getCardPic, hasCardPic,
  isCardPicDataUrl, loadDeckPics, pruneCardPics, loadImageBlobFromUrl, memoryCardPicBackend, renameCardPic, setCardPic,
} from './cardPics.svelte';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQ';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

let mem: ReturnType<typeof memoryCardPicBackend>;
beforeEach(() => {
  mem = memoryCardPicBackend();
  _setCardPicBackend(mem);
});
afterEach(() => {
  _setCardPicBackend(null);
  vi.unstubAllGlobals();
});

describe('card picture keys and validation', () => {
  it('normalizes the word part of the key (trimmed, lowercased) and keeps the deck id', () => {
    expect(cardPicKey('movies', '  Jaws ')).toBe('forehead:movies:jaws');
    expect(cardPicKey('movies', 'JAWS')).toBe(cardPicKey('movies', 'jaws'));
    expect(cardPicKey('my-x-1', 'Star Wars: A New Hope')).toBe('forehead:my-x-1:star wars: a new hope');
  });

  it('accepts only bounded raster base64 data URLs', () => {
    expect(isCardPicDataUrl(PNG)).toBe(true);
    expect(isCardPicDataUrl(WEBP)).toBe(true);
    expect(isCardPicDataUrl(JPEG)).toBe(true);
    expect(isCardPicDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(false);
    expect(isCardPicDataUrl('https://example.com/pic.png')).toBe(false);
    expect(isCardPicDataUrl('data:image/png;base64,abc def')).toBe(false);
    expect(isCardPicDataUrl('')).toBe(false);
    expect(isCardPicDataUrl(42)).toBe(false);
    expect(isCardPicDataUrl('data:image/png;base64,' + 'A'.repeat(CARD_PIC_MAX_CHARS))).toBe(false);
  });
});

describe('card picture store', () => {
  it('sets, reads, renames and clears pictures per deck and word', async () => {
    expect(await setCardPic('movies', 'Jaws', 'https://evil.test/x.png')).toBe(false);
    expect(await setCardPic('', 'Jaws', PNG)).toBe(false);
    expect(hasCardPic('movies', 'Jaws')).toBe(false);
    expect(deckHasPics('movies')).toBe(false);

    expect(await setCardPic('movies', 'Jaws', PNG)).toBe(true);
    expect(hasCardPic('movies', ' jaws ')).toBe(true);
    expect(hasCardPic('food', 'Jaws')).toBe(false);
    expect(deckHasPics('movies')).toBe(true);
    expect(cardPicFor('movies', 'JAWS')).toBe(PNG);
    expect(mem.data.get('forehead:movies:jaws')).toBe(PNG);

    expect(await renameCardPic('movies', 'Jaws', 'Jaws 2')).toBe(true);
    expect(hasCardPic('movies', 'Jaws')).toBe(false);
    expect(cardPicFor('movies', 'Jaws 2')).toBe(PNG);
    expect([...mem.data.keys()]).toEqual(['forehead:movies:jaws 2']);

    await clearCardPic('movies', 'Jaws 2');
    expect(hasCardPic('movies', 'Jaws 2')).toBe(false);
    expect(deckHasPics('movies')).toBe(false);
    expect(cardPicFor('movies', 'Jaws 2')).toBeUndefined();
    expect(mem.data.size).toBe(0);
  });

  it('keeps the new word’s own picture on a rename and drops the old one', async () => {
    await setCardPic('movies', 'Alien', PNG);
    await setCardPic('movies', 'Aliens', WEBP);
    expect(await renameCardPic('movies', 'Alien', 'Aliens')).toBe(false);
    expect(hasCardPic('movies', 'Alien')).toBe(false);
    expect(cardPicFor('movies', 'Aliens')).toBe(WEBP);
    expect(await renameCardPic('movies', 'Nope', 'Other')).toBe(false);
    expect(await renameCardPic('movies', 'Aliens', ' ALIENS ')).toBe(false);
    expect(hasCardPic('movies', 'Aliens')).toBe(true);
  });

  it('clears every picture of one deck and leaves the others', async () => {
    await setCardPic('movies', 'Jaws', PNG);
    await setCardPic('movies', 'Up', WEBP);
    await setCardPic('food', 'Taco', JPEG);
    mem.data.set('forehead:movies:written elsewhere', PNG); // saved by another tab, missing from the index
    await clearDeckPics('movies');
    expect(deckHasPics('movies')).toBe(false);
    expect(hasCardPic('food', 'Taco')).toBe(true);
    expect([...mem.data.keys()]).toEqual(['forehead:food:taco']);
  });

  it('prunes pictures of words no longer in the deck', async () => {
    await setCardPic('movies', 'Jaws', PNG);
    await setCardPic('movies', 'Up', WEBP);
    await pruneCardPics('movies', ['jaws ', 'Heat']);
    expect(hasCardPic('movies', 'Jaws')).toBe(true);
    expect(hasCardPic('movies', 'Up')).toBe(false);
    expect([...mem.data.keys()]).toEqual(['forehead:movies:jaws']);
  });

  it('indexes keys on start without loading any picture bytes, then loads lazily per deck', async () => {
    mem.data.set(cardPicKey('movies', 'Jaws'), PNG);
    mem.data.set(cardPicKey('movies', 'Up'), WEBP);
    mem.data.set(cardPicKey('food', 'Taco'), JPEG);
    mem.data.set('unrelated', PNG);

    await ensureCardPicIndex();
    expect(deckHasPics('movies')).toBe(true);
    expect(hasCardPic('food', 'taco')).toBe(true);
    expect(hasCardPic('movies', 'Taco')).toBe(false);
    expect(mem.reads).toBe(0);
    expect(_cardPicsInMemory()).toBe(0);

    await loadDeckPics('movies');
    expect(mem.reads).toBe(2);
    expect(cardPicFor('movies', 'Jaws')).toBe(PNG);
    expect(cardPicFor('movies', 'Up')).toBe(WEBP);
    expect(_cardPicsInMemory()).toBe(2);

    await loadDeckPics('movies'); // already in memory: no second read
    await loadDeckPics('nothing-here'); // nothing indexed: storage is not read at all
    expect(mem.reads).toBe(2);
  });

  it('loads a single card on first read and caches it', async () => {
    mem.data.set(cardPicKey('food', 'Taco'), JPEG);
    await ensureCardPicIndex();
    expect(cardPicFor('food', 'Taco')).toBeUndefined(); // starts the load
    expect(await getCardPic('food', 'Taco')).toBe(JPEG);
    expect(cardPicFor('food', 'Taco')).toBe(JPEG);
    expect(mem.reads).toBe(1);
    expect(await getCardPic('food', 'Burrito')).toBeUndefined(); // not indexed: no read
    expect(mem.reads).toBe(1);
  });

  it('keeps only the most recently used decks in memory', async () => {
    for (let i = 0; i <= CARD_PIC_MAX_DECKS; i++) mem.data.set(cardPicKey(`d${i}`, 'Word'), PNG);
    await ensureCardPicIndex();
    for (let i = 0; i <= CARD_PIC_MAX_DECKS; i++) await loadDeckPics(`d${i}`);
    expect(_cardPicsInMemory()).toBe(CARD_PIC_MAX_DECKS);
    expect(cardPicFor(`d${CARD_PIC_MAX_DECKS}`, 'Word')).toBe(PNG);
    // The oldest deck was dropped from memory but is still indexed, and loads again on demand.
    expect(hasCardPic('d0', 'Word')).toBe(true);
    expect(await getCardPic('d0', 'Word')).toBe(PNG);
  });

  it('forgets loaded pictures on reload but keeps reading them from storage', async () => {
    await setCardPic('movies', 'Jaws', PNG);
    _forgetCardPicMemory();
    expect(_cardPicsInMemory()).toBe(0);
    expect(hasCardPic('movies', 'Jaws')).toBe(true);
    await loadDeckPics('movies');
    expect(cardPicFor('movies', 'Jaws')).toBe(PNG);
  });

  it('asks the browser to keep storage when a picture is saved', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist } });
    await setCardPic('movies', 'Jaws', PNG);
    expect(persist).toHaveBeenCalledOnce();
  });
});

describe('cardPicCrop', () => {
  it('takes the largest centred 4:3 box at zoom 1 and caps the output without upscaling', () => {
    expect(cardPicCrop(1600, 1600)).toMatchObject({ sx: 0, sy: 200, sw: 1600, sh: 1200, outW: CARD_PIC_W, outH: CARD_PIC_H });
    expect(cardPicCrop(2000, 600)).toMatchObject({ sx: 600, sy: 0, sw: 800, sh: 600, outW: 640, outH: 480 });
    expect(cardPicCrop(400, 300)).toMatchObject({ sx: 0, sy: 0, sw: 400, sh: 300, outW: 400, outH: 300 });
    expect(cardPicCrop(0, 100)).toBeNull();
  });

  it('zooms around the centre and keeps the box inside the picture when panned', () => {
    expect(cardPicCrop(1200, 900, 2)).toMatchObject({ sx: 300, sy: 225, sw: 600, sh: 450 });
    expect(cardPicCrop(1200, 900, 2, 0, 0)).toMatchObject({ sx: 0, sy: 0 });
    expect(cardPicCrop(1200, 900, 2, 5000, 5000)).toMatchObject({ sx: 600, sy: 450 });
    expect(cardPicCrop(1200, 900, 9)).toMatchObject({ sw: 400, sh: 300 }); // zoom stops at 3×
  });
});

describe('loadImageBlobFromUrl', () => {
  it('only fetches https links without credentials, referrer or cache', async () => {
    const fetch = vi.fn(async () => new Response(new Blob(['x'], { type: 'image/png' }), { headers: { 'content-type': 'image/png' } }));
    vi.stubGlobal('fetch', fetch);
    await expect(loadImageBlobFromUrl('http://example.com/a.png')).rejects.toThrow(/https/);
    await expect(loadImageBlobFromUrl('https://user:pass@example.com/a.png')).rejects.toThrow(/cannot be used/);
    await expect(loadImageBlobFromUrl('not a link')).rejects.toThrow(/link/);
    const blob = await loadImageBlobFromUrl(' https://example.com/a.png ');
    expect(blob.size).toBe(1);
    expect(fetch).toHaveBeenCalledWith('https://example.com/a.png', expect.objectContaining({
      mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: expect.any(AbortSignal),
    }));
  });

  it('explains blocked links and rejects non-pictures and SVG', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(loadImageBlobFromUrl('https://example.com/a.png')).rejects.toThrow(/Paste/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })));
    await expect(loadImageBlobFromUrl('https://example.com/page')).rejects.toThrow(/not a picture/);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } })));
    await expect(loadImageBlobFromUrl('https://example.com/pic.svg')).rejects.toThrow(/not supported/);
  });

  it('cancels an oversized streamed response body before exceeding the byte cap', async () => {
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
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { headers: { 'content-type': 'image/png' } })));
    await expect(loadImageBlobFromUrl('https://example.com/huge-stream.png')).rejects.toThrow(/too large/);
    expect(cancel).toHaveBeenCalledOnce();
    expect(pulls).toBeLessThanOrEqual(7);
  });
});

describe('card picture IndexedDB recovery', () => {
  it.each(['onerror', 'onblocked'] as const)('retries the full deck load after open %s', async (failure) => {
    const db = fakeIdb();
    _setCardPicBackend(null);
    db.fault.open = failure;
    db.data('pics').set('forehead:movies:jaws', PNG);
    await loadDeckPics('movies');
    expect(_cardPicsInMemory()).toBe(0);
    await loadDeckPics('movies');
    expect(_cardPicsInMemory()).toBe(1);
    expect(cardPicFor('movies', 'Jaws')).toBe(PNG);
    expect(db.open).toHaveBeenCalledTimes(2);
  });

  it('does not mark a deck loaded after a failed cursor read', async () => {
    const db = fakeIdb();
    _setCardPicBackend(null);
    db.data('pics').set('forehead:movies:jaws', PNG);
    await ensureCardPicIndex();
    db.fault.read = true;
    await loadDeckPics('movies');
    expect(_cardPicsInMemory()).toBe(0);
    await loadDeckPics('movies');
    expect(_cardPicsInMemory()).toBe(1);
  });

  it.each([
    ['request', { name: 'QuotaExceededError' }],
    ['transaction', { name: 'NS_ERROR_DOM_QUOTA_REACHED' }],
    ['throw', { code: 22 }],
  ] as const)('reports quota from a %s failure without indexing a failed write', async (source, error) => {
    const db = fakeIdb();
    _setCardPicBackend(null);
    db.fault.write = { source, error };
    const report = vi.fn();
    expect(await setCardPic('movies', 'Jaws', PNG, report)).toBe(false);
    expect(report).toHaveBeenCalledExactlyOnceWith('There is no room left on this device to save this picture.');
    expect(hasCardPic('movies', 'Jaws')).toBe(false);
    expect(db.data('pics').size).toBe(0);
    db.connections[0].onclose?.();
    expect(await setCardPic('movies', 'Jaws', PNG)).toBe(true);
    expect(db.open).toHaveBeenCalledTimes(2);
    expect(hasCardPic('movies', 'Jaws')).toBe(true);
  });
});
