import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cropFileToCardPic,
  isSelectableCardPicFile,
  matchFilesToWords,
  normMatchKey,
  renderCardCoverPic,
  stemOf,
  stripFuzzySuffixes,
} from './bulkPicMatch';
import { CARD_PIC_H, CARD_PIC_MAX_CHARS, CARD_PIC_W, isCardPicDataUrl } from '../../lib/cardPics.svelte';
import { THUMB_MAX_INPUT_BYTES } from '../../lib/thumbResize';

const WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQ';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubCanvas(toDataURL: (type?: string, quality?: number) => string) {
  const calls: { drawImage: unknown[][]; width: number; height: number } = { drawImage: [], width: 0, height: 0 };
  const ctx = {
    imageSmoothingQuality: 'low',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    drawImage: vi.fn((...args: unknown[]) => calls.drawImage.push(args)),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    beginPath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fillText: vi.fn(),
  };
  const canvas = {
    get width() { return calls.width; },
    set width(v: number) { calls.width = v; },
    get height() { return calls.height; },
    set height(v: number) { calls.height = v; },
    getContext: vi.fn(() => ctx),
    toDataURL: vi.fn(toDataURL),
  };
  vi.stubGlobal('document', { createElement: vi.fn(() => canvas) });
  return { canvas, ctx, calls };
}

describe('stemOf and normMatchKey', () => {
  it('strips extensions and paths and turns separators into single spaces', () => {
    expect(stemOf('darth_vader.png')).toBe('darth vader');
    expect(stemOf('spider-man.webp')).toBe('spider man');
    expect(stemOf('Mr.Bean.jpg')).toBe('Mr Bean');
    expect(stemOf('photos/party/The__Dark---Knight.jpeg')).toBe('The Dark Knight');
    expect(stemOf('E.T..png')).toBe('E T');
    expect(stemOf('Jaws_2.jpg')).toBe('Jaws 2');
    expect(stemOf('noext')).toBe('noext');
  });

  it('strips trailing copy, year, size, and numeric suffixes for fuzzy matching only', () => {
    expect(stripFuzzySuffixes('jaws 1')).toBe('jaws');
    expect(stripFuzzySuffixes('Darth Vader (1)')).toBe('Darth Vader');
    expect(stripFuzzySuffixes('avatar 2024')).toBe('avatar');
    expect(stripFuzzySuffixes('taco 800x600')).toBe('taco');
    expect(stripFuzzySuffixes('shrek final 2')).toBe('shrek');
    expect(stripFuzzySuffixes('2001')).toBe('2001'); // never empties the stem
  });

  it('normalizes diacritics, case, punctuation, apostrophes, and leading articles', () => {
    expect(normMatchKey('The Dark Knight')).toBe('dark knight');
    expect(normMatchKey('A Bug’s Life')).toBe('bugs life');
    expect(normMatchKey('An American Werewolf')).toBe('american werewolf');
    expect(normMatchKey('Pokémon')).toBe('pokemon');
    expect(normMatchKey('Beyoncé')).toBe('beyonce');
    expect(normMatchKey("Grey's Anatomy")).toBe('greys anatomy');
    expect(normMatchKey('Spider-Man!')).toBe('spider man');
    expect(normMatchKey('The')).toBe('the'); // standalone article stays non-empty
  });
});

describe('matchFilesToWords', () => {
  it('exact-matches ignoring case, punctuation, diacritics, and leading the/a/an', () => {
    const words = ['The Matrix', 'Pokémon', "Grey's Anatomy", 'Spider-Man', 'A Bug\'s Life'];
    const files = [
      'matrix.jpg',
      'pokemon.webp',
      'greys_anatomy.png',
      'SPIDER-MAN.JPEG',
      'bugs_life.png',
    ];
    expect(matchFilesToWords(files, words)).toEqual([
      { fileIndex: 0, filename: 'matrix.jpg', word: 'The Matrix', confidence: 'exact' },
      { fileIndex: 1, filename: 'pokemon.webp', word: 'Pokémon', confidence: 'exact' },
      { fileIndex: 2, filename: 'greys_anatomy.png', word: "Grey's Anatomy", confidence: 'exact' },
      { fileIndex: 3, filename: 'SPIDER-MAN.JPEG', word: 'Spider-Man', confidence: 'exact' },
      { fileIndex: 4, filename: 'bugs_life.png', word: "A Bug's Life", confidence: 'exact' },
    ]);
  });

  it('matches numbered sequels exactly before stripping numeric suffixes fuzzily', () => {
    const res = matchFilesToWords(['jaws_1.jpg', 'jaws_2.jpg'], ['Jaws', 'Jaws 2']);
    expect(res).toEqual([
      { fileIndex: 0, filename: 'jaws_1.jpg', word: 'Jaws', confidence: 'fuzzy' },
      { fileIndex: 1, filename: 'jaws_2.jpg', word: 'Jaws 2', confidence: 'exact' },
    ]);
  });

  it('fuzzy-matches partial filenames, token overlap, compact names, and typos', () => {
    const words = ['Darth Vader', 'SpongeBob', 'Shrek', 'Harry Potter', 'Avatar'];
    const files = [
      'darth_vader_portrait.png',
      'spongbob.jpg',
      'shrke.webp',
      'harrypotter.png',
      'avatar_2024_(1).jpg',
    ];
    expect(matchFilesToWords(files, words)).toEqual([
      { fileIndex: 0, filename: 'darth_vader_portrait.png', word: 'Darth Vader', confidence: 'fuzzy' },
      { fileIndex: 1, filename: 'spongbob.jpg', word: 'SpongeBob', confidence: 'fuzzy' },
      { fileIndex: 2, filename: 'shrke.webp', word: 'Shrek', confidence: 'fuzzy' },
      { fileIndex: 3, filename: 'harrypotter.png', word: 'Harry Potter', confidence: 'fuzzy' },
      { fileIndex: 4, filename: 'avatar_2024_(1).jpg', word: 'Avatar', confidence: 'fuzzy' },
    ]);
  });

  it('matches unambiguous containment even with extra descriptive words', () => {
    const res = matchFilesToWords(
      ['darth_vader_official_hd_portrait_2024.png'],
      ['Darth Vader', 'Luke Skywalker'],
    );
    expect(res).toEqual([
      { fileIndex: 0, filename: 'darth_vader_official_hd_portrait_2024.png', word: 'Darth Vader', confidence: 'fuzzy' },
    ]);
  });

  it('leaves ambiguous multi-word containment unmatched instead of guessing', () => {
    const res = matchFilesToWords(['batman_vs_superman.png'], ['Batman', 'Superman']);
    expect(res).toEqual([
      { fileIndex: 0, filename: 'batman_vs_superman.png', word: null, confidence: 'none' },
    ]);
  });

  it('never assigns two files to the same word automatically', () => {
    const res = matchFilesToWords(
      ['jaws.jpg', 'jaws.png', 'jaws_poster.webp'],
      ['Jaws'],
    );
    expect(res).toEqual([
      { fileIndex: 0, filename: 'jaws.jpg', word: 'Jaws', confidence: 'exact' },
      { fileIndex: 1, filename: 'jaws.png', word: null, confidence: 'none' },
      { fileIndex: 2, filename: 'jaws_poster.webp', word: null, confidence: 'none' },
    ]);
  });

  it('prevents duplicate fuzzy assignments and prefers the stronger match', () => {
    const res = matchFilesToWords(
      ['darth_vader_official_hd_portrait.png', 'darth_vader_1.png'],
      ['Darth Vader'],
    );
    expect(res[0]).toEqual({
      fileIndex: 0, filename: 'darth_vader_official_hd_portrait.png', word: null, confidence: 'none',
    });
    expect(res[1]).toEqual({
      fileIndex: 1, filename: 'darth_vader_1.png', word: 'Darth Vader', confidence: 'fuzzy',
    });
  });

  it('returns null for unmatched files and avoids Levenshtein false positives on short stems', () => {
    const res = matchFilesToWords(
      ['IMG_4821.jpg', 'DSC0012.png', 'cat.png'],
      ['Bat', 'Darth Vader', 'Taco'],
    );
    expect(res).toEqual([
      { fileIndex: 0, filename: 'IMG_4821.jpg', word: null, confidence: 'none' },
      { fileIndex: 1, filename: 'DSC0012.png', word: null, confidence: 'none' },
      { fileIndex: 2, filename: 'cat.png', word: null, confidence: 'none' },
    ]);
  });
});

describe('isSelectableCardPicFile and cropFileToCardPic', () => {
  it('filters out SVGs, non-images, empty files, and oversized files', () => {
    expect(isSelectableCardPicFile(new File(['abc'], 'a.png', { type: 'image/png' }))).toBe(true);
    expect(isSelectableCardPicFile(new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }))).toBe(false);
    expect(isSelectableCardPicFile(new File(['<svg/>'], 'a.svg', { type: '' }))).toBe(false);
    expect(isSelectableCardPicFile(new File(['hello'], 'notes.txt', { type: 'text/plain' }))).toBe(false);
    expect(isSelectableCardPicFile(new File([], 'empty.png', { type: 'image/png' }))).toBe(false);
  });

  it('rejects SVGs, non-images, empty, and oversized files in cropFileToCardPic', async () => {
    await expect(cropFileToCardPic(new File(['<svg/>'], 'icon.svg', { type: 'image/svg+xml' }))).rejects.toThrow(/not supported/i);
    await expect(cropFileToCardPic(new File(['<svg/>'], 'icon.svg', { type: '' }))).rejects.toThrow(/not supported/i);
    await expect(cropFileToCardPic(new File(['hi'], 'doc.txt', { type: 'text/plain' }))).rejects.toThrow(/picture file/i);
    await expect(cropFileToCardPic(new File([], 'empty.png', { type: 'image/png' }))).rejects.toThrow(/empty/i);
    const huge = { size: THUMB_MAX_INPUT_BYTES + 1, type: 'image/png' } as Blob;
    await expect(cropFileToCardPic(huge)).rejects.toThrow(/too large/i);
  });

  it('center-crops decoded images to 4:3 <= 640x480 and prefers WebP with JPEG fallback', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 1600, height: 1600, close })));
    const { calls } = stubCanvas((type) => (type === 'image/webp' ? WEBP : JPEG));

    const out = await cropFileToCardPic(new File(['img'], 'jaws.png', { type: 'image/png' }));
    expect(out).toBe(WEBP);
    expect(isCardPicDataUrl(out)).toBe(true);
    expect(calls.width).toBe(CARD_PIC_W);
    expect(calls.height).toBe(CARD_PIC_H);
    // 1600x1600 -> largest 4:3 center box is 1600x1200 starting at (0, 200)
    expect(calls.drawImage[0].slice(1)).toEqual([0, 200, 1600, 1200, 0, 0, CARD_PIC_W, CARD_PIC_H]);
    expect(close).toHaveBeenCalledOnce();
  });

  it('falls back to lower-quality JPEG when WebP is unsupported or oversized', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 800, height: 600, close })));
    const oversized = 'data:image/jpeg;base64,' + 'A'.repeat(CARD_PIC_MAX_CHARS + 10);
    stubCanvas((type, quality) => {
      if (type === 'image/webp') return 'data:image/png;base64,AAA='; // browser lacks WebP encode
      return (quality ?? 1) > 0.7 ? oversized : JPEG;
    });

    const out = await cropFileToCardPic(new File(['img'], 'pic.jpg', { type: 'image/jpeg' }));
    expect(out).toBe(JPEG);
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('renderCardCoverPic', () => {
  it('renders a 640x480 4:3 canvas cover validated by isCardPicDataUrl', async () => {
    const { calls, ctx } = stubCanvas((type) => (type === 'image/webp' ? WEBP : JPEG));
    const url = await renderCardCoverPic({ palette: 'sunset', pattern: 'glow', emojis: ['🚀', '🪐'] });
    expect(url).toBe(WEBP);
    expect(isCardPicDataUrl(url)).toBe(true);
    expect(calls.width).toBe(CARD_PIC_W);
    expect(calls.height).toBe(CARD_PIC_H);
    expect(ctx.fillText).toHaveBeenCalledTimes(2);
  });
});
