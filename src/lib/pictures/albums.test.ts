import { fakeIdb } from '../fakeIdb.test-helper';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  _setAlbumBackend,
  albums,
  isPhotoDataUrl,
  memoryAlbumBackend,
  PHOTO_MAX_CHARS,
  photoKey,
} from './albums.svelte';
import { coverCrop, resolvePicture } from './resolve';

const VALID_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const VALID_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQg=';
const VALID_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let backend: ReturnType<typeof memoryAlbumBackend>;

beforeEach(() => {
  backend = memoryAlbumBackend();
  _setAlbumBackend(backend);
});

afterEach(() => {
  _setAlbumBackend(null);
  vi.unstubAllGlobals();
});

describe('local photo albums store', () => {
  it('supports album and item CRUD and keeps list reactive', async () => {
    expect(await albums.load()).toEqual([]);

    const created = await albums.create('  Summer   Trip  ');
    expect(created).not.toBeNull();
    expect(created!.name).toBe('Summer Trip');
    expect(albums.list).toHaveLength(1);

    expect(await albums.rename(created!.id, 'Road Trip 2026')).toBe(true);
    expect(albums.list[0].name).toBe('Road Trip 2026');
    expect(await albums.rename(created!.id, '   ')).toBe(false);

    const item = await albums.addItem(created!.id, {
      answer: 'Golden Gate Bridge',
      also: ['SF Bridge', '  Golden Gate  ', 'SF Bridge'],
      hint: 'California',
      dataUrl: VALID_WEBP,
    });
    expect(item).not.toBeNull();
    expect(item!.answer).toBe('Golden Gate Bridge');
    expect(item!.also).toEqual(['SF Bridge', 'Golden Gate']);
    expect(item!.hint).toBe('California');
    expect(albums.list[0].items).toHaveLength(1);
    expect(await albums.getPhoto(created!.id, item!.id)).toBe(VALID_WEBP);

    // Reload from same backend verifies persistence.
    albums._reset(backend);
    await albums.load();
    expect(albums.list).toHaveLength(1);
    expect(albums.list[0].items).toHaveLength(1);
    expect(await albums.getPhoto(created!.id, item!.id)).toBe(VALID_WEBP);
  });

  it('strictly validates raster data URLs on both write and read', async () => {
    expect(isPhotoDataUrl(VALID_WEBP)).toBe(true);
    expect(isPhotoDataUrl(VALID_JPEG)).toBe(true);
    expect(isPhotoDataUrl(VALID_PNG)).toBe(true);

    const badUrls = [
      '',
      'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'javascript:alert(1)',
      'https://example.com/photo.jpg',
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
      'data:image/png;base64,not valid!@#',
      `data:image/jpeg;base64,${'A'.repeat(PHOTO_MAX_CHARS)}`,
    ];
    for (const url of badUrls) expect(isPhotoDataUrl(url), url.slice(0, 40)).toBe(false);

    const alb = (await albums.create('Validation'))!;
    for (const url of badUrls) {
      expect(await albums.addItem(alb.id, { answer: 'Test', dataUrl: url })).toBeNull();
    }
    expect(albums.list[0].items).toEqual([]);
    expect(backend.photos.size).toBe(0);

    // Corrupted / tampered data stored directly in backend is rejected on read too.
    const good = (await albums.addItem(alb.id, { answer: 'Legit', dataUrl: VALID_PNG }))!;
    backend.photos.set(photoKey(alb.id, good.id), 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
    expect(await albums.getPhoto(alb.id, good.id)).toBeNull();

    backend.photos.set(photoKey(alb.id, good.id), `data:image/webp;base64,${'A'.repeat(PHOTO_MAX_CHARS)}`);
    expect(await albums.getPhoto(alb.id, good.id)).toBeNull();
  });

  it('cleans up photo blobs on item delete and orphan blobs on album delete', async () => {
    const a1 = (await albums.create('Album 1'))!;
    const a2 = (await albums.create('Album 2'))!;
    const p1 = (await albums.addItem(a1.id, { answer: 'One', dataUrl: VALID_WEBP }))!;
    const p2 = (await albums.addItem(a1.id, { answer: 'Two', dataUrl: VALID_JPEG }))!;
    const p3 = (await albums.addItem(a2.id, { answer: 'Three', dataUrl: VALID_PNG }))!;

    // Inject an orphan blob under a1's prefix.
    backend.photos.set(photoKey(a1.id, 'orphan-xyz'), VALID_WEBP);
    expect(backend.photos.size).toBe(4);

    // Removing one item deletes its blob immediately.
    expect(await albums.removeItem(a1.id, p1.id)).toBe(true);
    expect(backend.photos.has(photoKey(a1.id, p1.id))).toBe(false);
    expect(backend.photos.has(photoKey(a1.id, p2.id))).toBe(true);
    expect(albums.list.find((a) => a.id === a1.id)!.items.map((i) => i.id)).toEqual([p2.id]);

    // Removing the album deletes all remaining blobs + orphan blobs for a1, leaving a2 intact.
    expect(await albums.remove(a1.id)).toBe(true);
    expect(backend.photos.has(photoKey(a1.id, p2.id))).toBe(false);
    expect(backend.photos.has(photoKey(a1.id, 'orphan-xyz'))).toBe(false);
    expect(backend.photos.has(photoKey(a2.id, p3.id))).toBe(true);
    expect(albums.list.map((a) => a.id)).toEqual([a2.id]);
  });

  it('keeps both items on concurrent addItem and never loses updates', async () => {
    const alb = (await albums.create('Concurrent'))!;
    const [first, second] = await Promise.all([
      albums.addItem(alb.id, { answer: 'First', dataUrl: VALID_WEBP }),
      albums.addItem(alb.id, { answer: 'Second', dataUrl: VALID_JPEG }),
    ]);
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    const answers = albums.list.find((a) => a.id === alb.id)!.items.map((i) => i.answer);
    expect(answers).toEqual(['First', 'Second']);
    expect(backend.albums.get(alb.id)!.items.map((i) => i.answer)).toEqual(['First', 'Second']);
    expect(backend.photos.has(photoKey(alb.id, first!.id))).toBe(true);
    expect(backend.photos.has(photoKey(alb.id, second!.id))).toBe(true);
  });

  it('aborts addItem and rename cleanly if the album was deleted in storage', async () => {
    const alb = (await albums.create('Ghost'))!;
    backend.albums.delete(alb.id);

    expect(await albums.addItem(alb.id, { answer: 'Orphan', dataUrl: VALID_PNG })).toBeNull();
    expect(backend.photos.size).toBe(0);
    expect(backend.albums.has(alb.id)).toBe(false);

    expect(await albums.rename(alb.id, 'Resurrected')).toBe(false);
    expect(backend.albums.has(alb.id)).toBe(false);
  });

  it('propagates delete failures and leaves in-memory list intact', async () => {
    const alb = (await albums.create('Keep Me'))!;
    const item = (await albums.addItem(alb.id, { answer: 'Sunset', dataUrl: VALID_WEBP }))!;

    const origRemoveItem = backend.removeItem;
    backend.removeItem = async () => null;
    expect(await albums.removeItem(alb.id, item.id)).toBe(false);
    expect(albums.list.find((a) => a.id === alb.id)!.items.map((i) => i.id)).toEqual([item.id]);
    backend.removeItem = origRemoveItem;

    const origRemoveAlbum = backend.removeAlbum;
    backend.removeAlbum = async () => false;
    expect(await albums.remove(alb.id)).toBe(false);
    expect(albums.list.map((a) => a.id)).toEqual([alb.id]);

    backend.removeAlbum = async () => { throw new Error('Quota / IDB failure'); };
    expect(await albums.remove(alb.id)).toBe(false);
    expect(albums.list.map((a) => a.id)).toEqual([alb.id]);
    backend.removeAlbum = origRemoveAlbum;
  });

  it('rejects oversized decoded photo dimensions above 4096px', async () => {
    const createBitmap = vi.fn();
    vi.stubGlobal('createImageBitmap', createBitmap);
    vi.stubGlobal('document', { createElement: vi.fn() });
    class HugeImage {
      naturalWidth = 5000;
      naturalHeight = 3000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', HugeImage);

    const resolved = await resolvePicture(
      { kind: 'photo', albumId: 'a1', itemId: 'p1' },
      async () => VALID_PNG,
    );
    expect(resolved).toBeNull();
    expect(createBitmap).not.toHaveBeenCalled();
  });

  it('projects toItems() with photo refs only and zero raw data: bytes', async () => {
    const alb = (await albums.create('Pets'))!;
    const item = (await albums.addItem(alb.id, {
      answer: 'Corgi',
      also: ['Pembroke Corgi'],
      hint: 'Dog breed',
      dataUrl: VALID_JPEG,
    }))!;

    const projected = albums.toItems(alb.id);
    expect(projected).toEqual([
      {
        id: `${alb.id}:${item.id}`,
        answer: 'Corgi',
        also: ['Pembroke Corgi'],
        hint: 'Dog breed',
        ref: { kind: 'photo', albumId: alb.id, itemId: item.id },
      },
    ]);
    const serialized = JSON.stringify(projected);
    expect(serialized).not.toContain('data:');
    expect(serialized).not.toContain('base64');
    expect(serialized).not.toContain(VALID_JPEG);
  });

  it('requests navigator.storage.persist() best-effort on first write', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist } });

    const alb = (await albums.create('Persist Test'))!;
    await albums.addItem(alb.id, { answer: 'Cake', dataUrl: VALID_WEBP });
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it('computes cover crop cleanly for wide, tall, and 4:3 images', () => {
    expect(coverCrop(800, 600, 512, 384)).toEqual({ sx: 0, sy: 0, sw: 800, sh: 600 });
    expect(coverCrop(1600, 600, 512, 384)).toEqual({ sx: 400, sy: 0, sw: 800, sh: 600 });
    expect(coverCrop(400, 900, 512, 384)).toEqual({ sx: 0, sy: 300, sw: 400, sh: 300 });
  });
});

describe('photo album IndexedDB recovery', () => {
  it.each(['onerror', 'onblocked', 'read'] as const)('retries loading after a transient %s failure', async (failure) => {
    const db = fakeIdb();
    _setAlbumBackend(null);
    const existing = { id: 'a1', name: 'Trip', updated: 1, items: [] };
    db.data('albums').set(existing.id, existing);
    if (failure === 'read') db.fault.read = true;
    else db.fault.open = failure;
    expect(await albums.load()).toEqual([]);
    expect(albums.loaded).toBe(false);
    expect(await albums.load()).toEqual([existing]);
    expect(albums.loaded).toBe(true);
    expect(db.open).toHaveBeenCalledTimes(failure === 'read' ? 1 : 2);
  });

  it.each([
    ['request', { name: 'QuotaExceededError' }],
    ['transaction', { name: 'NS_ERROR_DOM_QUOTA_REACHED' }],
    ['throw', { code: 22 }],
  ] as const)('reports %s quota failure and rolls back both stores', async (source, error) => {
    const db = fakeIdb();
    _setAlbumBackend(null);
    const album = (await albums.create('Trip'))!;
    const photo = { answer: 'Beach', dataUrl: VALID_PNG };
    db.fault.write = { store: 'albums', source, error };
    const report = vi.fn();
    expect(await albums.addItem(album.id, photo, report)).toBeNull();
    expect(report).toHaveBeenCalledExactlyOnceWith('There is no room left on this device to save this picture.');
    expect(albums.list).toEqual([album]);
    expect(db.data('albums').get(album.id)).toEqual(album);
    expect(db.data('photos').size).toBe(0);
    db.connections[0].onclose?.();
    const item = (await albums.addItem(album.id, photo))!;
    expect(await albums.getPhoto(album.id, item.id)).toBe(VALID_PNG);
    expect(db.open).toHaveBeenCalledTimes(2);
  });
});
