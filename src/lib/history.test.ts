import { afterEach, describe, expect, it, vi } from 'vitest';
import { history, record, updateEntry } from './history';

describe('history', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('leaves out entries of a game no longer in the app', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) });
    mem.set('hr:history', JSON.stringify([{ id: 'old', game: 'song', at: 1, title: 'Sam won', scores: [], packs: [] }]));
    expect(history()).toEqual([]);
    record({ game: 'quick', title: 'Maya won', scores: [], packs: [] });
    expect(history().map((e) => e.game)).toEqual(['quick']);
  });

  it('keeps optional pack ids with display names when scores are updated', () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v) });
    record({ game: 'quick', title: 'Maya won', scores: [], packs: [] });
    const id = record({ game: 'forehead', title: '2 got', scores: [], packs: ['Movies'], packIds: ['movies'] });
    updateEntry(id, { title: '3 got' });
    const [round, older] = history();
    expect(round).toMatchObject({ id, title: '3 got', packs: ['Movies'], packIds: ['movies'] });
    expect(older.packIds).toBeUndefined();
  });
});

describe('history at storage quota', () => {
  afterEach(() => vi.unstubAllGlobals());

  function storage(quota: () => number) {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => mem.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.length > quota()) throw new DOMException('Full', 'QuotaExceededError');
        mem.set(key, value);
      },
    });
    return mem;
  }

  const entry = (title: string) => ({ game: 'quick' as const, scores: [], packs: [], title });

  it('strips oldest details first and retains all scores when they fit', () => {
    let max = Infinity;
    storage(() => max);
    record({ ...entry('Old'), details: ['x'.repeat(500)] });
    record({ ...entry('Middle'), details: ['Keep these'] });
    max = 450;
    record({ ...entry('New'), details: ['Keep these too'] });
    expect(history().map(({ title, details }) => [title, details])).toEqual([
      ['New', ['Keep these too']], ['Middle', ['Keep these']], ['Old', undefined],
    ]);
  });

  it('drops oldest entries only after trying summaries', () => {
    let max = Infinity;
    storage(() => max);
    record({ ...entry('Old'), details: ['x'.repeat(500)] });
    record({ ...entry('Middle'), details: ['x'.repeat(500)] });
    max = 250;
    record({ ...entry('New'), details: ['x'.repeat(500)] });
    expect(history().map(({ title, details }) => [title, details])).toEqual([
      ['New', undefined], ['Middle', undefined],
    ]);
  });

  it('leaves the exact stored log intact when even the newest summary cannot fit', () => {
    const mem = storage(() => 250);
    record({ ...entry('Old'), details: ['Keep me'] });
    const stored = mem.get('hr:history');
    record(entry('x'.repeat(500)));
    expect(mem.get('hr:history')).toBe(stored);
  });
});
