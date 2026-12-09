import { describe, expect, it } from 'vitest';
import { tapped } from './packList';
import { bulkTargets, idsToToggle, showBulkStrip } from './packListBulk';

/** Applies every toggle returned by `idsToToggle` through PackList's `tapped` helper. */
function applyToggles(selected: readonly string[], toggles: readonly string[]): string[] {
  let next = [...selected];
  for (const id of toggles) next = tapped(next, id, false);
  return next;
}

describe('idsToToggle', () => {
  it('selects all shown when starting from empty or partial selection', () => {
    expect(idsToToggle([], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(idsToToggle(['a'], ['a', 'b', 'c'])).toEqual(['b', 'c']);
  });

  it('switches to onlyMine by adding new picks before removing old ones', () => {
    const toggles = idsToToggle(['builtin-1', 'builtin-2'], ['mine-1']);
    expect(toggles).toEqual(['mine-1', 'builtin-1', 'builtin-2']);

    // Simulating a handler that refuses removing the last selected pack still succeeds.
    let state = ['builtin-1', 'builtin-2'];
    for (const id of toggles) {
      if (state.includes(id) && state.length === 1) continue;
      state = tapped(state, id, false);
    }
    expect(state).toEqual(['mine-1']);
  });

  it('clears extras or clears all selections', () => {
    expect(idsToToggle(['a', 'b', 'c'], ['a'])).toEqual(['b', 'c']);
    expect(idsToToggle(['a', 'b', 'c'], [])).toEqual(['a', 'b', 'c']);
    expect(applyToggles(['a', 'b', 'c'], idsToToggle(['a', 'b', 'c'], []))).toEqual([]);
  });

  it('returns an empty list when selection already matches regardless of order', () => {
    expect(idsToToggle(['b', 'a'], ['a', 'b'])).toEqual([]);
    expect(idsToToggle([], [])).toEqual([]);
  });

  it('deduplicates repeated IDs in currentSelected and targetIds', () => {
    expect(idsToToggle(['a', 'a', 'b'], ['b', 'c', 'c'])).toEqual(['c', 'a']);
    expect(idsToToggle(['a', 'a'], ['a', 'a', 'a'])).toEqual([]);
  });

  it('round-trips through tapped to produce the exact target set', () => {
    const current = ['a', 'b', 'd'];
    const target = ['b', 'c', 'e'];
    const result = applyToggles(current, idsToToggle(current, target));
    expect(new Set(result)).toEqual(new Set(target));
    expect(result).toHaveLength(target.length);
  });
});

describe('bulkTargets', () => {
  const shown = [
    { id: 'movies' },
    { id: 'food' },
    { id: 'dorm', custom: true },
    { id: 'friends', custom: true },
  ];

  it('computes allShown, withAllShown, and onlyMine while preserving hidden selections', () => {
    const t = bulkTargets(shown, ['hidden-pack', 'movies']);
    expect(t.allShown).toEqual(['movies', 'food', 'dorm', 'friends']);
    expect(t.withAllShown).toEqual(['hidden-pack', 'movies', 'food', 'dorm', 'friends']);
    expect(t.onlyMine).toEqual(['hidden-pack', 'dorm', 'friends']);
    expect(t.canSelectAll).toBe(true);
    expect(t.canOnlyMine).toBe(true);
    expect(t.canClear).toBe(true);
  });

  it('marks canSelectAll false once every shown pack is selected (even with hidden picks)', () => {
    const t = bulkTargets(shown, ['hidden', 'movies', 'food', 'dorm', 'friends']);
    expect(t.canSelectAll).toBe(false);
    expect(idsToToggle(['hidden', 'movies', 'food', 'dorm', 'friends'], t.withAllShown)).toEqual([]);
  });

  it('marks canOnlyMine false when no custom packs are shown or selection already matches onlyMine', () => {
    const noCustom = bulkTargets([{ id: 'movies' }, { id: 'food' }], ['movies']);
    expect(noCustom.onlyMine).toEqual([]);
    expect(noCustom.canOnlyMine).toBe(false);

    const alreadyMine = bulkTargets(shown, ['hidden-pack', 'friends', 'dorm']);
    expect(alreadyMine.canOnlyMine).toBe(false);
    expect(alreadyMine.canSelectAll).toBe(true);
    expect(alreadyMine.canClear).toBe(true);
  });

  it('marks canClear false when 0 or 1 pack is selected', () => {
    const zero = bulkTargets(shown, []);
    expect(zero.canClear).toBe(false);

    const one = bulkTargets(shown, ['movies']);
    expect(one.canClear).toBe(false);
  });
});

describe('showBulkStrip', () => {
  it('hides in single-select mode or when no packs are shown', () => {
    expect(showBulkStrip(10, 10, 1, true)).toBe(false);
    expect(showBulkStrip(10, 0, 3, false)).toBe(false);
  });

  it('stays hidden on short lists unless at least 2 packs are both selected and shown', () => {
    expect(showBulkStrip(5, 5, 0, false)).toBe(false);
    expect(showBulkStrip(5, 5, 1, false)).toBe(false);
    expect(showBulkStrip(5, 1, 2, false)).toBe(false);
    expect(showBulkStrip(5, 2, 2, false)).toBe(true);
  });

  it('shows when total pack count is at least 6 and at least 1 pack is shown', () => {
    expect(showBulkStrip(6, 1, 0, false)).toBe(true);
    expect(showBulkStrip(12, 12, 1, false)).toBe(true);
  });
});
