// Procedural local cover art generator and Fizzwick cover-idea helper.
// Pack pictures keep the design locally so the same native emoji render in previews and lists.
// The raster renderer is for callers that need a standalone image.
import { streamLines } from './claude';
import { isThumbDataUrl, THUMB_PX } from './thumbResize';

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

const PALETTE_MAP: Record<PaletteId, CoverPalette> = Object.fromEntries(
  COVER_PALETTES.map((p) => [p.id, p]),
) as Record<PaletteId, CoverPalette>;

const PALETTE_IDS = new Set<string>(COVER_PALETTES.map((p) => p.id));
const PATTERN_IDS = new Set<string>(COVER_PATTERNS);

const MAX_EMOJIS = 3;
const MAX_LINE_CHARS = 120;
const MAX_EMOJI_PART_CHARS = 64;
const MAX_GRAPHEME_LEN = 16;

const EMOJI_CP = /^[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D\uFE0E\uFE0F\u{E0020}-\u{E007F}]+$/u;
const KEYCAP_RE = /^[0-9#*]\uFE0F?\u20E3$/u;
const FLAG_RE = /^\p{Regional_Indicator}{2}$/u;
const HAS_PIC_RE = /\p{Extended_Pictographic}/u;
const WHITESPACE_RE = /^\s+$/;
const LIST_PREFIX_RE = /^\s*(?:[-*•–—]|\d+[.)])\s+/;

const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'grapheme' })
  : null;

const SKIN_TONE_RE = /^\p{Emoji_Modifier}$/u;
const RI_RE = /^\p{Regional_Indicator}$/u;

function splitGraphemes(text: string): string[] {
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

/** Extracts up to `max` valid emoji graphemes from free-form input (used for inputs and fallbacks). */
export function extractEmojis(input: string | undefined, max = MAX_EMOJIS): string[] {
  if (!input || max <= 0) return [];
  const out: string[] = [];
  for (const g of splitGraphemes(input)) {
    if (isEmojiGrapheme(g)) {
      out.push(g);
      if (out.length >= max) break;
    }
  }
  return out;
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

/** Looks up a palette by allowlisted id, falling back to `violet`. */
export function paletteFor(id: PaletteId): CoverPalette {
  return PALETTE_IDS.has(id) ? PALETTE_MAP[id] : PALETTE_MAP.violet;
}

/** Deterministic FNV-1a 32-bit hash for strings. */
function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG for optional seeded `randomCover`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface KeywordTheme {
  match: RegExp;
  palette: PaletteId;
  pattern: PatternId;
  emojis: readonly string[];
}

const KEYWORD_THEMES: readonly KeywordTheme[] = [
  { match: /\b(space|galaxy|star|stars|planet|astron|sci-?fi|alien|cosmos|rocket|moon)\b/i, palette: 'midnight', pattern: 'dots', emojis: ['🚀', '🪐', '✨'] },
  { match: /\b(movie|movies|film|films|cinema|hollywood|oscar|actor|actress|tv|show|shows|series|netflix|sitcom|anime)\b/i, palette: 'sunset', pattern: 'stripes', emojis: ['🎬', '🍿'] },
  { match: /\b(food|foods|cook|cooking|chef|dinner|brunch|breakfast|lunch|pizza|taco|sushi|snack|bakery|dessert|drink|drinks|cocktail|coffee|restaurant)\b/i, palette: 'coral', pattern: 'dots', emojis: ['🍕', '🌮', '🍩'] },
  { match: /\b(music|song|songs|band|bands|singer|pop|rock|rap|hip-?hop|karaoke|concert|album|playlist|taylor|jazz|disco)\b/i, palette: 'berry', pattern: 'waves', emojis: ['🎵', '🎤', '🎧'] },
  { match: /\b(sport|sports|football|basketball|soccer|baseball|tennis|hockey|golf|olympic|olympics|nfl|nba|mlb|fitness|gym)\b/i, palette: 'forest', pattern: 'stripes', emojis: ['🏆', '⚽', '🏀'] },
  { match: /\b(animal|animals|pet|pets|dog|dogs|cat|cats|zoo|wildlife|nature|jungle|ocean|sea|fish|bird|dino|dinosaur)\b/i, palette: 'forest', pattern: 'waves', emojis: ['🦊', '🐾', '🌿'] },
  { match: /\b(travel|world|country|countries|city|cities|geography|vacation|beach|island|road ?trip|europe|asia|map|flight)\b/i, palette: 'ocean', pattern: 'waves', emojis: ['✈️', '🌍', '🏖️'] },
  { match: /\b(college|school|campus|dorm|university|uni|finals|class|study|grad|frat|sorority|student|homework)\b/i, palette: 'gold', pattern: 'stripes', emojis: ['🎓', '📚', '☕'] },
  { match: /\b(retro|vintage|nostalgia|classic|throwback|80s|90s|2000s|00s|cartoon|cartoons|arcade|pixel|vhs|cassette)\b/i, palette: 'violet', pattern: 'stripes', emojis: ['🕹️', '📼', '✨'] },
  { match: /\b(game|games|gaming|video ?game|board ?game|nintendo|mario|pokemon|zelda|minecraft|rpg|dnd)\b/i, palette: 'violet', pattern: 'dots', emojis: ['🎮', '🎲', '⚡'] },
  { match: /\b(horror|spooky|halloween|scary|ghost|monster|vampire|zombie|murder|mystery|crime|thriller)\b/i, palette: 'midnight', pattern: 'glow', emojis: ['👻', '🕯️', '🦇'] },
  { match: /\b(hero|heroes|marvel|dc|comic|comics|superhero|villain|fantasy|magic|wizard|dragon)\b/i, palette: 'sunset', pattern: 'glow', emojis: ['⚡', '🦸', '✨'] },
  { match: /\b(after ?dark|spicy|dating|romance|love|flirt|crush|valentine|wedding|bachelor|bachelorette)\b/i, palette: 'berry', pattern: 'glow', emojis: ['🔥', '💘', '🍸'] },
  { match: /\b(holiday|christmas|xmas|winter|snow|new ?year|summer|spring|autumn|fall|birthday|celebrat)\b/i, palette: 'gold', pattern: 'glow', emojis: ['🎉', '✨', '🥂'] },
  { match: /\b(science|history|tech|math|book|books|art|museum|trivia|quiz|brain|smart)\b/i, palette: 'ocean', pattern: 'dots', emojis: ['🧠', '💡', '🔭'] },
];

const PARTY_GLYPHS: readonly (readonly string[])[] = [
  ['🎉', '✨'],
  ['🪩', '✨'],
  ['🔥', '⚡'],
  ['🎭', '🌟'],
  ['🎲', '🃏'],
  ['🎈', '🎊'],
  ['⚡', '💥'],
  ['🌟', '🎯'],
  ['🎪', '✨'],
  ['🥳', '🎶'],
];

const SHUFFLE_EMOJIS: readonly (readonly string[])[] = [
  ['🎉', '✨'],
  ['🚀', '🪐'],
  ['🎬', '🍿'],
  ['🍕', '🔥'],
  ['🎵', '🪩'],
  ['🏆', '⚡'],
  ['🕹️', '✨'],
  ['🌴', '🌊'],
  ['🦊', '🌿'],
  ['🎭', '🌟'],
  ['🎲', '🃏'],
  ['👻', '🌙'],
  ['🧠', '💡'],
  ['🎓', '☕'],
  ['💘', '✨'],
  ['🍩', '🌈'],
  ['🎸', '🔥'],
  ['✈️', '🌍'],
];

/**
 * Deterministically picks a fitting palette, pattern, and 1–3 emojis for a pack name & optional emoji.
 * Never makes network calls.
 */
export function defaultCoverFor(packName?: string, packEmoji?: string): CoverSpec {
  const cleanName = (packName ?? '').trim();
  const h = hashString(cleanName.toLowerCase());
  const theme = cleanName ? KEYWORD_THEMES.find((t) => t.match.test(cleanName)) : undefined;
  const givenEmojis = extractEmojis(packEmoji, MAX_EMOJIS);

  const palette: PaletteId = theme
    ? theme.palette
    : COVER_PALETTES[h % COVER_PALETTES.length].id;

  const pattern: PatternId = theme
    ? theme.pattern
    : COVER_PATTERNS[(h >>> 4) % COVER_PATTERNS.length];

  const emojis = givenEmojis.length > 0
    ? givenEmojis
    : theme
      ? [...theme.emojis]
      : [...PARTY_GLYPHS[(h >>> 8) % PARTY_GLYPHS.length]];

  return { palette, pattern, emojis };
}

/** Picks a fresh palette + pattern + emoji combo for the Shuffle button (deterministic when `seed` is given). */
export function randomCover(seed?: number): CoverSpec {
  const rand = typeof seed === 'number' && Number.isFinite(seed) ? mulberry32(seed) : Math.random;
  const palette = COVER_PALETTES[Math.floor(rand() * COVER_PALETTES.length)].id;
  const pattern = COVER_PATTERNS[Math.floor(rand() * COVER_PATTERNS.length)];
  const emojis = [...SHUFFLE_EMOJIS[Math.floor(rand() * SHUFFLE_EMOJIS.length)]];
  return { palette, pattern, emojis };
}

/**
 * Pure CSS `background` value mirroring `renderCoverSpec`'s palette + geometric pattern
 * for instantaneous, zero-flicker live previews (no SVG or external URLs).
 */
export function coverBackdropCss(spec: Pick<CoverSpec, 'palette' | 'pattern'>): string {
  const p = paletteFor(spec.palette);
  const base = `linear-gradient(135deg, ${p.from} 0%, ${p.to} 100%)`;
  const vignette = 'radial-gradient(circle at 50% 50%, rgba(0, 0, 0, 0) 48%, rgba(0, 0, 0, 0.28) 100%)';

  if (spec.pattern === 'stripes') {
    const stripes = 'repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.14) 0 10px, transparent 10px 24px)';
    return `${vignette}, ${stripes}, ${base}`;
  }
  if (spec.pattern === 'dots') {
    const dots = 'radial-gradient(rgba(255, 255, 255, 0.22) 2.2px, transparent 2.8px)';
    return `${vignette}, ${dots}, ${base}`;
  }
  if (spec.pattern === 'waves') {
    const w1 = 'radial-gradient(120% 55% at 50% 108%, rgba(255, 255, 255, 0.16) 0 48%, transparent 50%)';
    const w2 = 'radial-gradient(120% 55% at 50% 82%, rgba(255, 255, 255, 0.11) 0 46%, transparent 48%)';
    const w3 = 'radial-gradient(120% 55% at 50% 18%, rgba(255, 255, 255, 0.10) 0 42%, transparent 44%)';
    return `${vignette}, ${w1}, ${w2}, ${w3}, ${base}`;
  }
  // 'glow'
  const orb1 = `radial-gradient(circle at 22% 20%, ${p.accent}59 0%, transparent 56%)`;
  const orb2 = 'radial-gradient(circle at 82% 84%, rgba(255, 255, 255, 0.2) 0%, transparent 50%)';
  return `${vignette}, ${orb1}, ${orb2}, ${base}`;
}

/** Background size paired with `coverBackdropCss` so dots tile crisply. */
export function coverBackdropSize(pattern: PatternId): string {
  return pattern === 'dots' ? '100% 100%, 16px 16px, 100% 100%' : '100% 100%';
}

function drawPattern(ctx: CanvasRenderingContext2D, pattern: PatternId, palette: CoverPalette, size: number) {
  ctx.save();
  if (pattern === 'glow') {
    const g1 = ctx.createRadialGradient(size * 0.22, size * 0.2, 0, size * 0.22, size * 0.2, size * 0.62);
    g1.addColorStop(0, `${palette.accent}66`);
    g1.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, size, size);

    const g2 = ctx.createRadialGradient(size * 0.82, size * 0.84, 0, size * 0.82, size * 0.84, size * 0.52);
    g2.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    g2.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(2, size * 0.012);
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.36, 0, Math.PI * 2);
    ctx.stroke();
  } else if (pattern === 'stripes') {
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-Math.PI / 4);
    const step = Math.max(24, Math.round(size / 9));
    const band = Math.round(step * 0.42);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    for (let x = -size; x <= size; x += step) {
      ctx.fillRect(x, -size, band, size * 2);
    }
  } else if (pattern === 'dots') {
    const step = Math.max(22, Math.round(size / 9));
    const radius = Math.max(3, size * 0.017);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    for (let row = 0, y = step * 0.5; y < size + step; row++, y += step) {
      const offset = row % 2 === 0 ? 0 : step * 0.5;
      for (let x = offset; x < size + step; x += step) {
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
      ctx.moveTo(0, size);
      for (let x = 0; x <= size; x += Math.max(6, size / 32)) {
        const y = size * b.y + Math.sin((x / size) * Math.PI * 2 + b.phase) * size * b.amp;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(size, size);
      ctx.closePath();
      ctx.fillStyle = `rgba(255, 255, 255, ${b.alpha})`;
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawEmojis(ctx: CanvasRenderingContext2D, emojis: string[], size: number) {
  const list = emojis.slice(0, MAX_EMOJIS);
  if (list.length === 0) return;

  type Placement = { glyph: string; x: number; y: number; scale: number; rot: number };
  const placements: Placement[] =
    list.length === 1
      ? [{ glyph: list[0], x: 0.5, y: 0.52, scale: 0.48, rot: 0 }]
      : list.length === 2
        ? [
            { glyph: list[1], x: 0.68, y: 0.36, scale: 0.27, rot: 0.14 },
            { glyph: list[0], x: 0.42, y: 0.56, scale: 0.42, rot: -0.1 },
          ]
        : [
            { glyph: list[1], x: 0.25, y: 0.3, scale: 0.22, rot: -0.16 },
            { glyph: list[2], x: 0.76, y: 0.73, scale: 0.22, rot: 0.16 },
            { glyph: list[0], x: 0.5, y: 0.53, scale: 0.4, rot: 0 },
          ];

  for (const item of placements) {
    ctx.save();
    ctx.translate(size * item.x, size * item.y);
    if (item.rot) ctx.rotate(item.rot);
    ctx.font = `${Math.round(size * item.scale)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = Math.round(size * 0.045);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(size * 0.02);
    ctx.fillText(item.glyph, 0, 0);
    ctx.restore();
  }
}

/**
 * Renders a `CoverSpec` onto an offscreen square canvas and returns a validated `image/webp`
 * (or fallback `image/jpeg`) data URL suitable for `packThumbs`.
 */
export async function renderCoverSpec(spec: CoverSpec, size = THUMB_PX): Promise<string> {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    throw new Error('This browser cannot render cover art.');
  }
  const out = Number.isFinite(size) ? Math.max(64, Math.min(THUMB_PX, Math.round(size))) : THUMB_PX;
  const palette = paletteFor(spec.palette);
  const pattern: PatternId = PATTERN_IDS.has(spec.pattern) ? spec.pattern : 'glow';
  const emojis = spec.emojis.filter(isEmojiGrapheme).slice(0, MAX_EMOJIS);

  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser could not create cover art.');

  // 1. Diagonal gradient backdrop
  const bg = ctx.createLinearGradient(0, 0, out, out);
  bg.addColorStop(0, palette.from);
  bg.addColorStop(1, palette.to);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, out, out);

  // 2. Geometric pattern overlay
  drawPattern(ctx, pattern, palette, out);

  // 3. Subtle edge vignette
  const vignette = ctx.createRadialGradient(out * 0.5, out * 0.5, out * 0.28, out * 0.5, out * 0.5, out * 0.72);
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.28)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, out, out);

  // 4. Cleanly composed emojis
  drawEmojis(ctx, emojis.length > 0 ? emojis : ['🎉'], out);

  // 5. Encode matching thumbResize.ts (webp with jpeg fallback) and strictly validate
  const webp = canvas.toDataURL('image/webp', 0.85);
  const encoded = webp.startsWith('data:image/webp;') && isThumbDataUrl(webp)
    ? webp
    : canvas.toDataURL('image/jpeg', 0.85);
  if (!isThumbDataUrl(encoded)) {
    const smaller = canvas.toDataURL('image/jpeg', 0.6);
    if (!isThumbDataUrl(smaller)) throw new Error('Could not encode cover art.');
    return smaller;
  }
  return encoded;
}

/**
 * Strictly parses a pipe-separated Fizzwick cover line: `palette | pattern | emoji1 emoji2`.
 * Allowlists palette & pattern, accepts 1–3 pure emoji graphemes (capping >3 to 3), and rejects
 * any arbitrary text, HTML, URLs, or malformed lines.
 */
export function parseCoverSpec(line: string): CoverSpec | null {
  if (typeof line !== 'string') return null;
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > MAX_LINE_CHARS) return null;
  // Reject HTML / URL injection up front.
  if (/[<>]|https?:\/\/|data:|javascript:/i.test(trimmed)) return null;

  const cleaned = trimmed.replace(LIST_PREFIX_RE, '').trim();
  const parts = cleaned.split('|');
  if (parts.length !== 3) return null;

  const palette = parts[0].trim().toLowerCase();
  const pattern = parts[1].trim().toLowerCase();
  const emojiPart = parts[2].trim();

  if (!PALETTE_IDS.has(palette) || !PATTERN_IDS.has(pattern)) return null;
  if (!emojiPart || emojiPart.length > MAX_EMOJI_PART_CHARS) return null;

  const graphemes = splitGraphemes(emojiPart).filter((g) => !WHITESPACE_RE.test(g));
  if (graphemes.length === 0) return null;

  // Every non-whitespace grapheme in the emoji column must be a genuine emoji (no words, punctuation, or tags).
  for (const g of graphemes) {
    if (!isEmojiGrapheme(g)) return null;
  }

  return {
    palette: palette as PaletteId,
    pattern: pattern as PatternId,
    emojis: graphemes.slice(0, MAX_EMOJIS),
  };
}

/** Builds the system and user prompt asking Fizzwick for 3 distinct cover specs. */
export function coverSuggestPrompt(packName?: string, packEmoji?: string): { system: string; prompt: string } {
  const palettes = COVER_PALETTES.map((p) => p.id).join(', ');
  const patterns = COVER_PATTERNS.join(', ');
  const system = [
    'You design square cover art icons for party game packs.',
    'Output EXACTLY 3 lines and nothing else (no numbering, no headers, no explanations).',
    'Each line MUST use this exact format:',
    'palette | pattern | emojis',
    `Allowed palettes (use exact lowercase id): ${palettes}.`,
    `Allowed patterns (use exact lowercase id): ${patterns}.`,
    'Emojis: 1 to 3 fitting emojis separated by spaces (emojis only, no words or punctuation).',
    'Make the 3 options feel visually distinct (different palettes and patterns).',
  ].join('\n');

  const safeName = (packName ?? '').replace(/[\r\n|<>]/g, ' ').trim().slice(0, 80) || 'Party Pack';
  const safeEmoji = extractEmojis(packEmoji, 2).join(' ');
  const prompt = safeEmoji
    ? `Suggest 3 distinct cover art combos for a party game pack named "${safeName}" (current icon: ${safeEmoji}).`
    : `Suggest 3 distinct cover art combos for a party game pack named "${safeName}".`;

  return { system, prompt };
}

export interface SuggestCoversOptions {
  packName?: string;
  packEmoji?: string;
  /** Defaults to `true` (fail-closed) so private packs never hit shared-data keys. */
  isPrivate?: boolean;
  signal?: AbortSignal;
  /** Optional callback fired as each validated suggestion streams in. */
  onIdea?: (spec: CoverSpec) => void;
}

const specKey = (s: CoverSpec) => `${s.palette}|${s.pattern}|${s.emojis.join('')}`;

/**
 * Streams up to 3 validated cover art ideas from Fizzwick (`tier: 'fast'`, `maxTokens: 256`,
 * fail-closed `isPrivate: isPrivate ?? true`).
 */
export async function suggestCovers(opts: SuggestCoversOptions): Promise<CoverSpec[]> {
  const { system, prompt } = coverSuggestPrompt(opts.packName, opts.packEmoji);
  const results: CoverSpec[] = [];
  const seen = new Set<string>();

  await streamLines({
    system,
    prompt,
    tier: 'fast',
    maxTokens: 256,
    isPrivate: opts.isPrivate ?? true,
    signal: opts.signal,
    onLine(line) {
      if (results.length >= 3) return;
      const spec = parseCoverSpec(line);
      if (!spec) return;
      const key = specKey(spec);
      if (seen.has(key)) return;
      seen.add(key);
      results.push(spec);
      opts.onIdea?.(spec);
    },
  });

  return results;
}
