import { describe, expect, it } from 'vitest';
import { findEntries } from './packList';
import { packEntry } from '../games/gibberish/find';
import { packRows, saveLabel, type SavePack } from './saveTo';

const packs: SavePack[] = [
  { id: 'a', name: 'Our Trip', emoji: '🚗', added: '2026-11-01' },
  { id: 'b', name: 'Movies' },
  { id: 'c', name: 'Dorm Life', added: '2026-11-20T10:00' },
];
const ids = (r: SavePack[]) => r.map((p) => p.id);

describe('save-to rows', () => {
  it('searches names the way pack lists do', () => {
    expect(ids(packRows(packs, 'dor', 'suggested'))).toEqual(['c']);
    expect(ids(packRows(packs, 'trip our', 'suggested'))).toEqual(['a']);
    expect(ids(packRows(packs, 'zzz', 'suggested'))).toEqual([]);
  });

  it('orders like the pack lists', () => {
    expect(ids(packRows(packs, '', 'newest'))).toEqual(['c', 'a', 'b']);
    expect(ids(packRows(packs, '', 'oldest'))).toEqual(['b', 'a', 'c']);
    expect(ids(packRows(packs, '', 'az'))).toEqual(['c', 'b', 'a']);
    const entries = packs.map((p) => packEntry({ id: p.id, name: p.name, blurb: '', cards: [], ...(p.added ? { added: p.added } : {}) }));
    expect(findEntries(entries, '', 'newest').map((h) => h.entry.id)).toEqual(ids(packRows(packs, '', 'newest')));
  });

  it('says what the closed box holds', () => {
    expect(saveLabel(packs, 'new')).toBe('A new pack');
    expect(saveLabel(packs, 'a')).toBe('Add to 🚗 Our Trip');
    expect(saveLabel(packs, 'b')).toBe('Add to Movies');
    expect(saveLabel(packs, 'gone')).toBe('A new pack');
  });
});
