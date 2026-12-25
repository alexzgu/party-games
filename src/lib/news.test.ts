import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reach } from '../test/importGraph';
import { NEWS_LIST } from './news';
import { markNewsSeen, NEWS, newsWaiting } from './newsLatest';

describe('What\'s new', () => {
  it('lists real days once each, newest first, and the main menu names the newest', () => {
    const ids = NEWS_LIST.map((e) => e.id);
    for (const id of ids) {
      expect(id).toMatch(/^\d{4}-\d\d-\d\d(-[2-9])?$/);
      expect(new Date(`${id.slice(0, 10)}T00:00Z`).toISOString().slice(0, 10)).toBe(id.slice(0, 10));
    }
    expect(ids).toEqual([...new Set(ids)].sort().reverse());
    expect(NEWS.id).toBe(ids[0]);
    expect(NEWS.teaser.length).toBeLessThanOrEqual(40);
  });

  it('stays short: a few one-line points, the rest under the details', () => {
    const long = NEWS_LIST.flatMap((e) => [
      ...(e.title.length > 32 ? [e.title] : []),
      ...(e.lines.length < 1 || e.lines.length > 6 ? [`${e.id}: ${e.lines.length} lines`] : []),
      ...e.lines.map(([, text]) => text).filter((t) => t.length > 70),
      ...(e.nerdy.length < 1 || e.nerdy.length > 12 ? [`${e.id}: ${e.nerdy.length} details`] : []),
      ...e.nerdy.filter((t) => t.length > 200),
    ]);
    expect(long).toEqual([]);
  });

  it('gives away no address, server or key', () => {
    const text = JSON.stringify(NEWS_LIST);
    expect(text).not.toMatch(/https?:|www\.|\.dev\b|@|worker|cloudflare|api key|magic word|token/i);
  });

  it('loads its text with its own page, not at startup', () => {
    expect(reach('src/main.ts')).not.toContain('src/lib/news.ts');
  });
});

describe('the main menu\'s New strip', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    return () => vi.unstubAllGlobals();
  });

  it('waits for someone who played before, until it is opened or closed', () => {
    expect(newsWaiting(true)).toBe(true);
    markNewsSeen();
    expect(newsWaiting(true)).toBe(false);
  });

  it('never greets a first visit, nor after its first game', () => {
    expect(newsWaiting(false)).toBe(false);
    expect(newsWaiting(true)).toBe(false);
  });
});
