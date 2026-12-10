import { describe, expect, it } from 'vitest';
import { GAMES, type GameId } from '../../app.config';
import { GUIDE_LOADERS, cachedVisualGuide, hasVisualGuide, loadVisualGuide } from './guides';

describe('visual guide registry', () => {
  it('registers a Quick look guide for every game in GAMES and no invalid ids', () => {
    const valid = new Set<string>(GAMES.map((g) => g.id));
    for (const key of Object.keys(GUIDE_LOADERS)) {
      expect(valid.has(key), key).toBe(true);
    }
    for (const g of GAMES) {
      expect(hasVisualGuide(g.id), g.id).toBe(true);
    }
    expect(hasVisualGuide(null)).toBe(false);
    expect(hasVisualGuide(undefined)).toBe(false);
    expect(hasVisualGuide('not-a-game' as GameId)).toBe(false);
  });

  it('resolves all visual guide modules cleanly and caches them in memory', async () => {
    for (const g of GAMES) {
      const first = await loadVisualGuide(g.id);
      expect(first, g.id).toBeTruthy();
      expect(typeof first, g.id).toBe('function');
      expect(cachedVisualGuide(g.id), g.id).toBe(first);
      expect(await loadVisualGuide(g.id), g.id).toBe(first);
    }
    expect(await loadVisualGuide('not-a-game' as GameId)).toBeNull();
  });
});
