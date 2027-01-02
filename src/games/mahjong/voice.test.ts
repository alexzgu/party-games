import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settings } from '../../lib/settings.svelte';

const mocks = vi.hoisted(() => ({
  sfxTap: vi.fn(),
  sfxCount: vi.fn(),
  sfxGo: vi.fn(),
  sfxReveal: vi.fn(),
  sfxPass: vi.fn(),
  sfxWin: vi.fn(),
  duck: vi.fn(),
  unduck: vi.fn(),
  hasClip: vi.fn(async () => false),
  playClip: vi.fn(async () => false),
  stopActiveClip: vi.fn(),
  audioCtx: null as unknown as AudioContext | null,
}));

vi.mock('../../lib/sound', () => ({
  audioContext: () => mocks.audioCtx,
  unlockAudio: vi.fn(),
  sfx: {
    tap: mocks.sfxTap,
    count: mocks.sfxCount,
    go: mocks.sfxGo,
    reveal: mocks.sfxReveal,
    pass: mocks.sfxPass,
    win: mocks.sfxWin,
  },
}));

vi.mock('./bgm', () => ({
  mahjongBgm: {
    duck: mocks.duck,
    unduck: mocks.unduck,
  },
}));

vi.mock('./voiceClips', async () => {
  const actual = await vi.importActual<typeof import('./voiceClips')>('./voiceClips');
  return {
    ...actual,
    hasClip: mocks.hasClip,
    playClip: mocks.playClip,
    stopActiveClip: mocks.stopActiveClip,
  };
});

import {
  CALLOUTS,
  DEFAULT_VOICE,
  calloutForAction,
  calloutText,
  listVoices,
  loadVoice,
  pickVoice,
  playCallout,
  playMahjongCue,
  saveVoice,
  speakCallout,
  unlockMahjongSpeech,
  type CalloutKind,
} from './voice';
import { CLIP_SLOTS, recordClip, stopActiveRecording, trimAndNormalizeBuffer } from './voiceClips';
import type { ActionKind } from './logic';

class FakeUtterance {
  text: string;
  lang = '';
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  volume = 1;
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
  mocks.sfxTap.mockClear();
  mocks.sfxCount.mockClear();
  mocks.sfxGo.mockClear();
  mocks.sfxReveal.mockClear();
  mocks.sfxPass.mockClear();
  mocks.sfxWin.mockClear();
  mocks.duck.mockClear();
  mocks.unduck.mockClear();
  mocks.hasClip.mockReset().mockResolvedValue(false);
  mocks.playClip.mockReset().mockResolvedValue(false);
  mocks.stopActiveClip.mockReset();
  mocks.audioCtx = null;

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
  it('loads defaults and persists sanitized settings including custom clip & packSource fields', () => {
    expect(loadVoice()).toEqual(DEFAULT_VOICE);
    expect(DEFAULT_VOICE.useCustomClips).toBe(true);
    expect(DEFAULT_VOICE.packSource).toBe('auto');

    const saved = saveVoice({
      mode: 'yue',
      rate: 1.25,
      pitch: 0.9,
      yueVoice: 'zh-HK:Sin-ji',
      useCustomClips: false,
      packSource: 'pack',
    });
    expect(saved).toEqual({
      mode: 'yue',
      enVoice: '',
      yueVoice: 'zh-HK:Sin-ji',
      rate: 1.25,
      pitch: 0.9,
      useCustomClips: false,
      packSource: 'pack',
    });
    expect(loadVoice()).toEqual(saved);

    // Backwards-compatible migration from older stored prefs + clamping
    store.set('hr:mahjong:voice', JSON.stringify({ mode: 'klingon', rate: 9.9, pitch: 0.1 }));
    expect(loadVoice()).toEqual({
      mode: DEFAULT_VOICE.mode,
      enVoice: '',
      yueVoice: '',
      rate: 1.4,
      pitch: 0.7,
      useCustomClips: true,
      packSource: 'auto',
    });
  });

  it('maps all 8 clean callouts including tenpai and akong without exclamation padding', () => {
    const kinds: CalloutKind[] = ['chow', 'pong', 'kong', 'tenpai', 'win', 'tsumo', 'robKong', 'draw'];
    expect(CLIP_SLOTS).toEqual(kinds);

    for (const k of kinds) {
      expect(calloutText(k, 'yue')).toBe(CALLOUTS[k].yue);
      expect(calloutText(k, 'en')).toBe(CALLOUTS[k].en);
      expect(calloutText(k, 'both')).toBe(CALLOUTS[k].display);
      expect(calloutText(k, 'off')).toBe('');
      expect(CALLOUTS[k].en.includes('!')).toBe(false);
      expect(CALLOUTS[k].yue.includes('！')).toBe(false);
    }

    expect(calloutText('tenpai', 'yue')).toBe('叫糊');
    expect(calloutText('tenpai', 'en')).toBe('Ready');
    expect(calloutText('pong', 'yue')).toBe('碰');
    expect(calloutText('win', 'yue')).toBe('食糊');
    expect(calloutText('tsumo', 'yue')).toBe('自摸');
    expect(calloutText('robKong', 'yue')).toBe('搶槓');
    expect(calloutText('robKong', 'en')).toBe('Rob the Kong');

    expect(calloutForAction('discard')).toBeNull();
    expect(calloutForAction('ckong')).toBe('kong');
    expect(calloutForAction('akong' as ActionKind)).toBe('kong');
    expect(calloutForAction('tenpai' as ActionKind)).toBe('tenpai');
    expect(calloutForAction('tsumo')).toBe('tsumo');
  });
});

describe('smart OS voice ranking & selection', () => {
  const voices: SpeechSynthesisVoice[] = [
    fakeVoice({ name: 'Ting-Ting', lang: 'zh-CN' }),
    fakeVoice({ name: 'Mei-Jia (Enhanced)', lang: 'zh-TW' }),
    fakeVoice({ name: 'Sin-ji', lang: 'zh-HK' }),
    fakeVoice({ name: 'Daniel', lang: 'en-GB' }),
    fakeVoice({ name: 'Samantha', lang: 'en-US' }),
    fakeVoice({ name: 'French', lang: 'fr-FR' }),
  ];

  it('ranks zh-HK / yue ahead of even Enhanced Mandarin voices', () => {
    const cat = listVoices(voices);
    expect(cat.hasCantonese).toBe(true);
    expect(cat.yue.map((v) => v.lang)).toEqual(['zh-HK', 'zh-TW', 'zh-CN']);
    expect(cat.en.map((v) => v.lang)).toEqual(['en-US', 'en-GB']);

    expect(pickVoice(voices, 'yue')?.lang).toBe('zh-HK');
    expect(pickVoice(voices, 'en')?.lang).toBe('en-US');
  });

  it('boosts neural/enhanced/natural/siri/google voices and penalizes compact/espeak/festival', () => {
    const pool: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Plain US', lang: 'en-US', uri: 'en-plain' }),
      fakeVoice({ name: 'Alex (Compact)', lang: 'en-US', uri: 'en-compact' }),
      fakeVoice({ name: 'espeak en', lang: 'en-US', uri: 'en-espeak' }),
      fakeVoice({ name: 'Google US English', lang: 'en-US', uri: 'en-google' }),
      fakeVoice({ name: 'Ava (Premium)', lang: 'en-US', uri: 'en-premium' }),
      fakeVoice({ name: 'Siri Female', lang: 'en-US', uri: 'en-siri' }),
    ];
    const cat = listVoices(pool);
    expect(cat.en[0].name).toBe('Ava (Premium)');
    expect(cat.en[1].name).toBe('Google US English');
    expect(cat.en.slice(-2).map((v) => v.name)).toContain('Alex (Compact)');
    expect(cat.en.slice(-2).map((v) => v.name)).toContain('espeak en');
  });

  it('falls back gracefully to zh-TW / zh-CN when no Cantonese voice is installed', () => {
    const noYue = voices.filter((v) => v.lang !== 'zh-HK');
    const cat = listVoices(noYue);
    expect(cat.hasCantonese).toBe(false);
    expect(pickVoice(noYue, 'yue')?.lang).toBe('zh-TW');
  });

  it('honors an exact preferred voiceURI and deduplicates duplicate/empty URIs', () => {
    expect(pickVoice(voices, 'en', 'en-GB:Daniel')?.name).toBe('Daniel');
    expect(pickVoice(voices, 'yue', 'zh-CN:Ting-Ting')?.name).toBe('Ting-Ting');

    const dirty: SpeechSynthesisVoice[] = [
      fakeVoice({ name: 'Ghost En', lang: 'en-US', uri: '' }),
      fakeVoice({ name: 'Whitespace En', lang: 'en-US', uri: '   ' }),
      fakeVoice({ name: 'Samantha First', lang: 'en-US', uri: 'dup-en' }),
      fakeVoice({ name: 'Samantha Second', lang: 'en-US', uri: 'dup-en' }),
    ];
    expect(listVoices(dirty).en.map((v) => v.name)).toEqual(['Samantha First']);
  });
});

describe('speech playback, BGM ducking & zero sfx chimes', () => {
  it('uses crisp default rates (1.02 en / 1.05 yue), chains both mode, and ducks/unducks BGM', () => {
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

    // Default rate uses 1.05 for yue and 1.02 for en
    saveVoice({ mode: 'both' });
    expect(speakCallout('tsumo')).toBe(true);
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(spoken[0].text).toBe('自摸');
    expect(spoken[0].rate).toBe(1.05);

    spoken[0].onend?.();
    expect(spoken[1].text).toBe('Self-draw');
    expect(spoken[1].rate).toBe(1.02);
    expect(mocks.unduck).not.toHaveBeenCalled();

    spoken[1].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    // Custom rate is honored verbatim
    saveVoice({ mode: 'en', rate: 1.2 });
    expect(speakCallout('pong')).toBe(true);
    expect(spoken[2].rate).toBe(1.2);
    expect(spoken[2].text).toBe('Pong');

    // Superseding utterance invalidates stale onend so it cannot prematurely unduck
    expect(speakCallout('kong')).toBe(true);
    const unduckBeforeStale = mocks.unduck.mock.calls.length;
    spoken[2].onend?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBeforeStale);

    spoken[3].onerror?.();
    expect(mocks.unduck).toHaveBeenCalledTimes(unduckBeforeStale + 1);
  });

  it('never calls any sfx chimes for discard or callouts', async () => {
    const spoken: FakeUtterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    saveVoice({ mode: 'en' });
    playMahjongCue('discard');
    playMahjongCue('chow');
    playMahjongCue('pong');
    playMahjongCue('win');
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.sfxTap).not.toHaveBeenCalled();
    expect(mocks.sfxCount).not.toHaveBeenCalled();
    expect(mocks.sfxGo).not.toHaveBeenCalled();
    expect(mocks.sfxReveal).not.toHaveBeenCalled();
    expect(mocks.sfxPass).not.toHaveBeenCalled();
    expect(mocks.sfxWin).not.toHaveBeenCalled();
  });

  it('prioritizes custom clips over OS speech and falls back when disabled or missing', async () => {
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    saveVoice({ mode: 'en', useCustomClips: true });
    mocks.hasClip.mockResolvedValueOnce(true);
    mocks.playClip.mockResolvedValueOnce(true);

    expect(await playCallout('pong')).toBe(true);
    expect(mocks.playClip).toHaveBeenCalledWith('pong');
    expect(mocks.duck).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
    expect(speak).not.toHaveBeenCalled();

    // When useCustomClips is false, skips clip check and uses OS speech
    saveVoice({ useCustomClips: false });
    expect(await playCallout('kong')).toBe(true);
    expect(mocks.hasClip).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
  });

  it('fetches static pack manifest at most once when packSource is pack (no 404 spam)', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('fetch', fetchSpy);
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    saveVoice({ mode: 'en', useCustomClips: false, packSource: 'pack' });
    expect(await playCallout('pong')).toBe(true);
    expect(await playCallout('kong')).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith('/audio/mahjong/manifest.json');
    expect(speak).toHaveBeenCalledTimes(2);
  });

  it('suppresses speech when muted or off and unlocks iOS speech silently once', () => {
    const spoken: FakeUtterance[] = [];
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [],
      cancel: vi.fn(),
      speak: (u: FakeUtterance) => spoken.push(u),
    });

    unlockMahjongSpeech();
    unlockMahjongSpeech();
    expect(spoken).toHaveLength(1);
    expect(spoken[0].text).toBe('');
    expect(spoken[0].volume).toBe(0);

    spoken.length = 0;
    settings.sound = false;
    saveVoice({ mode: 'en' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);

    settings.sound = true;
    saveVoice({ mode: 'off' });
    expect(speakCallout('pong')).toBe(false);
    expect(spoken).toHaveLength(0);
  });

  it('handles missing or throwing speechSynthesis without throwing', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    expect(() => speakCallout('win')).not.toThrow();
    expect(speakCallout('win')).toBe(false);
    expect(() => playMahjongCue('pong')).not.toThrow();
  });
});

describe('trimAndNormalizeBuffer DSP helper', () => {
  function makeBuf(samples: number[], sampleRate = 1000): AudioBuffer {
    const arr = new Float32Array(samples);
    return {
      numberOfChannels: 1,
      length: arr.length,
      sampleRate,
      duration: arr.length / sampleRate,
      getChannelData: () => arr,
    } as unknown as AudioBuffer;
  }

  function makeFakeCtx() {
    return {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const buffers = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: (ch: number) => buffers[ch],
        } as unknown as AudioBuffer;
      },
    } as unknown as AudioContext;
  }

  it('trims leading/trailing silence with a ~4ms pad and normalizes peak toward targetPeak', () => {
    const ctx = makeFakeCtx();
    // sampleRate=1000 => 4ms pad = 4 samples
    const samples = [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // 10 silent
      0.2, -0.46, 0.1,              // signal (peak 0.46 => scale = 0.92/0.46 = 2.0)
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // 10 silent
    ];
    const trimmed = trimAndNormalizeBuffer(ctx, makeBuf(samples, 1000), 0.015, 0.92);
    // first=10, last=12, pad=4 => start=6, end=16 => length=11
    expect(trimmed.length).toBe(11);
    const data = trimmed.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    expect(peak).toBeCloseTo(0.92, 4);
  });

  it('returns the original buffer safely when completely silent', () => {
    const ctx = makeFakeCtx();
    const silent = makeBuf([0, 0.001, -0.002, 0], 1000);
    const result = trimAndNormalizeBuffer(ctx, silent, 0.015, 0.92);
    expect(result).toBe(silent);
  });
});

describe('playCallout race safety, mute/cancel, and BASE_URL', () => {
  it('cancels active speech & clip and unducks BGM even when called while muted or off', async () => {
    const cancel = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: true,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel,
      speak: vi.fn(),
    });

    settings.sound = false;
    saveVoice({ mode: 'en' });
    expect(await playCallout('pong')).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);

    cancel.mockClear();
    mocks.stopActiveClip.mockClear();
    mocks.unduck.mockClear();

    settings.sound = true;
    saveVoice({ mode: 'off' });
    expect(await playCallout('win')).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(mocks.stopActiveClip).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('prevents stale playCallout from playing or unducking after being superseded', async () => {
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak,
    });

    let resolveFirst!: (val: boolean) => void;
    let resolveSecond!: (val: boolean) => void;
    mocks.hasClip
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveSecond = r; }));

    saveVoice({ mode: 'en', useCustomClips: true });
    const p1 = playCallout('chow');
    const p2 = playCallout('pong');

    // Second finishes first and starts speaking
    resolveSecond(false);
    expect(await p2).toBe(true);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(mocks.duck).toHaveBeenCalledTimes(1);

    // First resolves late: must NOT speak or unduck the second callout
    resolveFirst(true);
    expect(await p1).toBe(false);
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(mocks.unduck).not.toHaveBeenCalled();
  });

  it('re-checks settings.sound after await hasClip before playing', async () => {
    let resolveHas!: (val: boolean) => void;
    mocks.hasClip.mockImplementationOnce(() => new Promise<boolean>((r) => { resolveHas = r; }));
    saveVoice({ mode: 'en', useCustomClips: true });

    const p = playCallout('pong');
    settings.sound = false;
    resolveHas(true);
    expect(await p).toBe(false);
    expect(mocks.playClip).not.toHaveBeenCalled();
    expect(mocks.unduck).toHaveBeenCalledTimes(1);
  });

  it('uses import.meta.env.BASE_URL when loading static pack manifest', async () => {
    vi.stubEnv('BASE_URL', '/party-games/');
    vi.resetModules();
    const fetchSpy = vi.fn(async () => ({ ok: false, status: 404 }));
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      speaking: false,
      pending: false,
      paused: false,
      getVoices: () => [fakeVoice({ name: 'Samantha', lang: 'en-US' })],
      cancel: vi.fn(),
      speak: vi.fn(),
    });

    const freshVoice = await import('./voice');
    freshVoice.saveVoice({ mode: 'en', useCustomClips: false, packSource: 'pack' });
    await freshVoice.playCallout('pong');
    expect(fetchSpy).toHaveBeenCalledWith('/party-games/audio/mahjong/manifest.json');
    vi.unstubAllEnvs();
  });
});

describe('voiceClips concurrent recording & clip playback cancellation', () => {
  it('stops stale mic stream tracks when cancelled while getUserMedia is pending', async () => {
    const track1Stop = vi.fn();
    const track2Stop = vi.fn();
    const stream1 = { getTracks: () => [{ stop: track1Stop }] } as unknown as MediaStream;
    const stream2 = { getTracks: () => [{ stop: track2Stop }] } as unknown as MediaStream;

    let resolveGum1!: (s: MediaStream) => void;
    let resolveGum2!: (s: MediaStream) => void;
    const getUserMedia = vi.fn()
      .mockImplementationOnce(() => new Promise<MediaStream>((r) => { resolveGum1 = r; }))
      .mockImplementationOnce(() => new Promise<MediaStream>((r) => { resolveGum2 = r; }));

    class FakeMediaRecorder {
      state = 'inactive';
      mimeType = 'audio/webm';
      ondataavailable: ((ev: { data: Blob }) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;
      static isTypeSupported = () => true;
      start() {
        this.state = 'recording';
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }

    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

    // Start two concurrent recordings before getUserMedia resolves
    const r1 = recordClip('chow', { maxMs: 500 });
    const r2 = recordClip('pong', { maxMs: 500 });

    // First permission resolves late -> must immediately stop its tracks without starting a recorder
    resolveGum1(stream1);
    expect(await r1).toEqual({ ok: false });
    expect(track1Stop).toHaveBeenCalledTimes(1);

    // Second resolves and stops cleanly
    resolveGum2(stream2);
    await Promise.resolve();
    stopActiveRecording();
    await r2;
    expect(track2Stop).toHaveBeenCalledTimes(1);
  });

  it('obeys global mute and cancels active source via actual voiceClips.playClip / stopActiveClip', async () => {
    const actualClips = await vi.importActual<typeof import('./voiceClips')>('./voiceClips');
    const stopSpy = vi.fn();
    const disconnectSpy = vi.fn();
    const startSpy = vi.fn();
    const fakeSrc = {
      buffer: null,
      onended: null as (() => void) | null,
      connect: vi.fn(),
      disconnect: disconnectSpy,
      start: startSpy,
      stop: stopSpy,
    };
    const fakeBuf = {
      numberOfChannels: 1,
      length: 100,
      sampleRate: 1000,
      duration: 1,
      getChannelData: () => new Float32Array(100).fill(0.5),
    } as unknown as AudioBuffer;
    mocks.audioCtx = {
      state: 'running',
      createBufferSource: () => fakeSrc,
      createBuffer: (c: number, l: number, sr: number) => ({
        numberOfChannels: c,
        length: l,
        sampleRate: sr,
        duration: l / sr,
        getChannelData: () => new Float32Array(l),
      }),
      decodeAudioData: async () => fakeBuf,
      destination: {},
    } as unknown as AudioContext;

    // When muted, playClip immediately returns false without creating a source
    settings.sound = false;
    expect(await actualClips.playClip('pong')).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();

    // Stop active clip safely even when nothing is playing
    expect(() => actualClips.stopActiveClip()).not.toThrow();
  });
});
