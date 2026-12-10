import { afterEach, describe, expect, it, vi } from 'vitest';
import { GAMES } from '../app.config';
import { gameFromRoute, loadHowToTab, saveHowToTab } from './howToPref';

function stubStorage(initial?: Record<string, string>) {
  const mem = new Map<string, string>(Object.entries(initial ?? {}));
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
  });
  return mem;
}

afterEach(() => vi.unstubAllGlobals());

describe('howToPref', () => {
  it('defaults to visual when nothing is stored', () => {
    stubStorage();
    expect(loadHowToTab()).toBe('visual');
  });

  it('persists and restores visual and text preferences', () => {
    const mem = stubStorage();
    saveHowToTab('text');
    expect(mem.get('partybox:howto:tab')).toBe('text');
    expect(loadHowToTab()).toBe('text');

    saveHowToTab('visual');
    expect(mem.get('partybox:howto:tab')).toBe('visual');
    expect(loadHowToTab()).toBe('visual');
  });

  it('falls back to visual when storage contains garbage', () => {
    for (const bad of ['', 'rules', 'TEXT', 'null', '123', '{"tab":"text"}']) {
      stubStorage({ 'partybox:howto:tab': bad });
      expect(loadHowToTab(), bad).toBe('visual');
    }
  });

  it('handles storage errors safely on load and save', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
    });
    expect(loadHowToTab()).toBe('visual');
    expect(() => saveHowToTab('text')).not.toThrow();
  });

  it('resolves every game id from top-level and nested routes', () => {
    for (const g of GAMES) {
      expect(gameFromRoute(`/${g.id}`)).toBe(g.id);
      expect(gameFromRoute(`/${g.id}/play`)).toBe(g.id);
      expect(gameFromRoute(`/${g.id}/host?room=ABCD`)).toBe(g.id);
    }
    expect(gameFromRoute('forehead/play')).toBe('forehead');
    expect(gameFromRoute('/spoons/host')).toBe('spoons');
  });

  it('returns null for non-game routes and empty paths', () => {
    for (const path of ['', '/', '/games', '/settings', '/history', '/community/forehead', '/unknown/play']) {
      expect(gameFromRoute(path), path).toBeNull();
    }
  });
});
