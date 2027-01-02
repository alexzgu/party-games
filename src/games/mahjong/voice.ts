// English & Cantonese (廣東話) voice callout system for Hong Kong Mahjong.
// Styles:
//   - 'device' (default): OS Web Speech API (instant, zero network, clean 6-voice EN picker + 2-option HK/ZH picker).
//   - 'studio': optional neural audio pack (`public/audio/mahjong/manifest.json`) for all 42 cues, falling back to OS speech.
//   - 'custom': user-recorded/uploaded clips -> optional studio pack -> OS speech fallback.
// Zero sfx chimes; safe in Node/SSR/restricted browsers; respects global sound mute and page visibility.
import { settings } from '../../lib/settings.svelte';
import { audioContext } from '../../lib/sound';
import { load, save } from '../../lib/storage';
import { mahjongBgm } from './bgm';
import type { ActionKind } from './logic';
import { tileCalloutText, tileSpriteKey } from './tileVoice';
import { validTileKind, type TileKind } from './tiles';
import { hasClip, playClip, stopActiveClip } from './voiceClips';

export type VoiceMode = 'off' | 'en' | 'yue';

export type VoiceStyle = 'device' | 'studio' | 'custom';

export type YueAccent = 'hk' | 'zh';

export type CalloutKind = 'chow' | 'pong' | 'kong' | 'tenpai' | 'win' | 'tsumo' | 'robKong' | 'draw';

export interface VoicePrefs {
  mode: VoiceMode;
  style: VoiceStyle;
  announceTiles: boolean;
  enVoice: string;
  yueAccent: YueAccent;
  rate: number;
  pitch: number;
  useCustomClips: boolean;
}

export interface CalloutCopy {
  yue: string;
  en: string;
  display: string;
}

export interface VoiceGroup {
  label: string;
  voices: SpeechSynthesisVoice[];
}

export interface VoiceCatalog {
  en: SpeechSynthesisVoice[];
  yue: SpeechSynthesisVoice[];
  enGroups: VoiceGroup[];
  yueGroups: VoiceGroup[];
  hasCantonese: boolean;
  hasMandarin: boolean;
  bestHkVoice: SpeechSynthesisVoice | null;
  bestZhVoice: SpeechSynthesisVoice | null;
  totalRawCount: number;
}

interface PackManifest {
  yue?: Partial<Record<string, string>>;
  en?: Partial<Record<string, string>>;
  files?: string[];
}

const KEY = 'mahjong:voice';
const MODES: readonly VoiceMode[] = ['off', 'en', 'yue'];
const STYLES: readonly VoiceStyle[] = ['device', 'studio', 'custom'];
const CALLOUT_SET = new Set<string>(['chow', 'pong', 'kong', 'tenpai', 'win', 'tsumo', 'robKong', 'draw']);
const MAX_CURATED_EN_VOICES = 6;

const NOVELTY_VOICES = new Set([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'good news',
  'jester',
  'organ',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
  'fred',
  'junior',
  'kathy',
  'ralph',
  'eddy',
  'flo',
  'grandma',
  'grandpa',
  'reed',
  'rocko',
  'sandy',
  'shelley',
]);

export const MIN_RATE = 0.7;
export const MAX_RATE = 1.4;
export const MIN_PITCH = 0.7;
export const MAX_PITCH = 1.4;

export const DEFAULT_VOICE: VoicePrefs = {
  mode: 'en',
  style: 'device',
  announceTiles: true,
  enVoice: '',
  yueAccent: 'hk',
  rate: 1.05,
  pitch: 1.0,
  useCustomClips: false,
};

export const CALLOUTS: Readonly<Record<CalloutKind, CalloutCopy>> = {
  chow: { yue: '上', en: 'Chow', display: '上 · Chow' },
  pong: { yue: '碰', en: 'Pong', display: '碰 · Pong' },
  kong: { yue: '槓', en: 'Kong', display: '槓 · Kong' },
  tenpai: { yue: '叫糊', en: 'Ready', display: '叫糊 · Ready' },
  win: { yue: '食糊', en: 'Mahjong', display: '食糊 · Mahjong' },
  tsumo: { yue: '自摸', en: 'Self-draw', display: '自摸 · Self-draw' },
  robKong: { yue: '搶槓', en: 'Rob the Kong', display: '搶槓 · Rob Kong' },
  draw: { yue: '流局', en: 'Draw', display: '流局 · Draw' },
};

const clamp = (n: unknown, min: number, max: number, fallback: number): number => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.round(Math.max(min, Math.min(max, n)) * 100) / 100;
};

function isLegacyMandarinUri(uri: string): boolean {
  const s = uri.trim().toLowerCase().replace(/_/g, '-');
  if (!s) return false;
  if (
    s.includes('zh-hk') ||
    s.includes('zh-mo') ||
    s.includes('yue') ||
    s.includes('cantonese') ||
    s.includes('sin-ji') ||
    s.includes('sinji')
  ) {
    return false;
  }
  return (
    s.includes('zh-cn') ||
    s.includes('zh-tw') ||
    s.includes('mandarin') ||
    s.includes('ting-ting') ||
    s.includes('mei-jia')
  );
}

function sanitize(raw: Partial<VoicePrefs> & Record<string, unknown>): VoicePrefs {
  const rawMode: unknown = raw.mode;
  let mode: VoiceMode;
  if (rawMode === 'both') {
    mode = 'yue';
  } else if (MODES.includes(rawMode as VoiceMode)) {
    mode = rawMode as VoiceMode;
  } else {
    mode = DEFAULT_VOICE.mode;
  }

  let style: VoiceStyle;
  if (STYLES.includes(raw.style as VoiceStyle)) {
    style = raw.style as VoiceStyle;
  } else if ((raw as { packSource?: unknown }).packSource === 'pack') {
    style = 'studio';
  } else {
    style = 'device';
  }

  const enVoice = typeof raw.enVoice === 'string' ? raw.enVoice : '';

  let yueAccent: YueAccent;
  if (raw.yueAccent === 'hk' || raw.yueAccent === 'zh') {
    yueAccent = raw.yueAccent;
  } else if (
    typeof (raw as { yueVoice?: unknown }).yueVoice === 'string' &&
    isLegacyMandarinUri((raw as { yueVoice: string }).yueVoice)
  ) {
    yueAccent = 'zh';
  } else {
    yueAccent = 'hk';
  }

  return {
    mode,
    style,
    announceTiles: typeof raw.announceTiles === 'boolean' ? raw.announceTiles : DEFAULT_VOICE.announceTiles,
    enVoice,
    yueAccent,
    rate: clamp(raw.rate, MIN_RATE, MAX_RATE, DEFAULT_VOICE.rate),
    pitch: clamp(raw.pitch, MIN_PITCH, MAX_PITCH, DEFAULT_VOICE.pitch),
    useCustomClips: style === 'custom',
  };
}

function mergePrefs(prev: VoicePrefs, next: Partial<VoicePrefs>): VoicePrefs {
  const combined: Partial<VoicePrefs> & Record<string, unknown> = { ...prev, ...next };

  let style: VoiceStyle = prev.style;
  if ('style' in next && next.style !== undefined) {
    style = STYLES.includes(next.style as VoiceStyle) ? (next.style as VoiceStyle) : 'device';
  } else if ('useCustomClips' in next && typeof next.useCustomClips === 'boolean') {
    style = next.useCustomClips ? 'custom' : prev.style === 'custom' ? 'device' : prev.style;
  }

  combined.style = style;
  combined.useCustomClips = style === 'custom';
  return sanitize(combined);
}

const listeners = new Set<(prefs: VoicePrefs) => void>();

export function loadVoice(): VoicePrefs {
  return sanitize(load<Partial<VoicePrefs> & Record<string, unknown>>(KEY, {}));
}

export function saveVoice(next: Partial<VoicePrefs>): VoicePrefs {
  const prev = loadVoice();
  const merged = mergePrefs(prev, next);
  save(KEY, merged);
  if (merged.mode === 'off' || merged.mode !== prev.mode) {
    cancelActiveSpeech();
  }
  for (const fn of listeners) {
    try {
      fn(merged);
    } catch {
      /* ignore subscriber errors */
    }
  }
  return merged;
}

/** Subscribes to per-device voice preference updates so lobby, settings and popups stay in sync. */
export function subscribeVoice(fn: (prefs: VoicePrefs) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Maps a Mahjong `ActionKind` to a spoken `CalloutKind`, or `null` for silent discards. */
export function calloutForAction(kind: ActionKind): CalloutKind | null {
  const k = kind as string;
  if (k === 'discard') return null;
  if (k === 'ckong' || k === 'akong') return 'kong';
  return CALLOUT_SET.has(k) ? (k as CalloutKind) : null;
}

/** Returns the callout phrase for `kind` under `mode`. */
export function calloutText(kind: CalloutKind, mode: VoiceMode): string {
  const c = CALLOUTS[kind];
  if (mode === 'off') return '';
  if (mode === 'yue') return c.yue;
  return c.en;
}

/** Always returns the bilingual table banner label (`上 · Chow`, `碰 · Pong`, etc.). */
export function calloutBanner(kind: CalloutKind): string {
  return CALLOUTS[kind].display;
}

function normLang(lang: string | undefined): string {
  return (lang ?? '').trim().toLowerCase().replace(/_/g, '-');
}

function voiceRegion(lang: string | undefined): string {
  const l = normLang(lang);
  if (!l) return '';
  if (l === 'yue' || l.startsWith('yue-') || l === 'zh-yue' || l.startsWith('zh-yue-')) return 'yue';
  const parts = l.split('-');
  return parts.length >= 2 ? `${parts[0]}-${parts[1]}` : parts[0];
}

function canonicalCoreName(name: string | undefined): string {
  const original = (name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!original) return '';

  let s = original;
  // Strip trailing language/country suffixes like " - English (United States)".
  s = s.replace(/\s+-\s+(?:english|chinese|cantonese|mandarin|uk|us|hong kong|taiwan|china|australia|canada|india|ireland|singapore|south africa|new zealand)\b.*$/i, '');

  // Strip parenthetical tags iteratively (handles nested tags like "Eddy (English (US))").
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/\([^()]*\)/g, ' ');
    s = s.replace(/（[^（）]*）/g, ' ');
  }

  // Strip common vendor and quality/variant tokens.
  s = s.replace(/\b(?:online|natural|neural|desktop|mobile|enhanced|premium|compact|microsoft|google|apple|siri)\b/gi, ' ');
  s = s.replace(/^[-–—:·•\s]+|[-–—:·•\s]+$/g, '');
  s = s.replace(/\s+/g, ' ').trim();

  return s || original;
}

function isNoveltyVoice(coreName: string): boolean {
  return NOVELTY_VOICES.has(coreName);
}

export function isCantoneseVoice(v: Pick<SpeechSynthesisVoice, 'lang' | 'name'>): boolean {
  const l = normLang(v.lang);
  const n = (v.name ?? '').toLowerCase();
  return (
    l === 'yue' ||
    l.startsWith('yue-') ||
    l === 'zh-hk' ||
    l.startsWith('zh-hk-') ||
    l === 'zh-mo' ||
    l.startsWith('zh-mo-') ||
    l === 'zh-yue' ||
    l.startsWith('zh-yue-') ||
    n.includes('cantonese') ||
    n.includes('sin-ji') ||
    n.includes('sinji') ||
    n.includes('廣東') ||
    n.includes('粵')
  );
}

export function isMandarinVoice(v: Pick<SpeechSynthesisVoice, 'lang' | 'name'>): boolean {
  if (isCantoneseVoice(v)) return false;
  const l = normLang(v.lang);
  return l === 'zh' || l.startsWith('zh-');
}

function voiceQualityBonus(name: string): number {
  const n = (name ?? '').toLowerCase();
  let bonus = 0;
  if (n.includes('premium')) bonus += 42;
  else if (n.includes('enhanced')) bonus += 35;
  else if (n.includes('natural') || n.includes('neural')) bonus += 32;
  if (n.includes('siri') || n.includes('google')) bonus += 25;
  if (
    n.includes('sin-ji') ||
    n.includes('sinji') ||
    n.includes('ting-ting') ||
    n.includes('mei-jia') ||
    n.includes('samantha') ||
    n.includes('daniel')
  ) {
    bonus += 20;
  }
  if (n.includes('compact') || n.includes('espeak') || n.includes('festival')) bonus -= 40;
  return bonus;
}

function yueRank(v: Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>): number {
  const l = normLang(v.lang);
  const n = (v.name ?? '').toLowerCase();
  let score = 0;
  // Base spread keeps genuine Cantonese (zh-HK/yue) ahead of Mandarin even if a Mandarin voice is Enhanced.
  if (l === 'zh-hk' || l.startsWith('zh-hk-') || l === 'yue' || l.startsWith('yue-') || l.startsWith('zh-yue')) {
    score = 180;
  } else if (n.includes('cantonese') || n.includes('sin-ji') || n.includes('sinji')) {
    score = 165;
  } else if (l === 'zh-mo' || l.startsWith('zh-mo-')) {
    score = 140;
  } else if (l === 'zh-tw' || l.startsWith('zh-tw-')) {
    score = 65;
  } else if (l === 'zh-cn' || l.startsWith('zh-cn-')) {
    score = 45;
  } else if (l === 'zh' || l.startsWith('zh-')) {
    score = 30;
  }
  if (score === 0) return 0;
  score += voiceQualityBonus(v.name);
  if (v.localService) score += 2;
  return Math.max(1, score);
}

function mandarinRank(v: Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>): number {
  if (!isMandarinVoice(v)) return 0;
  const l = normLang(v.lang);
  let score = 70;
  if (l === 'zh-cn' || l.startsWith('zh-cn-')) {
    score = 120;
  } else if (l === 'zh-tw' || l.startsWith('zh-tw-')) {
    score = 110;
  } else if (l === 'zh-sg' || l.startsWith('zh-sg-')) {
    score = 90;
  }
  score += voiceQualityBonus(v.name);
  if (v.localService) score += 2;
  return Math.max(1, score);
}

function enRank(v: Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'default' | 'localService'>): number {
  const l = normLang(v.lang);
  if (l !== 'en' && !l.startsWith('en-')) return 0;
  let score = 60;
  if (l === 'en-us' || l.startsWith('en-us-')) score = 100;
  else if (l === 'en-gb' || l.startsWith('en-gb-')) score = 85;
  else if (l === 'en-au' || l === 'en-ca') score = 75;
  score += voiceQualityBonus(v.name);
  if (v.default) score += 4;
  if (v.localService) score += 2;
  return Math.max(1, score);
}

function curateVoices(
  voices: readonly SpeechSynthesisVoice[],
  rankFn: (v: SpeechSynthesisVoice) => number,
  includeAll: boolean,
  preserved: ReadonlySet<string>,
): SpeechSynthesisVoice[] {
  const sorted = [...voices].sort((a, b) => rankFn(b) - rankFn(a) || a.name.localeCompare(b.name));
  if (includeAll) return sorted;

  const seenBuckets = new Set<string>();
  const out: SpeechSynthesisVoice[] = [];
  for (const v of sorted) {
    const uri = v.voiceURI.trim();
    const isPreserved = preserved.has(uri);
    const core = canonicalCoreName(v.name);
    if (!isPreserved && isNoveltyVoice(core)) continue;
    const bucketKey = `${core}|${voiceRegion(v.lang)}`;
    if (isPreserved) {
      out.push(v);
      if (!isNoveltyVoice(core)) seenBuckets.add(bucketKey);
    } else if (!seenBuckets.has(bucketKey)) {
      seenBuckets.add(bucketKey);
      out.push(v);
    }
  }
  return out;
}

function getSpeech(): SpeechSynthesis | null {
  try {
    if (typeof globalThis === 'undefined') return null;
    const synth = (globalThis as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    return synth && typeof synth.speak === 'function' ? synth : null;
  } catch {
    return null;
  }
}

/**
 * Lists available OS voices split into English and Cantonese/Chinese, ranked best-first.
 * Deduplicates quality/variant twins (keeping the highest-ranked voice per name + region)
 * and hides novelty/robot voices unless `includeAll` is true or the URI is preserved.
 * When `!includeAll`, caps `en` to the top 6 distinct voices (plus any preserved `enVoice` URI).
 */
export function listVoices(
  source?: readonly SpeechSynthesisVoice[],
  opts?: { includeAll?: boolean; preserveUris?: readonly string[] },
): VoiceCatalog {
  let raw: readonly SpeechSynthesisVoice[] = source ?? [];
  if (!source) {
    try {
      const synth = getSpeech();
      raw = synth && typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    } catch {
      raw = [];
    }
  }

  // Deduplicate by non-empty voiceURI (keeping first occurrence) so keyed UI lists never collide.
  const seen = new Set<string>();
  const unique: SpeechSynthesisVoice[] = [];
  for (const v of raw) {
    const uri = typeof v?.voiceURI === 'string' ? v.voiceURI.trim() : '';
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    unique.push(v);
  }

  const rawEn = unique.filter((v) => enRank(v) > 0);
  const rawYue = unique.filter((v) => yueRank(v) > 0);
  const totalRawCount = rawEn.length + rawYue.length;

  const includeAll = Boolean(opts?.includeAll);
  const preserveList =
    opts && opts.preserveUris !== undefined
      ? opts.preserveUris
      : (() => {
          const saved = loadVoice();
          return saved.enVoice ? [saved.enVoice] : [];
        })();
  const preserved = new Set(preserveList.map((u) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean));

  const curatedEn = curateVoices(rawEn, enRank, includeAll, preserved);
  let en: SpeechSynthesisVoice[];
  if (includeAll || curatedEn.length <= MAX_CURATED_EN_VOICES) {
    en = curatedEn;
  } else {
    const top = curatedEn.slice(0, MAX_CURATED_EN_VOICES);
    const topUris = new Set(top.map((v) => v.voiceURI.trim()));
    const extras = curatedEn.filter((v) => {
      const uri = v.voiceURI.trim();
      return preserved.has(uri) && !topUris.has(uri);
    });
    en = [...top, ...extras];
  }

  const yueCurated = curateVoices(rawYue, yueRank, includeAll, preserved);

  const highEn = en.filter((v) => enRank(v) >= 95);
  const recommended = highEn.length > 0 ? highEn.slice(0, MAX_CURATED_EN_VOICES) : en.slice(0, MAX_CURATED_EN_VOICES);
  const recSet = new Set(recommended);
  const moreEn = en.filter((v) => !recSet.has(v));

  const enGroups: VoiceGroup[] = [];
  if (recommended.length > 0) enGroups.push({ label: 'Recommended', voices: recommended });
  if (moreEn.length > 0) enGroups.push({ label: 'More English', voices: moreEn });

  const cantonese = yueCurated.filter(isCantoneseVoice);
  const mandarinSorted = yueCurated
    .filter(isMandarinVoice)
    .sort((a, b) => mandarinRank(b) - mandarinRank(a) || a.name.localeCompare(b.name));
  const yue = [...cantonese, ...mandarinSorted];

  const yueGroups: VoiceGroup[] = [];
  if (cantonese.length > 0) yueGroups.push({ label: 'Cantonese (HK/MO)', voices: cantonese });
  if (mandarinSorted.length > 0) yueGroups.push({ label: 'Mandarin fallback', voices: mandarinSorted });

  return {
    en,
    yue,
    enGroups,
    yueGroups,
    hasCantonese: cantonese.length > 0,
    hasMandarin: mandarinSorted.length > 0,
    bestHkVoice: cantonese[0] ?? null,
    bestZhVoice: mandarinSorted[0] ?? null,
    totalRawCount,
  };
}

/**
 * Picks the best Chinese voice for the 2-option selector:
 * - `'hk'`: highest-ranked Cantonese voice, falling back to Mandarin if none exists.
 * - `'zh'`: highest-ranked Mandarin voice (preferring zh-CN / zh-TW + quality bonus), falling back to Cantonese if none exists.
 */
export function pickYueVoice(
  accent: YueAccent,
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const catalog = listVoices(voices, { includeAll: false, preserveUris: [] });
  if (accent === 'zh') {
    return catalog.bestZhVoice ?? catalog.bestHkVoice ?? null;
  }
  return catalog.bestHkVoice ?? catalog.bestZhVoice ?? null;
}

/** Picks the preferred voice for `'en'` or `'yue'`. For `'yue'`, `'hk'` / `'zh'` / `''` delegate to `pickYueVoice`. */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: 'en' | 'yue',
  preferred = '',
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  if (lang === 'yue') {
    if (preferred === 'hk' || preferred === 'zh') {
      return pickYueVoice(preferred, voices);
    }
    if (preferred === '') {
      return pickYueVoice('hk', voices);
    }
    const exact = voices.find((v) => v.voiceURI === preferred);
    if (exact) return exact;
    return pickYueVoice('hk', voices);
  }
  if (preferred) {
    const exact = voices.find((v) => v.voiceURI === preferred);
    if (exact) return exact;
  }
  const catalog = listVoices(voices, { includeAll: false, preserveUris: preferred ? [preferred] : [] });
  return catalog.en[0] ?? null;
}

/** Subscribes to browser `voiceschanged` events safely (returns cleanup function). */
export function onVoicesChanged(cb: () => void): () => void {
  try {
    const synth = getSpeech();
    if (!synth || typeof synth.addEventListener !== 'function') return () => {};
    synth.addEventListener('voiceschanged', cb);
    return () => {
      try {
        synth.removeEventListener('voiceschanged', cb);
      } catch {
        /* ignore */
      }
    };
  } catch {
    return () => {};
  }
}

function makeUtterance(
  text: string,
  langTag: string,
  voice: SpeechSynthesisVoice | null,
  rate: number,
  pitch: number,
): SpeechSynthesisUtterance | null {
  try {
    const Ctor = (globalThis as unknown as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance })
      .SpeechSynthesisUtterance;
    if (typeof Ctor !== 'function') return null;
    const u = new Ctor(text);
    u.lang = voice?.lang || langTag;
    if (voice) u.voice = voice;
    u.rate = rate;
    u.pitch = pitch;
    return u;
  } catch {
    return null;
  }
}

function effectiveRate(lang: 'en' | 'yue', rate: number): number {
  if (rate === DEFAULT_VOICE.rate) {
    return lang === 'en' ? 1.02 : 1.05;
  }
  return rate;
}

let speakGen = 0;
let playSeq = 0;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let activePackSource: AudioBufferSourceNode | null = null;
let activePackDone: ((ok: boolean) => void) | null = null;
let speechUnlocked = false;
let visListenerBound = false;

function isPageHidden(): boolean {
  try {
    return typeof document !== 'undefined' && Boolean(document.hidden);
  } catch {
    return false;
  }
}

function mahjongAudioBase(): string {
  const raw = import.meta.env?.BASE_URL || '/';
  const normalized = raw.endsWith('/') ? raw : `${raw}/`;
  return `${normalized}audio/mahjong/`;
}

function stopActivePack(): void {
  const done = activePackDone;
  activePackDone = null;
  const src = activePackSource;
  activePackSource = null;
  if (src) {
    try {
      src.onended = null;
      src.stop();
    } catch {
      /* ignore */
    }
    try {
      src.disconnect();
    } catch {
      /* ignore */
    }
  }
  if (done) done(false);
}

function cancelSpeechOnly(): void {
  speakGen++;
  activeUtterance = null;
  try {
    const synth = getSpeech();
    if (synth && (synth.speaking || synth.pending) && typeof synth.cancel === 'function') {
      synth.cancel();
    }
  } catch {
    /* ignore */
  }
}

/** Immediately cancels any active OS speech, custom clip, or studio pack audio and unducks BGM. */
export function cancelActiveSpeech(): void {
  playSeq++;
  cancelSpeechOnly();
  stopActiveClip();
  stopActivePack();
  mahjongBgm.unduck();
}

function ensureVisibilityCancellation(): void {
  if (visListenerBound) return;
  try {
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) cancelActiveSpeech();
      });
      visListenerBound = true;
    }
  } catch {
    /* ignore */
  }
}

ensureVisibilityCancellation();

/**
 * iOS Safari gesture unlock helper for Web Speech API.
 * Speaks one empty silent utterance once per session inside a user tap.
 */
export function unlockMahjongSpeech(): void {
  if (speechUnlocked) return;
  const synth = getSpeech();
  if (!synth) return;
  try {
    const u = makeUtterance('', 'en-US', null, 1, 1);
    if (!u) return;
    u.volume = 0;
    speechUnlocked = true;
    if (synth.paused && typeof synth.resume === 'function') synth.resume();
    synth.speak(u);
  } catch {
    /* ignore */
  }
}

// Lazy static Studio Neural voice pack loader (`public/audio/mahjong/manifest.json`).
let packManifestPromise: Promise<PackManifest | null> | null = null;
const packBufferCache = new Map<string, AudioBuffer | null>();

async function loadPackManifest(): Promise<PackManifest | null> {
  if (packManifestPromise) return packManifestPromise;
  packManifestPromise = (async () => {
    try {
      if (typeof fetch !== 'function') return null;
      const res = await fetch(`${mahjongAudioBase()}manifest.json`);
      if (!res || !res.ok) return null;
      const json = (await res.json()) as unknown;
      if (!json || typeof json !== 'object') return null;
      return json as PackManifest;
    } catch {
      return null;
    }
  })();
  return packManifestPromise;
}

function hasAnyManifestEntry(manifest: PackManifest): boolean {
  const hasMapEntry = (m: Partial<Record<string, string>> | undefined) =>
    Boolean(m && typeof m === 'object' && Object.values(m).some((v) => typeof v === 'string' && v.trim().length > 0));
  if (hasMapEntry(manifest.en) || hasMapEntry(manifest.yue)) return true;
  if (Array.isArray(manifest.files) && manifest.files.some((f) => typeof f === 'string' && f.trim().length > 0)) {
    return true;
  }
  return false;
}

/** Checks whether a Studio Neural voice pack manifest with at least one clip entry is available. */
export async function checkStudioPackAvailable(): Promise<boolean> {
  const manifest = await loadPackManifest();
  return manifest !== null && hasAnyManifestEntry(manifest);
}

function resolvePackPath(manifest: PackManifest, lang: 'yue' | 'en', key: string): string | null {
  if (!key) return null;
  const base = mahjongAudioBase();
  const mapped = manifest[lang]?.[key];
  if (typeof mapped === 'string' && mapped.trim()) {
    const p = mapped.trim();
    return p.startsWith('/') || p.startsWith('http') ? p : `${base}${p.replace(/^\.?\//, '')}`;
  }
  if (Array.isArray(manifest.files)) {
    const prefix = `${lang}/${key}.`;
    const match = manifest.files.find((f) => typeof f === 'string' && f.replace(/^\.?\//, '').startsWith(prefix));
    if (match) return `${base}${match.replace(/^\.?\//, '')}`;
  }
  return null;
}

async function ensureRunningContext(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'running') return true;
  if (typeof ctx.resume === 'function') {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.resolve(ctx.resume()).catch(() => {}),
        new Promise<void>((r) => {
          timer = setTimeout(r, 150);
        }),
      ]);
    } catch {
      /* ignore */
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return (ctx.state as AudioContextState) === 'running';
}

async function playPackBuffer(
  url: string,
  seq: number,
  isCurrent: () => boolean,
  duckMode: 'callout' | 'tile',
): Promise<boolean> {
  if (!isCurrent()) return false;
  const ctx = audioContext();
  if (!ctx) return false;
  let ducked = false;
  try {
    let buf = packBufferCache.get(url);
    if (buf === undefined) {
      if (typeof fetch !== 'function') return false;
      const res = await fetch(url);
      if (!isCurrent()) return false;
      if (!res || !res.ok) {
        packBufferCache.set(url, null);
        return false;
      }
      const bytes = await res.arrayBuffer();
      if (!isCurrent()) return false;
      buf = await ctx.decodeAudioData(bytes);
      packBufferCache.set(url, buf);
    }
    if (!buf || !isCurrent()) return false;
    if (!(await ensureRunningContext(ctx)) || !isCurrent()) return false;

    stopActivePack();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    activePackSource = src;
    if (duckMode === 'tile') mahjongBgm.duckTile();
    else mahjongBgm.duck();
    ducked = true;
    return await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(safety);
        if (activePackSource === src) activePackSource = null;
        if (activePackDone === finish) activePackDone = null;
        try {
          src.onended = null;
          src.disconnect();
        } catch {
          /* ignore */
        }
        resolve(ok);
      };
      activePackDone = finish;
      const safety = setTimeout(
        () => finish(ctx.state === 'running'),
        Math.max(400, Math.ceil(buf!.duration * 1000) + 500),
      );
      src.onended = () => finish(true);
      try {
        src.start(0);
      } catch {
        finish(false);
      }
    });
  } catch {
    packBufferCache.set(url, null);
    return false;
  } finally {
    if (ducked && seq === playSeq) mahjongBgm.unduck();
  }
}

async function tryPlayPackCue(
  key: string,
  mode: VoiceMode,
  seq: number,
  isCurrent: () => boolean,
  duckMode: 'callout' | 'tile',
): Promise<boolean> {
  if (mode === 'off') return false;
  const manifest = await loadPackManifest();
  if (!manifest || !isCurrent()) return false;
  const lang: 'yue' | 'en' = mode === 'en' ? 'en' : 'yue';
  const url = resolvePackPath(manifest, lang, key);
  if (!url) return false;
  return await playPackBuffer(url, seq, isCurrent, duckMode);
}

/**
 * Speaks a Hong Kong Mahjong callout using the OS Web Speech API.
 * Respects global `settings.sound`, ducks/unducks ambient teahouse BGM automatically, and never throws.
 */
export function speakCallout(kind: CalloutKind, override?: Partial<VoicePrefs>): boolean {
  if (!settings.sound || isPageHidden()) {
    cancelActiveSpeech();
    return false;
  }
  const prefs = override ? mergePrefs(loadVoice(), override) : loadVoice();
  if (prefs.mode === 'off') {
    cancelActiveSpeech();
    return false;
  }

  ensureVisibilityCancellation();
  const synth = getSpeech();
  if (!synth) return false;

  try {
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const copy = CALLOUTS[kind];
    const isYue = prefs.mode === 'yue';
    const voice = isYue
      ? pickYueVoice(prefs.yueAccent, voices)
      : pickVoice(voices, 'en', prefs.enVoice);
    const fallbackTag = isYue ? (prefs.yueAccent === 'zh' ? 'zh-CN' : 'zh-HK') : 'en-US';
    const text = isYue ? copy.yue : copy.en;
    const u = makeUtterance(
      text,
      fallbackTag,
      voice,
      effectiveRate(isYue ? 'yue' : 'en', prefs.rate),
      prefs.pitch,
    );
    if (!u) return false;

    const gen = ++speakGen;
    const seq = playSeq;
    if (synth.paused && typeof synth.resume === 'function') synth.resume();
    if ((synth.speaking || synth.pending) && typeof synth.cancel === 'function') synth.cancel();

    mahjongBgm.duck();
    // Hold a module-level reference until onend/onerror so Safari/Chrome GC never drops handlers.
    activeUtterance = u;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (activeUtterance === u) activeUtterance = null;
      if (gen !== speakGen || seq !== playSeq) return;
      mahjongBgm.unduck();
    };
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
    return true;
  } catch {
    activeUtterance = null;
    mahjongBgm.unduck();
    return false;
  }
}

function speakTileText(
  kind: TileKind,
  lang: 'yue' | 'en',
  prefs: VoicePrefs,
  seq: number,
): boolean {
  if (!settings.sound || isPageHidden() || prefs.mode === 'off' || !prefs.announceTiles) {
    if (seq === playSeq) mahjongBgm.unduck();
    return false;
  }

  ensureVisibilityCancellation();
  const synth = getSpeech();
  if (!synth) return false;

  try {
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const text = tileCalloutText(kind, lang);
    if (!text) return false;
    const voice = lang === 'yue'
      ? pickYueVoice(prefs.yueAccent, voices)
      : pickVoice(voices, 'en', prefs.enVoice);
    const fallbackTag = lang === 'yue' ? (prefs.yueAccent === 'zh' ? 'zh-CN' : 'zh-HK') : 'en-US';
    const u = makeUtterance(
      text,
      fallbackTag,
      voice,
      effectiveRate(lang, prefs.rate),
      prefs.pitch,
    );
    if (!u) return false;

    const gen = ++speakGen;
    if (synth.paused && typeof synth.resume === 'function') synth.resume();
    if ((synth.speaking || synth.pending) && typeof synth.cancel === 'function') synth.cancel();

    mahjongBgm.duckTile();
    activeUtterance = u;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      if (activeUtterance === u) activeUtterance = null;
      if (gen !== speakGen || seq !== playSeq) return;
      mahjongBgm.unduck();
    };
    u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
    return true;
  } catch {
    activeUtterance = null;
    if (seq === playSeq) mahjongBgm.unduck();
    return false;
  }
}

/**
 * Plays a Mahjong callout according to `prefs.style`:
 * - `'custom'`: custom clip -> studio neural pack -> OS speech fallback.
 * - `'studio'`: studio neural pack -> OS speech fallback.
 * - `'device'`: OS speech directly (no manifest fetch).
 * Automatically ducks/unducks ambient teahouse BGM around playback.
 */
export async function playCallout(kind: CalloutKind, override?: Partial<VoicePrefs>): Promise<boolean> {
  const seq = ++playSeq;
  cancelSpeechOnly();
  stopActiveClip();
  stopActivePack();

  if (!settings.sound || isPageHidden()) {
    mahjongBgm.unduck();
    return false;
  }
  const prefs = override ? mergePrefs(loadVoice(), override) : loadVoice();
  if (prefs.mode === 'off') {
    mahjongBgm.unduck();
    return false;
  }

  const isCurrent = () => {
    const live = override ? mergePrefs(loadVoice(), override) : loadVoice();
    return seq === playSeq && settings.sound && live.mode !== 'off' && !isPageHidden();
  };

  if (prefs.style === 'custom' || prefs.useCustomClips) {
    try {
      const exists = await hasClip(kind);
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      if (exists) {
        mahjongBgm.duck();
        try {
          const played = await playClip(kind);
          if (!isCurrent()) return false;
          if (played) return true;
        } finally {
          if (seq === playSeq) mahjongBgm.unduck();
        }
      }
    } catch {
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      /* fall through to studio pack */
    }
  }

  if (prefs.style === 'studio' || prefs.style === 'custom') {
    try {
      const played = await tryPlayPackCue(kind, prefs.mode, seq, isCurrent, 'callout');
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      if (played) return true;
    } catch {
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      /* fall through to OS speech */
    }
  }

  if (!isCurrent()) {
    if (seq === playSeq) mahjongBgm.unduck();
    return false;
  }

  return speakCallout(kind, override);
}

/**
 * Announces a discarded tile kind (`0..33`) using the shared `playSeq` token so claim callouts
 * preempt tile announcements instantly and rapid discards preempt each other cleanly.
 * Uses lighter `mahjongBgm.duckTile()` ducking.
 */
export async function playTileCallout(kind: TileKind, override?: Partial<VoicePrefs>): Promise<boolean> {
  const seq = ++playSeq;
  cancelSpeechOnly();
  stopActiveClip();
  stopActivePack();

  if (!validTileKind(kind) || !settings.sound || isPageHidden()) {
    mahjongBgm.unduck();
    return false;
  }
  const prefs = override ? mergePrefs(loadVoice(), override) : loadVoice();
  if (prefs.mode === 'off' || !prefs.announceTiles) {
    mahjongBgm.unduck();
    return false;
  }

  const lang: 'yue' | 'en' = prefs.mode === 'en' ? 'en' : 'yue';
  const isCurrent = () => {
    const live = override ? mergePrefs(loadVoice(), override) : loadVoice();
    return seq === playSeq && settings.sound && live.mode !== 'off' && live.announceTiles && !isPageHidden();
  };

  if (prefs.style === 'studio' || prefs.style === 'custom') {
    try {
      const played = await tryPlayPackCue(tileSpriteKey(kind), lang, seq, isCurrent, 'tile');
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      if (played) return true;
    } catch {
      if (!isCurrent()) {
        if (seq === playSeq) mahjongBgm.unduck();
        return false;
      }
      /* fall through to OS speech */
    }
  }

  if (!isCurrent()) {
    if (seq === playSeq) mahjongBgm.unduck();
    return false;
  }

  const ok = speakTileText(kind, lang, prefs, seq);
  if (!ok && seq === playSeq) mahjongBgm.unduck();
  return ok;
}

/** Backwards-compatible cue entrypoint: discards are silent no-ops; callouts play voice only (no sfx chimes). */
export function playMahjongCue(kind: CalloutKind | 'discard'): void {
  if (kind === 'discard') return;
  void playCallout(kind);
}
