import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';
import {
  CALLOUTS,
  DEFAULT_VOICE,
  calloutForAction,
  calloutText,
  listVoices,
  loadVoice,
  pickVoice,
  playMahjongCue,
  saveVoice,
  speakCallout,
  type CalloutKind,
} from './voice';

class FakeUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  onend: ((ev?: unknown) => void) | null = null;
  onerror: ((ev?: unknown) => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function fakeVoice(opts: { name: string; lang: string; uri?: string; local?: boolean; def?: boolean }): SpeechSynthesisVoice {
  return {
    name: opts.name,
    lang: opts.lang,
    voiceURI: opts.uri ?? `${opts.lang}:${opts.name}`,
    localService: opts.local ?? true,
    default: opts.def ?? false,
  };
}

let store: Map<string, string>;
let originalSound: boolean;

beforeEach(() => {
  store = new Map<string, string>();
  originalSound = settings.sound;
  settings.sound = true;
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});

afterEach(() => {
  settings.sound = originalSound;
  vi.unstubAllGlobals();
});

describe('mahjong voice settings & persistence', () => {
  it('loads defaults and persists sanitized settings under hr:mahjong:voice', () => {
    expect(loadVoice()).toEqual(DEFAULT_VOICE);

    const saved = saveVoice({ mode: 'yue', rate: 1.25, pitch: 0.9, yueVoice: 'zh-HK:Sin-ji' });
    expect(saved).toEqual({
      mode: 'yue',
      enVoice: '',
      yueVoice: 'zh-HK:Sin-ji',
      rate: 1.25,
      pitch: 0.9,
    });
    expect(loadVoice()).toEqual(saved);

    // Clamps out-of-range rate/pitch and rejects unknown modes
    store.set('hr:mahjong:voice', JSON.stringify({ mode: 'klingon', rate: 9.9, pitch: 0.1 }));
    expect(loadVoice()).toEqual({
      mode: DEFAULT_VOICE.mode,
      enVoice: '',
      yueVoice: '',
      rate: 1.4,
      pitch: 0.7,
    });
  });

  it('maps authentic Hong Kong Cantonese and English callouts cleanly', () => {
    const kinds: CalloutKind[] = ['chow', 'pong', 'kong', 'win', 'tsumo', 'robKong', 'draw'];
    for (const k of kinds) {
      expect(calloutText(k, 'yue')).toBe(CALLOUTS[k].yue);
      expect(calloutText(k, 'en')).toBe(CALLOUTS[k].en);
      expect(calloutText(k, 'both')).toBe(CALLOUTS[k].display);
      expect(calloutText(k, 'off')).toBe('');
    }
    expect(calloutText('pong', 'yue')).toBe('碰！');
    expect(calloutText('win', 'yue')).toBe('食糊！');
    expect(calloutText('tsumo', 'yue')).toBe('自摸！');
    expect(calloutText('robKong', 'yue')).toBe('搶槓！');
    expect(calloutForAction('discard')).toBeNull();
    expect(calloutForAction('ckong')).toBe('kong');
    expect(calloutForAction('tsumo')).toBe('tsumo');
  });
});

describe('voice ranking & selection', () => {
  const voices: SpeechSynthesisVoice[] = [
    fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN' }),
    fakeVoice({ name: 'Mei-Jia', lang: 'zh-TW' }),
    fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
    fakeVoice({ name: 'Daniel', lang: 'en-GB' }),
    fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    fakeVoice({ name: 'French', lang: 'fr-FR' }),
  ];

  it('ranks zh-HK / yue ahead of zh-TW and zh-CN, and en-US ahead of en-GB', () => {
    const cat = listVoices(voices);
    expect(cat.hasCantonese).toBe(true);
    expect(cat.yue.map((v) => v.lang)).toEqual(['zh-HK', 'zh-TW', 'zh-CN']);
    expect(cat.en.map((v) => v.lang)).toEqual(['en-US', 'en-GB']);

    expect(pickVoice(voices, 'yue')?.lang).toBe('zh-HK');
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
  });

  it('falls back gracefully to zh-TW / zh-CN when no Cantonese voice is installed', () => {
    const noYue = voices.filter((v) => v.lang !== 'zh-HK');
    const cat = listVoices(noYue);
    expect(cat.hasCantonese).toBe(false);
    expect(pickVoice(noYue, 'yue')?.lang).toBe('zh-TW');
  });

  it('honors an exact preferred voiceURI when present', () => {
    expect(pickVoice(voices, 'en', 'en-GB:Daniel')?.name).toBe('Daniel');
    expect(pickVoice(voices, 'yue', 'zh-CN:Ting-Ting')?.name).toBe('Ting-Ting');
  });

  it('deduplicates duplicate voiceURIs and skips empty voiceURIs', () => {
    const dirty: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Ghost En', lang: 'en-US', uri: '' }),
      fakeVoice({ name: 'Whitespace En', lang: 'en-US', uri: '   ' }),
      fakeVoice({ name: 'Samantha First', lang: 'en-US', uri: 'dup-en' }),
      fakeVoice({ name: 'Samantha Second', lang: 'en-US', uri: 'dup-en' }),
      fakeVoice({ name: 'Ghost Yue', lang: 'zh-HK', uri: '' }),
      fakeVoice({ name: 'Sin-ji First', lang: 'zh-HK', uri: 'dup-yue' }),
      fakeVoice({ name: 'Sin-ji Second', lang: 'zh-HK', uri: 'dup-yue' }),
    ];
    const cat = listVoices(dirty);
    expect(cat.en.map((v) => v.name)).toEqual(['Samantha First']);
    expect(cat.yue.map((v) => v.name)).toEqual(['Sin-ji First']);
  });
});

describe('speech playback & mute safety', () => {
  it('chains Cantonese then English via onend in both mode and cancels stale chains', () => {
    const spoken: FakeUtterance[] = [];
    const cancel = vi.fn();
    let speaking = false;
    const voices = [
      fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
      fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    ];

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      get speaking() {
        return speaking;
      },
      pending: false,
      paused: false,
      getVoices: () => voices,
      cancel,
      speak: (u: FakeUtterance) => {
        speaking = true;
        spoken.push(u);
      },
    });

    saveVoice({ mode: 'both', rate: 1.1, pitch: 1.05 });
    expect(speakCallout('tsumo')).toBe(true);
    // Idle synth should not call cancel unnecessarily.
    expect(cancel).not.toHaveBeenCalled();
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('自摸！');
    expect(spoken[0].lang).toBe('zh-HK');
    expect(spoken[0].rate).toBe(1.1);
    expect(spoken[0].pitch).toBe(1.05);

    // Completing u1 chains into English u2.
    spoken[0].onend?.();
    expect(spoken).toHaveLength(2);
    expect(spoken[1].text).toBe('Self-draw! Mahjong!');
    expect(spoken[1].lang).toBe('en-US');

    // Starting a new callout while speaking cancels prior speech and invalidates stale onend/onerror.
    expect(speakCallout('pong')).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(3);
    const pongYue = spoken[2];
    expect(pongYue.text).toBe('碰！');

    // Superseded by another callout before pongYue finishes: firing stale pongYue.onend must NOT speak English Pong!
    expect(speakCallout('kong')).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(spoken).toHaveLength(4);
    expect(spoken[3].text).toBe('槓！');

    pongYue.onend?.();
    pongYue.onerror?.();
    expect(spoken).toHaveLength(4);

    // Active utterance error still chains cleanly to its own English follow-up.
    spoken[3].onerror?.();
    expect(spoken).toHaveLength(5);
    expect(spoken[4].text).toBe('Kong!');
  });

  it('skips unvoiced zh-HK when voices are loaded without any Chinese/Cantonese voice', () => {
    const spoken: FakeUtterance[] = [];
    const englishOnly = [fakeVoice({ name: 'Samantha', lang: 'en-US' })];

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => englishOnly,
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    saveVoice({ mode: 'yue' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);

    saveVoice({ mode: 'both' });
    expect(speakCallout('pong')).toBe(true);
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('Pong!');
    expect(spoken[0].lang).toBe('en-US');
  });

  it('calls synth.resume() when paused and only calls synth.cancel() when speaking or pending', () => {
    const spoken: FakeUtterance[] = [];
    const resume = vi.fn();
    const cancel = vi.fn();
    const state = { speaking: false, pending: false, paused: true };
    const voices = [fakeVoice({ name: 'Samantha', lang: 'en-US' })];

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      get speaking() {
        return state.speaking;
      },
      get pending() {
        return state.pending;
      },
      get paused() {
        return state.paused;
      },
      getVoices: () => voices,
      resume,
      cancel,
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    saveVoice({ mode: 'en' });
    expect(speakCallout('chow')).toBe(true);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();

    state.paused = false;
    state.pending = true;
    expect(speakCallout('pong')).toBe(true);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(2);
  });

  it('suppresses all speech when global settings.sound is false or mode is off', () => {
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [],
      cancel: vi.fn(),
      speak,
    });

    settings.sound = false;
    saveVoice({ mode: 'en' });
    expect(speakCallout('pong')).toBe(false);
    expect(speak).not.toHaveBeenCalled();

    settings.sound = true;
    saveVoice({ mode: 'off' });
    expect(speakCallout('pong')).toBe(false);
    expect(speak).not.toHaveBeenCalled();
  });

  it('handles missing or throwing speechSynthesis without ever throwing', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    expect(() => speakCallout('win')).not.toThrow();
    expect(speakCallout('win')).toBe(false);
    expect(() => playMahjongCue('pong')).not.toThrow();

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => {
        throw new Error('blocked');
      },
      cancel: () => {
        throw new Error('blocked');
      },
      speak: () => {
        throw new Error('blocked');
      },
    });
    expect(() => speakCallout('kong')).not.toThrow();
    expect(speakCallout('kong')).toBe(false);
  });
});
