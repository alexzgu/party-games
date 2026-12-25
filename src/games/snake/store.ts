// Where Solo Snake keeps its settings and best scores (localStorage via lib/storage).
import { load, save } from '../../lib/storage';
import type { DuoMode } from './duo';
import { DEFAULT_SETTINGS, SPEEDS, bestKey, type Settings, type Speed } from './state';

const MODE_KEY = 'snake:mode';
const SETTINGS_KEY = 'snake:settings';
const BEST_KEY = 'snake:best';

export type Mode = 'solo' | DuoMode;
export const SPEED_LABEL: Record<Speed, string> = { chill: 'Chill', classic: 'Classic', turbo: 'Turbo' };

export function loadMode(): Mode {
  const m = load<unknown>(MODE_KEY, null);
  return m === 'together' || m === 'versus' ? m : 'solo';
}
export const saveMode = (m: Mode): void => save(MODE_KEY, m);

/** Solo's bests keep the keys they always had; Together's stand beside them. */
const keyFor = (s: Settings, mode: Mode): string => (mode === 'solo' ? bestKey(s) : `${mode}:${bestKey(s)}`);

export type Bests = Record<string, number>;

const isSpeed = (v: unknown): v is Speed => typeof v === 'string' && (SPEEDS as readonly string[]).includes(v);

export function loadSettings(): Settings {
  const s = load<unknown>(SETTINGS_KEY, null);
  if (!s || typeof s !== 'object') return { ...DEFAULT_SETTINGS };
  const { speed, wrap } = s as Partial<Record<keyof Settings, unknown>>;
  return {
    speed: isSpeed(speed) ? speed : DEFAULT_SETTINGS.speed,
    wrap: typeof wrap === 'boolean' ? wrap : DEFAULT_SETTINGS.wrap,
  };
}

export const saveSettings = (s: Settings): void => save(SETTINGS_KEY, { speed: s.speed, wrap: s.wrap });

/** Every saved best, dropping anything that is not a whole, non-negative score. */
export function loadBests(): Bests {
  const raw = load<unknown>(BEST_KEY, null);
  const out: Bests = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0) out[k] = v;
  }
  return out;
}

export const loadBest = (s: Settings, mode: Mode = 'solo'): number => loadBests()[keyFor(s, mode)] ?? 0;

/** Records `score` if it beats the best for these settings; says whether it did. */
export function recordBest(s: Settings, score: number, mode: Mode = 'solo'): boolean {
  if (!Number.isInteger(score) || score <= 0) return false;
  const bests = loadBests();
  const key = keyFor(s, mode);
  if (score <= (bests[key] ?? 0)) return false;
  save(BEST_KEY, { ...bests, [key]: score });
  return true;
}
