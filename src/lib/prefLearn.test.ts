import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => { mem.set(k, v); },
  removeItem: (k: string) => { mem.delete(k); },
  clear: () => { mem.clear(); },
});

import { settings } from './settings.svelte';
import { clearLearnedPrefs, hasLearnedPrefs, learnedDefault, recordPrefs, resolvePref, suggestPref } from './prefLearn';

beforeEach(() => {
  mem.clear();
  settings.learnPrefs = true;
});

describe('prefLearn', () => {
  it('waits for repeated use before suggesting, then learns the favorite', () => {
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toBeNull();
    expect(hasLearnedPrefs()).toBe(false);

    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 1000);
    expect(hasLearnedPrefs()).toBe(true);
    // One play is not enough to lock in a habit yet.
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toBeNull();

    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 2000);
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toEqual({ value: 90, kind: 'usual' });
  });

  it('resists a one-off tweak, but adapts when a new habit takes over', () => {
    for (let i = 0; i < 4; i++) recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, i * 1000);
    // One-off 30s round does not hijack the learned favorite.
    recordPrefs('forehead', { seconds: 30 }, { seconds: 'roundSecs' }, 5000);
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120])).toEqual({ value: 90, kind: 'usual' });

    // Playing 30s repeatedly shifts the learned preference to 30s.
    for (let i = 0; i < 4; i++) recordPrefs('forehead', { seconds: 30 }, { seconds: 'roundSecs' }, 6000 + i * 1000);
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120])).toEqual({ value: 30, kind: 'usual' });
  });

  it('suggests the closest option in another game sharing the same trait', () => {
    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 1000);
    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 2000);
    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 3000);

    // Don't Say It has 30/60/90 -> exact match via trait
    expect(suggestPref('taboo', 'seconds', [30, 60, 90], 'roundSecs')).toEqual({ value: 90, kind: 'close' });
    // Sketchy has 60/80/120 -> closest to 90 is 80
    expect(suggestPref('sketch', 'draw', [60, 80, 120], 'roundSecs')).toEqual({ value: 80, kind: 'close' });
    expect(learnedDefault('sketch', 'draw', [60, 80, 120], 60, 'roundSecs')).toBe(80);
  });

  it('resolvePref always keeps an explicit saved choice, and defaults to the learned favorite on first visit', () => {
    for (let i = 0; i < 3; i++) recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, i * 1000);
    recordPrefs('forehead', { seconds: 30 }, { seconds: 'roundSecs' }, 4000);

    // Same sitting: respect the explicit 30s choice
    expect(resolvePref('forehead', 'seconds', [30, 60, 90, 120], 30, 60, { trait: 'roundSecs', freshSitting: false })).toBe(30);
    // Fresh sitting: the explicit 30s choice still stands (learning never overrides a saved setting)
    expect(resolvePref('forehead', 'seconds', [30, 60, 90, 120], 30, 60, { trait: 'roundSecs', freshSitting: true })).toBe(30);
    expect(resolvePref('forehead', 'seconds', [30, 60, 90, 120], 30, 60, { trait: 'roundSecs' })).toBe(30);
    // A saved value that is no longer allowed falls back to the learned favorite
    expect(resolvePref('forehead', 'seconds', [30, 60, 90, 120], 45, 60, { trait: 'roundSecs', freshSitting: true })).toBe(90);
    // First visit to another game (saved undefined): use close trait match
    expect(resolvePref('brawl', 'seconds', [60, 90, 120], undefined, 60, { trait: 'roundSecs' })).toBe(90);
  });

  it('respects settings.learnPrefs = false and clearLearnedPrefs()', () => {
    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 1000);
    recordPrefs('forehead', { seconds: 90 }, { seconds: 'roundSecs' }, 2000);
    settings.learnPrefs = false;
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toBeNull();
    recordPrefs('forehead', { seconds: 30 }, { seconds: 'roundSecs' }, 3000);

    settings.learnPrefs = true;
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toEqual({ value: 90, kind: 'usual' });
    clearLearnedPrefs();
    expect(hasLearnedPrefs()).toBe(false);
    expect(suggestPref('forehead', 'seconds', [30, 60, 90, 120], 'roundSecs')).toBeNull();
  });
});
