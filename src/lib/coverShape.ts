// What a designed pack cover is: a palette, a pattern and one to three emojis, a few dozen bytes. The
// phone draws it (coverArt.ts, PackPicture.svelte), a pack file and the Community library carry it,
// and the wizard server checks it with `readCover` too. Photos are never part of it. Pure, no imports.

export const COVER_PALETTES = [
  { id: 'sunset', label: 'Sunset', from: '#ff6b4a', to: '#c92a6a', accent: '#ffd166' },
  { id: 'ocean', label: 'Ocean', from: '#0ea5e9', to: '#1d4ed8', accent: '#67e8f9' },
  { id: 'forest', label: 'Forest', from: '#10b981', to: '#047857', accent: '#a7f3d0' },
  { id: 'berry', label: 'Berry', from: '#ec4899', to: '#7e22ce', accent: '#fbcfe8' },
  { id: 'gold', label: 'Gold', from: '#f59e0b', to: '#b45309', accent: '#fef08a' },
  { id: 'midnight', label: 'Midnight', from: '#312e81', to: '#0f172a', accent: '#818cf8' },
  { id: 'coral', label: 'Coral', from: '#fb7185', to: '#ea580c', accent: '#fed7aa' },
  { id: 'violet', label: 'Violet', from: '#8b5cf6', to: '#4c1d95', accent: '#ddd6fe' },
] as const;

export type CoverPalette = (typeof COVER_PALETTES)[number];
export type PaletteId = CoverPalette['id'];

export const COVER_PATTERNS = ['glow', 'stripes', 'dots', 'waves'] as const;
export type PatternId = (typeof COVER_PATTERNS)[number];

export const PATTERN_LABELS: Record<PatternId, string> = {
  glow: 'Glow',
  stripes: 'Stripes',
  dots: 'Dots',
  waves: 'Waves',
};

export interface CoverSpec {
  palette: PaletteId;
  pattern: PatternId;
  emojis: string[];
  title?: string;
}

export const PALETTE_IDS = new Set<string>(COVER_PALETTES.map((p) => p.id));
export const PATTERN_IDS = new Set<string>(COVER_PATTERNS);

export const MAX_EMOJIS = 3;
const MAX_GRAPHEME_LEN = 16;

const EMOJI_CP = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}]+$/u;
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/u;
const FLAG_RE = /^\p{Regional_Indicator}{2}$/u;
const HAS_PIC_RE = /\p{Extended_Pictographic}/u;

const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'grapheme' })
  : null;

const SKIN_TONE_RE = /^\p{Emoji_Modifier}$/u;
const RI_RE = /^\p{Regional_Indicator}$/u;

export function splitGraphemes(text: string): string[] {
  if (segmenter) return [...segmenter.segment(text)].map((s) => s.segment);
  const cps = Array.from(text);
  const out: string[] = [];
  for (let i = 0; i < cps.length; i++) {
    const ch = cps[i];
    const prev = out.length > 0 ? out[out.length - 1] : '';
    if (ch === '\u200D' && prev && i + 1 < cps.length) {
      out[out.length - 1] = prev + ch + cps[++i];
    } else if ((ch === '\uFE0F' || ch === '\uFE0E' || ch === '\u20E3' || SKIN_TONE_RE.test(ch)) && prev) {
      out[out.length - 1] = prev + ch;
    } else if (RI_RE.test(ch) && prev && RI_RE.test(prev)) {
      out[out.length - 1] = prev + ch;
    } else {
      out.push(ch);
    }
  }
  return out;
}

/** True when a single grapheme cluster is a safe, bounded emoji (never ASCII text/HTML/URLs). */
export function isEmojiGrapheme(grapheme: string): boolean {
  if (!grapheme || grapheme.length > MAX_GRAPHEME_LEN) return false;
  if (KEYCAP_RE.test(grapheme) || FLAG_RE.test(grapheme)) return true;
  return HAS_PIC_RE.test(grapheme) && EMOJI_CP.test(grapheme);
}

/** Only retain an allowlisted design. Copy the fields into plain data for IndexedDB,
 * including when the editor supplied a reactive proxy. */
export function readCover(value: unknown): CoverSpec | undefined {
  if (!value || typeof value !== 'object') return;
  const { palette, pattern, emojis } = value as Partial<CoverSpec>;
  if (!palette || !PALETTE_IDS.has(palette) || !pattern || !PATTERN_IDS.has(pattern)
    || !Array.isArray(emojis) || !emojis.length || emojis.length > MAX_EMOJIS) return;
  const glyphs = [...emojis];
  if (glyphs.some(g => typeof g !== 'string' || !isEmojiGrapheme(g) || splitGraphemes(g).length !== 1)) return;
  return { palette, pattern, emojis: glyphs };
}

/** A design in one short text: equal designs, equal texts; '' for none. */
export const coverKey = (cover: CoverSpec | undefined): string => (cover ? `${cover.palette}|${cover.pattern}|${cover.emojis.join('')}` : '');
