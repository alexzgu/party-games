// English & Cantonese (廣東話) Web Speech API voice callout system for Hong Kong Mahjong.
// Per-device persisted settings; safe in Node/SSR/restricted browsers; respects global sound mute.
import { settings } from '../../lib/settings.svelte';
import { sfx } from '../../lib/sound';
import { load, save } from '../../lib/storage';
import type { ActionKind } from './logic';

export type VoiceMode = 'yue' | 'en' | 'both' | 'off';

export type CalloutKind = 'chow' | 'pong' | 'kong' | 'win' | 'tsumo' | 'robKong' | 'draw';

export interface VoicePrefs {
  mode: VoiceMode;
  enVoice: string;
  yueVoice: string;
  rate: number;
  pitch: number;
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

const KEY = 'mahjong:voice';
const MODES: readonly VoiceMode[] = ['yue', 'en', 'both', 'off'];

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
};

export const CALLOUTS: Readonly<Record<CalloutKind, CalloutCopy>> = {
  chow: { yue: '上！', en: 'Chow!', display: '上！ Chow!' },
  pong: { yue: '碰！', en: 'Pong!', display: '碰！ Pong!' },
  kong: { yue: '槓！', en: 'Kong!', display: '槓！ Kong!' },
  win: { yue: '食糊！', en: 'Mahjong!', display: '食糊！ Mahjong!' },
  tsumo: { yue: '自摸！', en: 'Self-draw! Mahjong!', display: '自摸！ Self-draw!' },
  robKong: { yue: '搶槓！', en: 'Robbing the Kong!', display: '搶槓！ Rob Kong!' },
  draw: { yue: '流局', en: 'Draw game', display: '流局 · Draw' },
};

const clamp = (n: unknown, min: number, max: number, fallback: number): number => {
  if (typeof n !== 'number' || !Number.isFinite(n)) return fallback;
  return Math.round(Math.max(min, Math.min(max, n)) * 100) / 100;
};

function sanitize(raw: Partial<VoicePrefs>): VoicePrefs {
  const mode: VoiceMode = MODES.includes(raw.mode as VoiceMode) ? (raw.mode as VoiceMode) : DEFAULT_VOICE.mode;
  return {
    mode,
    enVoice: typeof raw.enVoice === 'string' ? raw.enVoice : '',
    yueVoice: typeof raw.yueVoice === 'string' ? raw.yueVoice : '',
    rate: clamp(raw.rate, MIN_RATE, MAX_RATE, DEFAULT_VOICE.rate),
    pitch: clamp(raw.pitch, MIN_PITCH, MAX_PITCH, DEFAULT_VOICE.pitch),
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
  if (kind === 'discard') return null;
  if (kind === 'ckong') return 'kong';
  return kind;
}

/** Returns the callout phrase for `kind` under `mode`. */
export function calloutText(kind: CalloutKind, mode: VoiceMode): string {
  const c = CALLOUTS[kind];
  if (mode === 'off') return '';
  if (mode === 'yue') return c.yue;
  if (mode === 'en') return c.en;
  return c.display;
}

/** Always returns the bilingual table banner label (`上！ Chow!`, `碰！ Pong!`, etc.). */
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

function yueRank(v: Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'localService'>): number {
  const l = normLang(v.lang);
  const n = (v.name ?? '').toLowerCase();
  let score = 0;
  if (l === 'zh-hk' || l.startsWith('zh-hk-') || l === 'yue' || l.startsWith('yue-') || l.startsWith('zh-yue')) {
    score = 100;
  } else if (n.includes('cantonese') || n.includes('sin-ji') || n.includes('sinji')) {
    score = 95;
  } else if (l === 'zh-mo' || l.startsWith('zh-mo-')) {
    score = 80;
  } else if (l === 'zh-tw' || l.startsWith('zh-tw-')) {
    score = 50;
  } else if (l === 'zh-cn' || l.startsWith('zh-cn-')) {
    score = 35;
  } else if (l === 'zh' || l.startsWith('zh-')) {
    score = 25;
  }
  if (score > 0 && v.localService) score += 2;
  return score;
}

function enRank(v: Pick<SpeechSynthesisVoice, 'lang' | 'name' | 'default' | 'localService'>): number {
  const l = normLang(v.lang);
  if (l !== 'en' && !l.startsWith('en-')) return 0;
  let score = 40;
  if (l === 'en-us' || l.startsWith('en-us-')) score = 100;
  else if (l === 'en-gb' || l.startsWith('en-gb-')) score = 80;
  else if (l === 'en-au' || l === 'en-ca') score = 70;
  if (v.default) score += 4;
  if (v.localService) score += 2;
  return score;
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

let speakGen = 0;
let activeUtterance: SpeechSynthesisUtterance | null = null;

/**
 * Speaks a Hong Kong Mahjong callout using the Web Speech API.
 * Respects global `settings.sound`, chains `'both'` via `onend` with a generation token, and never throws.
 */
export function speakCallout(kind: CalloutKind, override?: Partial<VoicePrefs>): boolean {
  if (!settings.sound) {
    speakGen++;
    activeUtterance = null;
    return false;
  }
  const prefs = override ? sanitize({ ...loadVoice(), ...override }) : loadVoice();
  if (prefs.mode === 'off') {
    speakGen++;
    activeUtterance = null;
    return false;
  }

  const synth = getSpeech();
  if (!synth) return false;

  try {
    const voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
    const copy = CALLOUTS[kind];
    const utterances: SpeechSynthesisUtterance[] = [];

    if (prefs.mode === 'yue' || prefs.mode === 'both') {
      const v = pickVoice(voices, 'yue', prefs.yueVoice);
      // When voices are loaded and no Chinese/Cantonese voice exists, skip queuing an unvoiced
      // zh-HK utterance so 'yue' cleanly relies on chimes and 'both' still plays English promptly.
      if (v || voices.length === 0) {
        const u = makeUtterance(copy.yue, 'zh-HK', v, prefs.rate, prefs.pitch);
        if (u) utterances.push(u);
      }
    }

    if (prefs.mode === 'en' || prefs.mode === 'both') {
      const v = pickVoice(voices, 'en', prefs.enVoice);
      const u = makeUtterance(copy.en, 'en-US', v, prefs.rate, prefs.pitch);
      if (u) utterances.push(u);
    }

    if (!utterances.length) return false;

    const gen = ++speakGen;
    if (synth.paused && typeof synth.resume === 'function') synth.resume();
    if ((synth.speaking || synth.pending) && typeof synth.cancel === 'function') synth.cancel();

    const speakNext = (index: number) => {
      if (gen !== speakGen) return;
      const u = utterances[index];
      if (!u) {
        activeUtterance = null;
        return;
      }
      // Hold a module-level reference until onend/onerror so Safari/Chrome GC never drops handlers.
      activeUtterance = u;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (gen !== speakGen) {
          if (activeUtterance === u) activeUtterance = null;
          return;
        }
        if (index + 1 < utterances.length) {
          try {
            const liveSynth = getSpeech();
            if (!liveSynth) {
              activeUtterance = null;
              return;
            }
            if (liveSynth.paused && typeof liveSynth.resume === 'function') liveSynth.resume();
            speakNext(index + 1);
          } catch {
            activeUtterance = null;
          }
        } else if (activeUtterance === u) {
          activeUtterance = null;
        }
      };
      u.onend = finish;
      u.onerror = finish;
      const targetSynth = index === 0 ? synth : getSpeech();
      if (!targetSynth) {
        activeUtterance = null;
        return;
      }
      targetSynth.speak(u);
    };

    speakNext(0);
    return true;
  } catch {
    activeUtterance = null;
    return false;
  }
}

/** Pairs crisp `sfx` chimes with the English / Cantonese voice callout. */
export function playMahjongCue(kind: CalloutKind | 'discard'): void {
  if (kind === 'discard') {
    sfx.tap();
    return;
  }
  if (kind === 'chow') sfx.count();
  else if (kind === 'pong') sfx.go();
  else if (kind === 'kong') sfx.reveal();
  else if (kind === 'draw') sfx.pass();
  else sfx.win();

  speakCallout(kind);
}
