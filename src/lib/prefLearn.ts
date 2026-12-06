// Local preference learning: remembers which game settings the player actually plays with most
// often on this device (frequency-weighted with gentle recency decay) and suggests exact or
// closest-matching options for defaults and setup hints. Never leaves this device.
import { load, remove, save } from './storage';
import { settings } from './settings.svelte';

/** Cross-game numeric preference families used to suggest close options in new games. */
export type PrefTrait = 'roundSecs' | 'turnSecs';

type Entry = { w: number; n: number; at: number };
type Bucket = Record<string, Entry>;
interface PrefStore {
  games: Record<string, Bucket>;
  traits: Record<string, Bucket>;
}

const KEY = 'prefLearn';
const DECAY = 0.9;
const MIN_PLAYS = 2;
const MIN_WEIGHT = 1.5;
const MAX_ENTRIES = 12;

export interface Suggestion<T> {
  value: T;
  /** 'usual': learned from this exact game; 'close': nearest match from similar games. */
  kind: 'usual' | 'close';
}

function readStore(): PrefStore {
  const raw = load<Partial<PrefStore> | null>(KEY, null);
  return {
    games: raw && typeof raw.games === 'object' && raw.games ? raw.games : {},
    traits: raw && typeof raw.traits === 'object' && raw.traits ? raw.traits : {},
  };
}

function bump(bucket: Bucket, rawValue: string | number | boolean, now: number): Bucket {
  const next: Bucket = {};
  for (const [k, e] of Object.entries(bucket)) {
    if (!e || typeof e.w !== 'number' || !Number.isFinite(e.w)) continue;
    next[k] = { w: +(e.w * DECAY).toFixed(4), n: e.n || 0, at: e.at || 0 };
  }
  const key = String(rawValue);
  const prev = next[key];
  next[key] = { w: +((prev?.w ?? 0) + 1).toFixed(4), n: (prev?.n ?? 0) + 1, at: now };

  const entries = Object.entries(next);
  if (entries.length <= MAX_ENTRIES) return next;
  entries.sort((a, b) => b[1].w - a[1].w || b[1].at - a[1].at);
  return Object.fromEntries(entries.slice(0, MAX_ENTRIES));
}

function topEntry(bucket: Bucket | undefined): { key: string; entry: Entry; totalPlays: number } | null {
  if (!bucket) return null;
  let bestKey = '';
  let best: Entry | null = null;
  let totalPlays = 0;
  for (const [k, e] of Object.entries(bucket)) {
    if (!e || typeof e.w !== 'number' || !Number.isFinite(e.w)) continue;
    totalPlays += e.n || 0;
    if (!best || e.w > best.w || (e.w === best.w && e.at > best.at)) {
      bestKey = k;
      best = e;
    }
  }
  if (!best || totalPlays < MIN_PLAYS || best.w < MIN_WEIGHT) return null;
  return { key: bestKey, entry: best, totalPlays };
}

/** Records settings actually played in a game/round so the app learns this player's habits. */
export function recordPrefs(
  game: string,
  values: Record<string, string | number | boolean | undefined>,
  traits?: Partial<Record<string, PrefTrait>>,
  now = Date.now(),
): void {
  if (!settings.learnPrefs) return;
  const store = readStore();
  let touched = false;
  for (const [field, val] of Object.entries(values)) {
    if (val === undefined) continue;
    const gKey = `${game}:${field}`;
    store.games[gKey] = bump(store.games[gKey] ?? {}, val, now);
    const trait = traits?.[field];
    if (trait && typeof val === 'number' && Number.isFinite(val)) {
      store.traits[trait] = bump(store.traits[trait] ?? {}, val, now);
    }
    touched = true;
  }
  if (touched) save(KEY, store);
}

/**
 * Returns the learned preferred option among `allowed`, or null when not enough history exists.
 * Checks this exact game first ('usual'), then falls back to the closest numeric option in a
 * shared cross-game trait ('close').
 */
export function suggestPref<T extends string | number | boolean>(
  game: string,
  field: string,
  allowed: readonly T[],
  trait?: PrefTrait,
): Suggestion<T> | null {
  if (!settings.learnPrefs || allowed.length === 0) return null;
  const store = readStore();

  // 1. Exact game preference
  const gTop = topEntry(store.games[`${game}:${field}`]);
  if (gTop) {
    const exact = allowed.find((v) => String(v) === gTop.key);
    if (exact !== undefined) return { value: exact, kind: 'usual' };
  }

  // 2. Closest numeric option to the player's most-used value in a shared cross-game trait
  if (trait && allowed.every((v) => typeof v === 'number')) {
    const tTop = topEntry(store.traits[trait]);
    if (tTop) {
      const target = Number(tTop.key);
      if (Number.isFinite(target)) {
        let best = allowed[0] as number;
        let bestDist = Math.abs(best - target);
        for (const v of allowed as readonly number[]) {
          const d = Math.abs(v - target);
          if (d < bestDist) {
            best = v;
            bestDist = d;
          }
        }
        return { value: best as T, kind: 'close' };
      }
    }
  }

  return null;
}

/** Learned default for a setting when the player has not saved one for this game yet. */
export function learnedDefault<T extends string | number | boolean>(
  game: string,
  field: string,
  allowed: readonly T[],
  fallback: T,
  trait?: PrefTrait,
): T {
  return suggestPref(game, field, allowed, trait)?.value ?? fallback;
}

/**
 * Resolves a stored setting: keeps an explicit saved value in the current sitting, defaults to
 * the learned favorite on a brand-new game (no saved value), and on a fresh sitting restores the
 * player's usual favorite if a one-off tweak had left it somewhere else.
 */
export function resolvePref<T extends string | number | boolean>(
  game: string,
  field: string,
  allowed: readonly T[],
  saved: unknown,
  fallback: T,
  opts?: { trait?: PrefTrait; freshSitting?: boolean },
): T {
  const valid = allowed.includes(saved as T);
  if (valid) {
    if (opts?.freshSitting) {
      const s = suggestPref(game, field, allowed, opts.trait);
      if (s?.kind === 'usual') return s.value;
    }
    return saved as T;
  }
  return learnedDefault(game, field, allowed, fallback, opts?.trait);
}

/** True when any local preference history is saved on this device. */
export function hasLearnedPrefs(): boolean {
  const store = readStore();
  return Object.keys(store.games).length > 0 || Object.keys(store.traits).length > 0;
}

/** Clears all locally learned preference history from this device. */
export function clearLearnedPrefs(): void {
  remove(KEY);
}
