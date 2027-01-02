// English & Cantonese (廣東話) multi-tier voice callout system for Hong Kong Mahjong.
// Priority: (1) user-recorded/uploaded clips -> (2) optional static voice pack -> (3) OS Web Speech API.
// Zero sfx chimes; safe in Node/SSR/restricted browsers; respects global sound mute and page visibility.
import { settings } from '../../lib/settings.svelte';
import { audioContext } from '../../lib/sound';
import { load, save } from '../../lib/storage';
import { mahjongBgm } from './bgm';
import type { ActionKind } from './logic';
import { hasClip, playClip, stopActiveClip } from './voiceClips';

export type VoiceMode = 'yue' | 'en' | 'both' | 'off';

export type PackSource = 'auto' | 'pack' | 'os';

export type CalloutKind = 'chow' | 'pong' | 'kong' | 'tenpai' | 'win' | 'tsumo' | 'robKong' | 'draw';

export interface VoicePrefs {
  mode: VoiceMode;
  enVoice: string;
  yueVoice: string;
  rate: number;
  pitch: number;
  useCustomClips: boolean;
  packSource: PackSource;
}

export interface CalloutCopy {
  yue: string;
  en: string;
  display: string;
}

export interface VoiceCatalog {
  en: SpeechSynthesisVoice[];
  yue: SpeechSynthesisVoice[];
  hasCantonese: boolean;
}

interface PackManifest {
  yue?: Partial<Record<CalloutKind, string>>;
  en?: Partial<Record<CalloutKind, string>>;
  files?: string[];
}

const KEY = 'mahjong:voice';
const MODES: readonly VoiceMode[] = ['yue', 'en', 'both', 'off'];
const PACK_SOURCES: readonly PackSource[] = ['auto', 'pack', 'os'];
const CALLOUT_SET = new Set<string>(['chow', 'pong', 'kong', 'tenpai', 'win', 'tsumo', 'robKong', 'draw']);

export const MIN_RATE = 0.7;
export const MAX_RATE = 1.4;
export const MIN_PITCH = 0.7;
export const MAX_PITCH = 1.4;

export const DEFAULT_VOICE: VoicePrefs = {
  mode: 'en',
  enVoice: '',
  yueVoice: '',
  rate: 1.05,
  pitch: 1.0,
  useCustomClips: true,
  packSource: 'auto',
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

function sanitize(raw: Partial<VoicePrefs>): VoicePrefs {
  const mode: VoiceMode = MODES.includes(raw.mode as VoiceMode) ? (raw.mode as VoiceMode) : DEFAULT_VOICE.mode;
  const packSource: PackSource = PACK_SOURCES.includes(raw.packSource as PackSource)
    ? (raw.packSource as PackSource)
    : DEFAULT_VOICE.packSource;
  return {
    mode,
    enVoice: typeof raw.enVoice === 'string' ? raw.enVoice : '',
    yueVoice: typeof raw.yueVoice === 'string' ? raw.yueVoice : '',
    rate: clamp(raw.rate, MIN_RATE, MAX_RATE, DEFAULT_VOICE.rate),
    pitch: clamp(raw.pitch, MIN_PITCH, MAX_PITCH, DEFAULT_VOICE.pitch),
    useCustomClips: typeof raw.useCustomClips === 'boolean' ? raw.useCustomClips : DEFAULT_VOICE.useCustomClips,
    packSource,
  };
}

const listeners = new Set<(prefs: VoicePrefs) => void>();

export function loadVoice(): VoicePrefs {
  return sanitize(load<Partial<VoicePrefs>>(KEY, {}));
}

export function saveVoice(next: Partial<VoicePrefs>): VoicePrefs {
  const merged = sanitize({ ...loadVoice(), ...next });
  save(KEY, merged);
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
  if (mode === 'en') return c.en;
  return c.display;
}

/** Always returns the bilingual table banner label (`上 · Chow`, `碰 · Pong`, etc.). */
export function calloutBanner(kind: CalloutKind): string {
  return CALLOUTS[kind].display;
}

function normLang(lang: string | undefined): string {
  return (lang ?? '').trim().toLowerCase().replace(/_/g, '-');
}

export function isCantoneseVoice(v: Pick<SpeechSynthesisVoice, 'lang' | 'name'>): boolean {
  const l = normLang(v.lang);
  const n = (v.name ?? '').toLowerCase();
  return (
    l === 'yue' ||
    l.startsWith('yue-') ||
    l === 'zh-hk' ||
    l.startsWith('zh-hk-') ||
    l === 'zh-yue' ||
    l.startsWith('zh-yue-') ||
    n.includes('cantonese') ||
    n.includes('sin-ji') ||
    n.includes('sinji') ||
    n.includes('廣東') ||
    n.includes('粵')
  );
}

function voiceQualityBonus(name: string): number {
  const n = (name ?? '').toLowerCase();
  let bonus = 0;
  if (n.includes('premium') || n.includes('enhanced') || n.includes('natural')) bonus += 35;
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

function getSpeech(): SpeechSynthesis | null {
  try {
    if (typeof globalThis === 'undefined') return null;
    const synth = (globalThis as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
    return synth && typeof synth.speak === 'function' ? synth : null;
  } catch {
    return null;
  }
}

/** Lists available OS voices split into English and Cantonese/Chinese, ranked best-first. */
export function listVoices(source?: readonly SpeechSynthesisVoice[]): VoiceCatalog {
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

  const en = unique
    .filter((v) => enRank(v) > 0)
    .sort((a, b) => enRank(b) - enRank(a) || a.name.localeCompare(b.name));

  const yue = unique
    .filter((v) => yueRank(v) > 0)
    .sort((a, b) => yueRank(b) - yueRank(a) || a.name.localeCompare(b.name));

  return {
    en,
    yue,
    hasCantonese: yue.some(isCantoneseVoice),
  };
}

/** Picks the preferred `voiceURI` if present, otherwise the highest-ranked voice for `lang`. */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: 'en' | 'yue',
  preferredUri = '',
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  if (preferredUri) {
    const exact = voices.find((v) => v.voiceURI === preferredUri);
    if (exact) return exact;
  }
  const catalog = listVoices(voices);
  return lang === 'yue' ? (catalog.yue[0] ?? null) : (catalog.en[0] ?? null);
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

function cancelActiveSpeech(): void {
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

// Lazy static voice pack loader (fetched at most once when packSource === 'pack').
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

function resolvePackPath(manifest: PackManifest, lang: 'yue' | 'en', kind: CalloutKind): string | null {
  const base = mahjongAudioBase();
  const mapped = manifest[lang]?.[kind];
  if (typeof mapped === 'string' && mapped.trim()) {
    const p = mapped.trim();
    return p.startsWith('/') || p.startsWith('http') ? p : `${base}${p.replace(/^\.?\//, '')}`;
  }
  if (Array.isArray(manifest.files)) {
    const prefix = `${lang}/${kind}.`;
    const match = manifest.files.find((f) => typeof f === 'string' && f.replace(/^\.?\//, '').startsWith(prefix));
    if (match) return `${base}${match.replace(/^\.?\//, '')}`;
  }
  return null;
}

async function playPackBuffer(url: string, isCurrent: () => boolean): Promise<boolean> {
  if (!isCurrent()) return false;
  const ctx = audioContext();
  if (!ctx) return false;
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
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') void ctx.resume();

    stopActivePack();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    activePackSource = src;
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
      const safety = setTimeout(() => finish(true), Math.max(400, Math.ceil(buf!.duration * 1000) + 500));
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
  }
}

async function tryPlayPackCallout(
  kind: CalloutKind,
  mode: VoiceMode,
  seq: number,
  isCurrent: () => boolean,
): Promise<boolean> {
  const manifest = await loadPackManifest();
  if (!manifest || !isCurrent()) return false;

  const langs: ('yue' | 'en')[] = mode === 'both' ? ['yue', 'en'] : mode === 'yue' ? ['yue'] : ['en'];
  const urls = langs.map((l) => resolvePackPath(manifest, l, kind)).filter((u): u is string => Boolean(u));
  if (!urls.length) return false;

  mahjongBgm.duck();
  let playedAny = false;
  try {
    for (const url of urls) {
      if (!isCurrent()) return playedAny;
      const ok = await playPackBuffer(url, isCurrent);
      if (ok) playedAny = true;
    }
    return playedAny;
  } finally {
    if (seq === playSeq) mahjongBgm.unduck();
  }
}

/**
 * Speaks a Hong Kong Mahjong callout using the OS Web Speech API.
 * Respects global `settings.sound`, chains `'both'` via `onend` with a generation token,
 * ducks/unducks ambient teahouse BGM automatically, and never throws.
 */
export function speakCallout(kind: CalloutKind, override?: Partial<VoicePrefs>): boolean {
  if (!settings.sound || isPageHidden()) {
    cancelActiveSpeech();
    return false;
  }
  const prefs = override ? sanitize({ ...loadVoice(), ...override }) : loadVoice();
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
    const utterances: SpeechSynthesisUtterance[] = [];

    if (prefs.mode === 'yue' || prefs.mode === 'both') {
      const v = pickVoice(voices, 'yue', prefs.yueVoice);
      // When voices are loaded and no Chinese/Cantonese voice exists, skip queuing an unvoiced
      // zh-HK utterance so 'both' still plays English promptly.
      if (v || voices.length === 0) {
        const u = makeUtterance(copy.yue, 'zh-HK', v, effectiveRate('yue', prefs.rate), prefs.pitch);
        if (u) utterances.push(u);
      }
    }

    if (prefs.mode === 'en' || prefs.mode === 'both') {
      const v = pickVoice(voices, 'en', prefs.enVoice);
      const u = makeUtterance(copy.en, 'en-US', v, effectiveRate('en', prefs.rate), prefs.pitch);
      if (u) utterances.push(u);
    }

    if (!utterances.length) return false;

    const gen = ++speakGen;
    const seq = playSeq;
    if (synth.paused && typeof synth.resume === 'function') synth.resume();
    if ((synth.speaking || synth.pending) && typeof synth.cancel === 'function') synth.cancel();

    mahjongBgm.duck();

    const speakNext = (index: number) => {
      if (gen !== speakGen || seq !== playSeq) return;
      if (!settings.sound || isPageHidden()) {
        activeUtterance = null;
        mahjongBgm.unduck();
        return;
      }
      const u = utterances[index];
      if (!u) {
        activeUtterance = null;
        mahjongBgm.unduck();
        return;
      }
      // Hold a module-level reference until onend/onerror so Safari/Chrome GC never drops handlers.
      activeUtterance = u;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (gen !== speakGen || seq !== playSeq) {
          if (activeUtterance === u) activeUtterance = null;
          return;
        }
        const effectiveMode = override?.mode ?? loadVoice().mode;
        if (!settings.sound || effectiveMode === 'off' || isPageHidden()) {
          if (activeUtterance === u) activeUtterance = null;
          mahjongBgm.unduck();
          return;
        }
        if (index + 1 < utterances.length) {
          try {
            const liveSynth = getSpeech();
            if (!liveSynth) {
              activeUtterance = null;
              mahjongBgm.unduck();
              return;
            }
            if (liveSynth.paused && typeof liveSynth.resume === 'function') liveSynth.resume();
            speakNext(index + 1);
          } catch {
            activeUtterance = null;
            mahjongBgm.unduck();
          }
        } else {
          if (activeUtterance === u) activeUtterance = null;
          mahjongBgm.unduck();
        }
      };
      u.onend = finish;
      u.onerror = finish;
      const targetSynth = index === 0 ? synth : getSpeech();
      if (!targetSynth) {
        activeUtterance = null;
        mahjongBgm.unduck();
        return;
      }
      targetSynth.speak(u);
    };

    speakNext(0);
    return true;
  } catch {
    activeUtterance = null;
    mahjongBgm.unduck();
    return false;
  }
}

/**
 * Plays a Mahjong callout through the 3-tier voice pipeline:
 * 1) User-recorded/uploaded custom clip (when `useCustomClips` is on and clip exists)
 * 2) Optional static voice pack (when `packSource === 'pack'`)
 * 3) OS Web Speech API fallback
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
  const prefs = override ? sanitize({ ...loadVoice(), ...override }) : loadVoice();
  if (prefs.mode === 'off') {
    mahjongBgm.unduck();
    return false;
  }

  const isCurrent = () =>
    seq === playSeq && settings.sound && prefs.mode !== 'off' && !isPageHidden();

  if (prefs.useCustomClips) {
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
      /* fall through to next tier */
    }
  }

  if (prefs.packSource === 'pack') {
    try {
      const played = await tryPlayPackCallout(kind, prefs.mode, seq, isCurrent);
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

/** Backwards-compatible cue entrypoint: discards are silent no-ops; callouts play voice only (no sfx chimes). */
export function playMahjongCue(kind: CalloutKind | 'discard'): void {
  if (kind === 'discard') return;
  void playCallout(kind);
}
