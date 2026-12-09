// Bulk photo matching and 4:3 card-picture helpers for Heads Down. decks.
// Pure filename-to-word matching (exact + fuzzy), auto 4:3 center-cropping for device photos,
// and local 4:3 canvas cover art rendering. Everything stays local on this device.
import {
  CARD_PIC_H,
  CARD_PIC_W,
  cardPicCrop,
  isCardPicDataUrl,
} from '../../lib/cardPics.svelte';
import {
  isEmojiGrapheme,
  paletteFor,
  type CoverPalette,
  type CoverSpec,
  type PatternId,
} from '../../lib/coverArt';
import {
  isSvgBlob,
  SVG_UNSUPPORTED,
  THUMB_MAX_INPUT_BYTES,
} from '../../lib/thumbResize';

export type MatchConfidence = 'exact' | 'fuzzy' | 'none';

export interface BulkMatch {
  fileIndex: number;
  filename: string;
  word: string | null;
  confidence: MatchConfidence;
}

const LEADING_ARTICLE_RE = /^(?:the|a|an)\s+/;
const APOSTROPHE_RE = /['’`]/g;
const NON_ALNUM_RE = /[^\p{L}\p{N}]+/gu;
const COMBINING_MARKS_RE = /[\u0300-\u036f]/g;

/**
 * Strips any directory prefix and the trailing file extension, replaces `_`, `-`, and `.` with
 * spaces, and collapses whitespace. Does NOT strip numeric suffixes so exact matches like
 * `Jaws 2.jpg` -> `Jaws 2` remain intact.
 */
export function stemOf(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const dot = base.lastIndexOf('.');
  const withoutExt = dot > 0 ? base.slice(0, dot) : base;
  return withoutExt.replace(/[_.-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Strips common trailing numeric, copy, year, and dimension suffixes (e.g. `(1)`, ` 1`,
 * ` 2024`, ` 800x600`, ` copy`, ` final`, ` v2`) for fuzzy matching only.
 */
export function stripFuzzySuffixes(stem: string): string {
  let s = stem.trim();
  const patterns = [
    /\s*\(\d+\)\s*$/,
    /\s+\d{2,4}\s*[x×]\s*\d{2,4}\s*$/i,
    /\s+\d{2,4}px\s*$/i,
    /\s+(?:19|20)\d{2}\s*$/,
    /\s+(?:copy|final|edit|edited|v\d+)\s*$/i,
    /\s+\d{1,3}\s*$/,
  ];
  let changed = true;
  while (changed) {
    changed = false;
    for (const re of patterns) {
      const next = s.replace(re, '').trim();
      if (next && next !== s) {
        s = next;
        changed = true;
      }
    }
  }
  return s;
}

/**
 * Normalizes a word or filename stem for matching: NFKD diacritic strip, lowercase, drop
 * apostrophes, keep alphanumeric + spaces, collapse whitespace, and strip a leading `the`/`a`/`an`.
 */
export function normMatchKey(s: string): string {
  const cleaned = s
    .normalize('NFKD')
    .replace(COMBINING_MARKS_RE, '')
    .toLowerCase()
    .replace(APOSTROPHE_RE, '')
    .replace(NON_ALNUM_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.replace(LEADING_ARTICLE_RE, '');
}

/** Levenshtein edit distance between two strings (with optional early-exit cap). */
function levenshtein(a: string, b: string, maxDist = Infinity): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const v = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function tokenJaccard(aTokens: readonly string[], bTokens: readonly string[]): number {
  if (!aTokens.length || !bTokens.length) return 0;
  const aSet = new Set(aTokens);
  const bSet = new Set(bTokens);
  let inter = 0;
  for (const t of aSet) if (bSet.has(t)) inter++;
  const union = aSet.size + bSet.size - inter;
  return union > 0 ? inter / union : 0;
}

/** True when `needle` appears inside `haystack` on whole-word (space) boundaries. */
function containsWholeWords(haystack: string, needle: string): boolean {
  if (!needle || needle.length > haystack.length) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

/**
 * Matches uploaded filenames to deck words in two passes:
 * 1. Exact normalized stem match (`normMatchKey(stemOf(file)) === normMatchKey(word)`), 1-to-1 greedy.
 * 2. Fuzzy match among remaining files & words: suffix-stripped exact, compact exact,
 *    token Jaccard >= 0.6, unambiguous whole-word containment (shorter >= 4 chars), or
 *    Levenshtein edit distance <= 2 (for stems >= 5 chars).
 * Never assigns two files to the same word automatically.
 */
export function matchFilesToWords(
  filenames: readonly string[],
  words: readonly string[],
): BulkMatch[] {
  const results: BulkMatch[] = filenames.map((filename, fileIndex) => ({
    fileIndex,
    filename,
    word: null,
    confidence: 'none',
  }));

  const wordInfos = words.map((word, index) => {
    const key = normMatchKey(word);
    return {
      index,
      word,
      rawLower: word.trim().toLowerCase(),
      key,
      compact: key.replace(/\s+/g, ''),
      tokens: key ? key.split(' ') : [],
    };
  });

  const fileInfos = filenames.map((filename, fileIndex) => {
    const stem = stemOf(filename);
    const key = normMatchKey(stem);
    const fuzzyStem = stripFuzzySuffixes(stem);
    const fuzzyKey = normMatchKey(fuzzyStem);
    return {
      fileIndex,
      filename,
      rawLower: stem.toLowerCase(),
      key,
      compact: key.replace(/\s+/g, ''),
      tokens: key ? key.split(' ') : [],
      fuzzyKey,
      fuzzyCompact: fuzzyKey.replace(/\s+/g, ''),
      fuzzyTokens: fuzzyKey ? fuzzyKey.split(' ') : [],
    };
  });

  const usedFiles = new Set<number>();
  const usedWords = new Set<number>();

  // Pass 1: Exact normalized stem match (1-to-1 greedy).
  for (const fi of fileInfos) {
    if (!fi.key) continue;
    let matchIdx = -1;
    for (const wi of wordInfos) {
      if (usedWords.has(wi.index) || wi.key !== fi.key) continue;
      if (matchIdx < 0 || wi.rawLower === fi.rawLower) {
        matchIdx = wi.index;
        if (wi.rawLower === fi.rawLower) break;
      }
    }
    if (matchIdx >= 0) {
      usedFiles.add(fi.fileIndex);
      usedWords.add(matchIdx);
      results[fi.fileIndex] = {
        fileIndex: fi.fileIndex,
        filename: fi.filename,
        word: wordInfos[matchIdx].word,
        confidence: 'exact',
      };
    }
  }

  // Pass 2: Fuzzy match among remaining files & words.
  const remFiles = fileInfos.filter((f) => !usedFiles.has(f.fileIndex) && (f.key || f.fuzzyKey));
  const remWords = wordInfos.filter((w) => !usedWords.has(w.index) && w.key);

  interface Candidate {
    fileIndex: number;
    wordIndex: number;
    score: number;
  }

  const allCandidates: Candidate[] = [];

  for (const fi of remFiles) {
    // Check unambiguous whole-word containment across remaining words for this file.
    const containedWords = remWords.filter((wi) => {
      const fKey = fi.fuzzyKey || fi.key;
      const shorterLen = Math.min(fKey.length, wi.key.length);
      if (shorterLen < 4) return false;
      return containsWholeWords(fKey, wi.key) || containsWholeWords(wi.key, fKey);
    });
    // Keep only maximal contained words (drop "Star" if "Star Wars" is also contained).
    const maximalContained = containedWords.filter(
      (w) => !containedWords.some((other) => other.index !== w.index && containsWholeWords(other.key, w.key)),
    );
    const containmentWordIdx = maximalContained.length === 1 ? maximalContained[0].index : -1;

    const perFile: Candidate[] = [];

    for (const wi of remWords) {
      let score = 0;

      // 2a. Suffix-stripped exact match (e.g. `jaws_1.jpg` -> `Jaws`, `avatar_2009.png` -> `Avatar`)
      if (fi.fuzzyKey && fi.fuzzyKey === wi.key) {
        score = Math.max(score, 0.95);
      }

      // 2b. Compact (space-stripped) exact match (e.g. `darthvader.jpg` -> `Darth Vader`)
      if (fi.compact.length >= 4 && fi.compact === wi.compact) {
        score = Math.max(score, 0.94);
      } else if (fi.fuzzyCompact.length >= 4 && fi.fuzzyCompact === wi.compact) {
        score = Math.max(score, 0.92);
      }

      // 2c. Token overlap (Jaccard >= 0.6)
      const jaccard = Math.max(
        tokenJaccard(fi.tokens, wi.tokens),
        tokenJaccard(fi.fuzzyTokens, wi.tokens),
      );
      if (jaccard >= 0.6) {
        score = Math.max(score, 0.70 + 0.20 * jaccard);
      }

      // 2d. Unambiguous whole-word containment
      if (wi.index === containmentWordIdx) {
        const fKey = fi.fuzzyKey || fi.key;
        const ratio = Math.min(fKey.length, wi.key.length) / Math.max(fKey.length, wi.key.length);
        score = Math.max(score, 0.60 + 0.20 * ratio);
      }

      // 2e. Levenshtein edit distance <= 2 for stems >= 5 chars
      if (wi.key.length >= 4) {
        const stemPairs: [string, string][] = [];
        if (fi.key.length >= 5) stemPairs.push([fi.key, wi.key]);
        if (fi.fuzzyKey.length >= 5 && fi.fuzzyKey !== fi.key) stemPairs.push([fi.fuzzyKey, wi.key]);
        if (fi.compact.length >= 5 && wi.compact.length >= 4) stemPairs.push([fi.compact, wi.compact]);
        if (fi.fuzzyCompact.length >= 5 && fi.fuzzyCompact !== fi.compact && wi.compact.length >= 4) {
          stemPairs.push([fi.fuzzyCompact, wi.compact]);
        }
        let bestDist = Infinity;
        for (const [a, b] of stemPairs) {
          const d = levenshtein(a, b, 2);
          if (d < bestDist) bestDist = d;
        }
        if (bestDist <= 1) score = Math.max(score, 0.76);
        else if (bestDist === 2) score = Math.max(score, 0.63);
      }

      if (score > 0) {
        perFile.push({ fileIndex: fi.fileIndex, wordIndex: wi.index, score });
      }
    }

    if (!perFile.length) continue;
    perFile.sort((a, b) => b.score - a.score || a.wordIndex - b.wordIndex);
    // If two remaining words tie at the exact top score for this file, treat as ambiguous.
    if (perFile.length >= 2 && Math.abs(perFile[0].score - perFile[1].score) < 1e-6) continue;
    allCandidates.push(...perFile);
  }

  allCandidates.sort(
    (a, b) => b.score - a.score || a.fileIndex - b.fileIndex || a.wordIndex - b.wordIndex,
  );

  for (const c of allCandidates) {
    if (usedFiles.has(c.fileIndex) || usedWords.has(c.wordIndex)) continue;
    usedFiles.add(c.fileIndex);
    usedWords.add(c.wordIndex);
    results[c.fileIndex] = {
      fileIndex: c.fileIndex,
      filename: filenames[c.fileIndex],
      word: wordInfos[c.wordIndex].word,
      confidence: 'fuzzy',
    };
  }

  return results;
}

/** True when a file is a supported raster image within the raw byte limit (never SVG). */
export function isSelectableCardPicFile(file: Blob): boolean {
  if (file.size <= 0 || file.size > THUMB_MAX_INPUT_BYTES) return false;
  if (isSvgBlob(file)) return false;
  if (file.type && !file.type.startsWith('image/')) return false;
  return true;
}

async function decodeImage(
  file: Blob,
): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // Fall through to <img> decoding for formats createImageBitmap cannot handle.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function encodeCardCanvas(canvas: HTMLCanvasElement, quality = 0.82): string {
  const webp = canvas.toDataURL('image/webp', quality);
  let out = webp.startsWith('data:image/webp;') && isCardPicDataUrl(webp)
    ? webp
    : canvas.toDataURL('image/jpeg', quality);
  if (!isCardPicDataUrl(out)) out = canvas.toDataURL('image/jpeg', 0.6);
  if (!isCardPicDataUrl(out)) out = canvas.toDataURL('image/jpeg', 0.45);
  if (!isCardPicDataUrl(out)) throw new Error('That picture could not be compressed small enough.');
  return out;
}

/**
 * Decodes an image file, center-crops it to 4:3 (<= 640x480, never upscaled), encodes WebP with
 * JPEG fallback, and strictly validates against `isCardPicDataUrl` (<= 220,000 chars).
 */
export async function cropFileToCardPic(file: Blob): Promise<string> {
  if (file.size <= 0) throw new Error('That picture is empty.');
  if (file.size > THUMB_MAX_INPUT_BYTES) throw new Error('That picture is too large (20 MB max).');
  if (isSvgBlob(file)) throw new Error(SVG_UNSUPPORTED);
  if (file.type && !file.type.startsWith('image/')) throw new Error('Please choose a picture file.');

  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw new Error('That file could not be read as a picture.');
  }

  try {
    const crop = cardPicCrop(decoded.width, decoded.height);
    if (!crop) throw new Error('That picture has an invalid size.');
    const canvas = document.createElement('canvas');
    canvas.width = crop.outW;
    canvas.height = crop.outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser could not frame the picture.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, crop.outW, crop.outH);
    return encodeCardCanvas(canvas, 0.82);
  } finally {
    decoded.close();
  }
}

// ---------------------------------------------------------------------------------------------
// Local 4:3 cover art renderer for individual Heads Down. cards (reuses palettes/patterns/emojis).

function drawCardPattern(
  ctx: CanvasRenderingContext2D,
  pattern: PatternId,
  palette: CoverPalette,
  w: number,
  h: number,
) {
  ctx.save();
  if (pattern === 'glow') {
    const g1 = ctx.createRadialGradient(w * 0.22, h * 0.2, 0, w * 0.22, h * 0.2, w * 0.56);
    g1.addColorStop(0, `${palette.accent}66`);
    g1.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.82, h * 0.84, 0, w * 0.82, h * 0.84, w * 0.48);
    g2.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    g2.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(2, h * 0.012);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.5, h * 0.36, 0, Math.PI * 2);
    ctx.stroke();
  } else if (pattern === 'stripes') {
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 4);
    const span = Math.max(w, h);
    const step = Math.max(28, Math.round(span / 10));
    const band = Math.round(step * 0.42);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    for (let x = -span; x <= span; x += step) {
      ctx.fillRect(x, -span, band, span * 2);
    }
  } else if (pattern === 'dots') {
    const step = Math.max(26, Math.round(h / 9));
    const radius = Math.max(3.5, h * 0.017);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (let row = 0, y = step * 0.5; y < h + step; row++, y += step) {
      const offset = row % 2 === 0 ? 0 : step * 0.5;
      for (let x = offset; x < w + step; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === 'waves') {
    const bands = [
      { y: 0.72, amp: 0.06, alpha: 0.16, phase: 0 },
      { y: 0.52, amp: 0.055, alpha: 0.11, phase: 1.4 },
      { y: 0.28, amp: 0.045, alpha: 0.08, phase: 2.8 },
    ];
    for (const b of bands) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += Math.max(8, w / 36)) {
        const y = h * b.y + Math.sin((x / w) * Math.PI * 2 + b.phase) * h * b.amp;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha})`;
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawCardEmojis(ctx: CanvasRenderingContext2D, emojis: string[], w: number, h: number) {
  const list = emojis.slice(0, 3);
  if (!list.length) return;
  type Placement = { glyph: string; x: number; y: number; scale: number; rot: number };
  const placements: Placement[] =
    list.length === 1
      ? [{ glyph: list[0], x: 0.5, y: 0.52, scale: 0.5, rot: 0 }]
      : list.length === 2
        ? [
            { glyph: list[1], x: 0.65, y: 0.36, scale: 0.29, rot: 0.14 },
            { glyph: list[0], x: 0.42, y: 0.56, scale: 0.44, rot: -0.1 },
          ]
        : [
            { glyph: list[1], x: 0.27, y: 0.31, scale: 0.24, rot: -0.16 },
            { glyph: list[2], x: 0.74, y: 0.72, scale: 0.24, rot: 0.16 },
            { glyph: list[0], x: 0.5, y: 0.53, scale: 0.42, rot: 0 },
          ];

  for (const item of placements) {
    ctx.save();
    ctx.translate(w * item.x, h * item.y);
    if (item.rot) ctx.rotate(item.rot);
    ctx.font = `${Math.round(h * item.scale)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = Math.round(h * 0.045);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(h * 0.02);
    ctx.fillText(item.glyph, 0, 0);
    ctx.restore();
  }
}

/**
 * Renders a 4:3 (`640×480`) local cover art card picture onto an offscreen canvas and returns
 * a validated `isCardPicDataUrl` WebP/JPEG data URL.
 */
export async function renderCardCoverPic(spec: CoverSpec): Promise<string> {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw new Error('This browser cannot render cover art.');
  }
  const palette = paletteFor(spec.palette);
  const pattern: PatternId = spec.pattern === 'stripes' || spec.pattern === 'dots' || spec.pattern === 'waves' ? spec.pattern : 'glow';
  const emojis = spec.emojis.filter(isEmojiGrapheme).slice(0, 3);

  const canvas = document.createElement('canvas');
  canvas.width = CARD_PIC_W;
  canvas.height = CARD_PIC_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not create cover art.');

  const bg = ctx.createLinearGradient(0, 0, CARD_PIC_W, CARD_PIC_H);
  bg.addColorStop(0, palette.from);
  bg.addColorStop(1, palette.to);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_PIC_W, CARD_PIC_H);

  drawCardPattern(ctx, pattern, palette, CARD_PIC_W, CARD_PIC_H);

  const vignette = ctx.createRadialGradient(
    CARD_PIC_W * 0.5, CARD_PIC_H * 0.5, CARD_PIC_H * 0.28,
    CARD_PIC_W * 0.5, CARD_PIC_H * 0.5, CARD_PIC_W * 0.68,
  );
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, CARD_PIC_W, CARD_PIC_H);

  drawCardEmojis(ctx, emojis.length > 0 ? emojis : ['🎉'], CARD_PIC_W, CARD_PIC_H);

  return encodeCardCanvas(canvas, 0.85);
}
