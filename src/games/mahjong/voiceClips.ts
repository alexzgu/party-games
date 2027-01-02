// Custom voice-acting recorder and clip store for Hong Kong Mahjong callouts.
// Persists compact base64 audio clips in bigStore (IndexedDB-backed) with silence trimming and peak normalization.
import { bigStore } from '../../lib/bigStore';
import { settings } from '../../lib/settings.svelte';
import { audioContext } from '../../lib/sound';

export type ClipSlot = 'chow' | 'pong' | 'kong' | 'tenpai' | 'win' | 'tsumo' | 'robKong' | 'draw';

export const CLIP_SLOTS: readonly ClipSlot[] = [
  'chow',
  'pong',
  'kong',
  'tenpai',
  'win',
  'tsumo',
  'robKong',
  'draw',
];

const KEY_PREFIX = 'mahjong:voice-clip:';
const MAX_IMPORT_BYTES = 2.5 * 1024 * 1024;
const DEFAULT_MAX_RECORD_MS = 2500;
const ALLOWED_EXTS = new Set(['mp3', 'wav', 'm4a', 'ogg', 'webm', 'aac']);

interface StoredClip {
  mime: string;
  data: string;
  updatedAt: number;
}

const clipKey = (slot: ClipSlot) => `${KEY_PREFIX}${slot}`;

const bufferCache = new Map<ClipSlot, AudioBuffer>();
const existsCache = new Map<ClipSlot, boolean>();
const listeners = new Set<() => void>();

let activeRecorder: MediaRecorder | null = null;
let activeStream: MediaStream | null = null;
let activeTimer: ReturnType<typeof setTimeout> | null = null;
let recGen = 0;

let activeClipSource: AudioBufferSourceNode | null = null;
let activeClipDone: ((ok: boolean) => void) | null = null;
let clipPlaySeq = 0;

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore subscriber errors */
    }
  }
}

export function subscribeClips(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  return 'webm';
}

function mimeFromName(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'm4a' || ext === 'aac') return 'audio/mp4';
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return 'audio/ogg';
  return 'audio/webm';
}

function isValidStoredClip(raw: unknown): raw is StoredClip {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Partial<StoredClip>;
  return typeof r.mime === 'string' && typeof r.data === 'string' && r.data.length > 0;
}

/**
 * Trims leading/trailing silence below `threshold` (keeping a ~4ms safety pad on each edge)
 * and peak-normalizes the remaining slice toward `targetPeak`.
 */
export function trimAndNormalizeBuffer(
  ctx: AudioContext,
  buf: AudioBuffer,
  threshold = 0.015,
  targetPeak = 0.92,
): AudioBuffer {
  const channels = buf.numberOfChannels;
  const len = buf.length;
  if (channels <= 0 || len <= 0) return buf;

  let first = -1;
  let last = -1;

  for (let ch = 0; ch < channels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      if (Math.abs(data[i]) >= threshold) {
        if (first === -1 || i < first) first = i;
        if (i > last) last = i;
      }
    }
  }

  if (first === -1 || last === -1) return buf;

  const pad = Math.round(buf.sampleRate * 0.004);
  const start = Math.max(0, first - pad);
  const end = Math.min(len - 1, last + pad);
  const trimmedLen = end - start + 1;

  let peak = 0;
  for (let ch = 0; ch < channels; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = start; i <= end; i++) {
      const a = Math.abs(data[i]);
      if (a > peak) peak = a;
    }
  }

  const scale = peak > 0.0005 ? Math.min(targetPeak / peak, 12) : 1;
  const out = ctx.createBuffer(channels, trimmedLen, buf.sampleRate);
  for (let ch = 0; ch < channels; ch++) {
    const src = buf.getChannelData(ch);
    const dst = out.getChannelData(ch);
    for (let i = 0; i < trimmedLen; i++) {
      const v = src[start + i] * scale;
      dst[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
  return out;
}

export function isRecordingSupported(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );
  } catch {
    return false;
  }
}

export function pickRecorderMime(): string {
  try {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
    if (typeof MediaRecorder.isTypeSupported !== 'function') return candidates[0];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    }
    return '';
  } catch {
    return '';
  }
}

export function stopActiveRecording(): void {
  recGen++;
  if (activeTimer !== null) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  const rec = activeRecorder;
  activeRecorder = null;
  activeStream = null;
  if (rec && rec.state !== 'inactive') {
    try {
      rec.stop();
    } catch {
      /* ignore */
    }
  }
}

export function stopActiveClip(): void {
  clipPlaySeq++;
  const done = activeClipDone;
  activeClipDone = null;
  const src = activeClipSource;
  activeClipSource = null;
  if (src) {
    try {
      src.onended = null;
      src.stop();
    } catch {
      /* ignore InvalidStateError when already stopped */
    }
    try {
      src.disconnect();
    } catch {
      /* ignore */
    }
  }
  if (done) done(false);
}

async function decodeBytes(bytes: Uint8Array, ctx: AudioContext): Promise<AudioBuffer> {
  const copy = bytes.slice().buffer;
  return await ctx.decodeAudioData(copy);
}

async function saveClipBytes(
  slot: ClipSlot,
  bytes: Uint8Array,
  mime: string,
): Promise<{ ok: boolean; error?: string }> {
  if (bytes.byteLength === 0) {
    return { ok: false, error: 'Recording was empty.' };
  }

  const ctx = audioContext();
  let trimmed: AudioBuffer | null = null;
  if (ctx) {
    try {
      const decoded = await decodeBytes(bytes, ctx);
      trimmed = trimAndNormalizeBuffer(ctx, decoded);
    } catch {
      return { ok: false, error: 'Could not decode that audio clip.' };
    }
  }

  const record: StoredClip = {
    mime: mime || 'audio/webm',
    data: bytesToBase64(bytes),
    updatedAt: Date.now(),
  };

  const saved = await bigStore.set(clipKey(slot), record);
  if (!saved) {
    return { ok: false, error: 'Could not save clip — device storage may be full.' };
  }

  if (trimmed) bufferCache.set(slot, trimmed);
  else bufferCache.delete(slot);
  existsCache.set(slot, true);
  notify();
  return { ok: true };
}

export async function recordClip(
  slot: ClipSlot,
  opts?: { maxMs?: number },
): Promise<{ ok: boolean; error?: string }> {
  if (!isRecordingSupported()) {
    return { ok: false, error: 'Voice recording is not supported on this browser.' };
  }

  stopActiveRecording();
  const myGen = ++recGen;

  const maxMs = Math.max(300, Math.min(opts?.maxMs ?? DEFAULT_MAX_RECORD_MS, 10_000));
  let stream: MediaStream | null = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (myGen !== recGen) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      stream = null;
      return { ok: false };
    }

    const mime = pickRecorderMime();
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    const chunks: BlobPart[] = [];

    activeStream = stream;
    activeRecorder = rec;

    const blob = await new Promise<Blob>((resolve, reject) => {
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onerror = () => reject(new Error('Recording failed.'));
      rec.onstop = () => {
        const finalMime = rec.mimeType || mime || 'audio/webm';
        resolve(new Blob(chunks, { type: finalMime }));
      };
      rec.start();
      activeTimer = setTimeout(() => {
        if (rec.state !== 'inactive') {
          try {
            rec.stop();
          } catch {
            /* ignore */
          }
        }
      }, maxMs);
    });

    const bytes = new Uint8Array(await blob.arrayBuffer());
    return await saveClipBytes(slot, bytes, blob.type || mime || 'audio/webm');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (/denied|permission|notallowed/i.test(msg)) {
      return { ok: false, error: 'Microphone permission was denied.' };
    }
    return { ok: false, error: msg || 'Could not record audio.' };
  } finally {
    if (myGen === recGen) {
      if (activeTimer !== null) {
        clearTimeout(activeTimer);
        activeTimer = null;
      }
      activeRecorder = null;
      activeStream = null;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
    }
  }
}

export async function hasClip(slot: ClipSlot): Promise<boolean> {
  if (bufferCache.has(slot)) return true;
  if (existsCache.has(slot)) return existsCache.get(slot)!;
  try {
    const raw = await bigStore.get<StoredClip>(clipKey(slot));
    const exists = isValidStoredClip(raw);
    existsCache.set(slot, exists);
    return exists;
  } catch {
    return false;
  }
}

export async function listClips(): Promise<ClipSlot[]> {
  const results = await Promise.all(CLIP_SLOTS.map(async (slot) => ((await hasClip(slot)) ? slot : null)));
  return results.filter((s): s is ClipSlot => s !== null);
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

export async function playClip(slot: ClipSlot): Promise<boolean> {
  stopActiveClip();
  if (!settings.sound) return false;
  const ctx = audioContext();
  if (!ctx) return false;
  const mySeq = clipPlaySeq;

  try {
    let buf = bufferCache.get(slot) ?? null;
    if (!buf) {
      const raw = await bigStore.get<StoredClip>(clipKey(slot));
      if (mySeq !== clipPlaySeq || !settings.sound) return false;
      if (!isValidStoredClip(raw)) {
        existsCache.set(slot, false);
        return false;
      }
      existsCache.set(slot, true);
      const bytes = base64ToBytes(raw.data);
      const decoded = await decodeBytes(bytes, ctx);
      if (mySeq !== clipPlaySeq || !settings.sound) return false;
      buf = trimAndNormalizeBuffer(ctx, decoded);
      bufferCache.set(slot, buf);
    }

    if (!(await ensureRunningContext(ctx)) || mySeq !== clipPlaySeq || !settings.sound) return false;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    activeClipSource = src;

    return await new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(safety);
        if (activeClipSource === src) activeClipSource = null;
        if (activeClipDone === done) activeClipDone = null;
        try {
          src.onended = null;
          src.disconnect();
        } catch {
          /* ignore */
        }
        resolve(ok);
      };
      activeClipDone = done;
      const safetyMs = Math.max(400, Math.ceil((buf?.duration ?? 1) * 1000) + 500);
      const safety = setTimeout(() => done(ctx.state === 'running'), safetyMs);
      src.onended = () => done(true);
      try {
        src.start(0);
      } catch {
        done(false);
      }
    });
  } catch {
    return false;
  }
}

export async function deleteClip(slot: ClipSlot): Promise<void> {
  bufferCache.delete(slot);
  existsCache.set(slot, false);
  await bigStore.remove(clipKey(slot));
  notify();
}

export async function clearAllClips(): Promise<void> {
  bufferCache.clear();
  for (const slot of CLIP_SLOTS) existsCache.set(slot, false);
  await bigStore.clearPrefix(KEY_PREFIX);
  notify();
}

export async function downloadClip(slot: ClipSlot): Promise<boolean> {
  try {
    if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
    const raw = await bigStore.get<StoredClip>(clipKey(slot));
    if (!isValidStoredClip(raw)) return false;

    const bytes = base64ToBytes(raw.data);
    const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: raw.mime });
    const url = URL.createObjectURL(blob);
    const ext = extFromMime(raw.mime);

    const a = document.createElement('a');
    a.href = url;
    a.download = `mahjong-${slot}.${ext}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* ignore */
      }
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

export async function importClipFile(
  slot: ClipSlot,
  file: File,
): Promise<{ ok: boolean; error?: string }> {
  if (!file) return { ok: false, error: 'No file selected.' };
  if (file.size <= 0) return { ok: false, error: 'Selected file is empty.' };
  if (file.size > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'File is too large (max 2.5 MB).' };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const looksAudio = file.type.startsWith('audio/') || ALLOWED_EXTS.has(ext);
  if (!looksAudio) {
    return { ok: false, error: 'Please choose an audio file (.mp3, .wav, .m4a, .ogg, .webm).' };
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = file.type || mimeFromName(file.name);
    bufferCache.delete(slot);
    return await saveClipBytes(slot, bytes, mime);
  } catch {
    return { ok: false, error: 'Could not read that audio file.' };
  }
}
