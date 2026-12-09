import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamOptions } from './claude';
import { isThumbDataUrl, THUMB_PX } from './thumbResize';

const streamLinesMock = vi.fn<(opts: StreamOptions) => Promise<'done' | 'cut'>>();

vi.mock('./claude', () => ({
  streamLines: (opts: StreamOptions) => streamLinesMock(opts),
}));

import {
  COVER_PALETTES,
  COVER_PATTERNS,
  coverSuggestPrompt,
  defaultCoverFor,
  parseCoverSpec,
  randomCover,
  renderCoverSpec,
  suggestCovers,
  type CoverSpec,
} from './coverArt';

const VALID_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const VALID_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEB';

beforeEach(() => {
  streamLinesMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('defaultCoverFor & randomCover', () => {
  it('is deterministic for identical pack names and emojis', () => {
    const a = defaultCoverFor('Friday Trivia Night');
    const b = defaultCoverFor('Friday Trivia Night');
    const c = defaultCoverFor('  friday trivia night  ');
    expect(a).toEqual(b);
    expect(a).toEqual(c);
  });

  it('uses packEmoji when given and falls back to keyword themes or party glyphs', () => {
    const withEmoji = defaultCoverFor('My Custom Deck', '🐙');
    expect(withEmoji.emojis).toEqual(['🐙']);

    const space = defaultCoverFor('Space Explorers');
    expect(space.palette).toBe('midnight');
    expect(space.emojis).toContain('🚀');

    const movie = defaultCoverFor('90s Movies');
    expect(movie.palette).toBe('sunset');
    expect(movie.emojis).toContain('🎬');

    const food = defaultCoverFor('Late Night Food');
    expect(food.palette).toBe('coral');
    expect(food.emojis).toContain('🍕');

    const music = defaultCoverFor('Pop Music Hits');
    expect(music.palette).toBe('berry');
    expect(music.emojis).toContain('🎵');

    const sports = defaultCoverFor('College Sports');
    expect(sports.emojis.length).toBeGreaterThanOrEqual(1);

    const animal = defaultCoverFor('Wild Animals');
    expect(animal.palette).toBe('forest');

    const travel = defaultCoverFor('World Travel');
    expect(travel.palette).toBe('ocean');

    const college = defaultCoverFor('College Dorm Life');
    expect(college.palette).toBe('gold');

    const retro = defaultCoverFor('Retro Arcade');
    expect(retro.palette).toBe('violet');

    const fallback = defaultCoverFor('Zzzxyy Unmatched Pack');
    expect(COVER_PALETTES.some((p) => p.id === fallback.palette)).toBe(true);
    expect(COVER_PATTERNS).toContain(fallback.pattern);
    expect(fallback.emojis.length).toBeGreaterThanOrEqual(1);
    expect(fallback.emojis.length).toBeLessThanOrEqual(3);
  });

  it('randomCover returns valid combos and is deterministic when seeded', () => {
    const r1 = randomCover(42);
    const r2 = randomCover(42);
    expect(r1).toEqual(r2);
    expect(COVER_PALETTES.some((p) => p.id === r1.palette)).toBe(true);
    expect(COVER_PATTERNS).toContain(r1.pattern);
    expect(r1.emojis.length).toBeGreaterThanOrEqual(1);
    expect(r1.emojis.length).toBeLessThanOrEqual(3);

    const unseeded = randomCover();
    expect(COVER_PALETTES.some((p) => p.id === unseeded.palette)).toBe(true);
    expect(COVER_PATTERNS).toContain(unseeded.pattern);
  });
});

describe('parseCoverSpec', () => {
  it('parses valid pipe-separated lines with 1–3 emojis and normalizes case', () => {
    expect(parseCoverSpec('sunset | glow | 🎬 🍿')).toEqual({
      palette: 'sunset',
      pattern: 'glow',
      emojis: ['🎬', '🍿'],
    });
    expect(parseCoverSpec('  OCEAN | Waves | 🏖️  ')).toEqual({
      palette: 'ocean',
      pattern: 'waves',
      emojis: ['🏖️'],
    });
    expect(parseCoverSpec('1. midnight | dots | 🚀 🪐 ✨')).toEqual({
      palette: 'midnight',
      pattern: 'dots',
      emojis: ['🚀', '🪐', '✨'],
    });
    expect(parseCoverSpec('berry | stripes | 🇺🇸 🏳️‍🌈 1️⃣')).toEqual({
      palette: 'berry',
      pattern: 'stripes',
      emojis: ['🇺🇸', '🏳️‍🌈', '1️⃣'],
    });
  });

  it('caps valid emoji lists to 3 emojis', () => {
    expect(parseCoverSpec('gold | glow | 🎉 🎊 🥳 🎈 🪩')).toEqual({
      palette: 'gold',
      pattern: 'glow',
      emojis: ['🎉', '🎊', '🥳'],
    });
  });

  it('rejects invalid palettes, patterns, and malformed structure', () => {
    expect(parseCoverSpec('rainbow | glow | 🎉')).toBeNull();
    expect(parseCoverSpec('sunset | checkerboard | 🎉')).toBeNull();
    expect(parseCoverSpec('sunset | glow')).toBeNull();
    expect(parseCoverSpec('sunset | glow | 🎉 | extra')).toBeNull();
    expect(parseCoverSpec('sunset | glow |   ')).toBeNull();
    expect(parseCoverSpec('')).toBeNull();
  });

  it('rejects arbitrary text, HTML tags, and URL injections', () => {
    expect(parseCoverSpec('sunset | glow | <script>alert(1)</script>')).toBeNull();
    expect(parseCoverSpec('sunset | glow | 🎬 <img src=x onerror=alert(1)>')).toBeNull();
    expect(parseCoverSpec('sunset | glow | https://evil.example/a.png')).toBeNull();
    expect(parseCoverSpec('sunset | glow | 🎬 https://evil.example')).toBeNull();
    expect(parseCoverSpec('sunset | glow | javascript:alert(1)')).toBeNull();
    expect(parseCoverSpec('sunset | glow | data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();
    expect(parseCoverSpec('sunset | glow | party time')).toBeNull();
    expect(parseCoverSpec('sunset | glow | 🎬 movies')).toBeNull();
    expect(parseCoverSpec(`sunset | glow | ${'🎉'.repeat(80)}`)).toBeNull();
  });
});

describe('suggestCovers', () => {
  it('forwards tier="fast", maxTokens=256, and fail-closed isPrivate=true by default', async () => {
    streamLinesMock.mockImplementation(async (opts) => {
      opts.onLine('sunset | glow | 🎬 🍿');
      opts.onLine('ocean | waves | 🌊 🏄');
      opts.onLine('midnight | dots | 🚀 🪐 ✨');
      return 'done';
    });

    const controller = new AbortController();
    const streamed: CoverSpec[] = [];
    const specs = await suggestCovers({
      packName: 'Summer Blockbusters',
      packEmoji: '🎬',
      signal: controller.signal,
      onIdea: (s) => streamed.push(s),
    });

    expect(streamLinesMock).toHaveBeenCalledOnce();
    const call = streamLinesMock.mock.calls[0][0];
    expect(call.tier).toBe('fast');
    expect(call.maxTokens).toBe(256);
    expect(call.isPrivate).toBe(true);
    expect(call.signal).toBe(controller.signal);
    expect(specs).toHaveLength(3);
    expect(streamed).toEqual(specs);
  });

  it('forwards explicit isPrivate=true and isPrivate=false accurately', async () => {
    streamLinesMock.mockResolvedValue('done');

    await suggestCovers({ packName: 'Private Pack', isPrivate: true });
    expect(streamLinesMock.mock.calls[0][0].isPrivate).toBe(true);

    await suggestCovers({ packName: 'Public Pack', isPrivate: false });
    expect(streamLinesMock.mock.calls[1][0].isPrivate).toBe(false);
  });

  it('filters invalid/injected lines, deduplicates, and caps at 3 specs', async () => {
    streamLinesMock.mockImplementation(async (opts) => {
      opts.onLine('Sure! Here are 3 ideas:');
      opts.onLine('sunset | glow | <script>bad()</script>');
      opts.onLine('coral | dots | 🍕 🌮');
      opts.onLine('coral | dots | 🍕 🌮'); // duplicate
      opts.onLine('forest | waves | 🌿 🦊');
      opts.onLine('violet | stripes | 🕹️ 📼');
      opts.onLine('gold | glow | 🏆 ⭐'); // 4th unique, should be ignored
      return 'done';
    });

    const specs = await suggestCovers({ packName: 'Mix', isPrivate: false });
    expect(specs).toEqual([
      { palette: 'coral', pattern: 'dots', emojis: ['🍕', '🌮'] },
      { palette: 'forest', pattern: 'waves', emojis: ['🌿', '🦊'] },
      { palette: 'violet', pattern: 'stripes', emojis: ['🕹️', '📼'] },
    ]);
  });

  it('sanitizes control characters from packName in coverSuggestPrompt', () => {
    const { system, prompt } = coverSuggestPrompt('My\nPack | <script>', '🍕');
    expect(system).toContain('palette | pattern | emojis');
    expect(prompt).not.toContain('\n');
    expect(prompt).not.toContain('<');
    expect(prompt).toContain('🍕');
  });
});

describe('renderCoverSpec', () => {
  function mockCanvas(toDataURLImpl: (type?: string, quality?: number) => string) {
    const gradient = { addColorStop: vi.fn() };
    const ctx = {
      fillStyle: '' as string | CanvasGradient,
      strokeStyle: '',
      lineWidth: 0,
      font: '',
      textAlign: '',
      textBaseline: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      createLinearGradient: vi.fn(() => gradient),
      createRadialGradient: vi.fn(() => gradient),
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillText: vi.fn(),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
      toDataURL: vi.fn(toDataURLImpl),
    };
    vi.stubGlobal('document', {
      createElement: vi.fn((tag: string) => {
        if (tag === 'canvas') return canvas;
        throw new Error(`Unexpected tag: ${tag}`);
      }),
    });
    return { canvas, ctx, gradient };
  }

  it('draws gradient, pattern, vignette, and emojis onto a 384x384 canvas and returns a valid WebP data URL', async () => {
    const { canvas, ctx } = mockCanvas((type) => (type === 'image/webp' ? VALID_WEBP : VALID_JPEG));

    const url = await renderCoverSpec({ palette: 'sunset', pattern: 'glow', emojis: ['🎬', '🍿'] });

    expect(canvas.width).toBe(THUMB_PX);
    expect(canvas.height).toBe(THUMB_PX);
    expect(ctx.createLinearGradient).toHaveBeenCalledWith(0, 0, THUMB_PX, THUMB_PX);
    expect(ctx.createRadialGradient).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
    expect(ctx.fillText).toHaveBeenCalledWith('🎬', 0, 0);
    expect(ctx.fillText).toHaveBeenCalledWith('🍿', 0, 0);
    expect(url).toBe(VALID_WEBP);
    expect(isThumbDataUrl(url)).toBe(true);
  });

  it('renders all four geometric patterns and 1–3 emoji layouts', async () => {
    for (const pattern of COVER_PATTERNS) {
      const { ctx } = mockCanvas(() => VALID_WEBP);
      const emojis = pattern === 'glow' ? ['🎉'] : pattern === 'stripes' ? ['🚀', '🪐'] : ['🍕', '🌮', '🍩'];
      const url = await renderCoverSpec({ palette: 'ocean', pattern, emojis });
      expect(isThumbDataUrl(url)).toBe(true);
      expect(ctx.fillText).toHaveBeenCalledTimes(emojis.length);
    }
  });

  it('falls back to image/jpeg when image/webp encoding is unavailable', async () => {
    const { canvas } = mockCanvas((type) => (type === 'image/webp' ? 'data:image/png;base64,AAAA' : VALID_JPEG));
    const url = await renderCoverSpec({ palette: 'forest', pattern: 'dots', emojis: ['🦊'] });
    expect(url).toBe(VALID_JPEG);
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/webp', 0.85);
    expect(canvas.toDataURL).toHaveBeenCalledWith('image/jpeg', 0.85);
  });

  it('rejects if canvas encoding produces an invalid or non-raster data URL', async () => {
    mockCanvas(() => 'data:image/svg+xml;base64,PHN2Zz4=');
    await expect(renderCoverSpec({ palette: 'berry', pattern: 'waves', emojis: ['🎵'] })).rejects.toThrow('Could not encode cover art.');
  });
});
