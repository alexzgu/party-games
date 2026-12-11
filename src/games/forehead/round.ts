// Pure round logic: what was shown, the score, fixing mis-tilts, and dealing words.
import { makeBag } from '../../lib/bag';
import type { WordDeck } from '../../lib/packTypes';

export interface Shown { word: string; ok: boolean; packId?: string }
export type Phase = 'ready' | 'play' | 'results';
export type EndReason = 'time' | 'out' | 'done' | 'quit';

export interface Round {
  id: string;
  deckIds: string[];
  seconds: number;
  /** Tilting scores. */
  tilt: boolean;
  /** Tapping scores; missing in rounds saved before the choice existed, which allowed taps. */
  tap?: boolean;
  /** Card pictures show on the play screen; missing (older rounds) means shown. */
  showImages?: boolean;
  shown: Shown[];
  /** The word on screen right now (not yet in `shown`). */
  current: string | null;
  /** Which pack dealt `current` (for "Learn from a round"). */
  currentPackId?: string;
  remainingMs: number;
  phase: Phase;
  ended?: EndReason;
  /** This round's entry in the shared history, rewritten when a mark is fixed. */
  logId?: string;
}

export const ROUND_LENGTHS = [30, 60, 90, 120] as const;

export const MIN_CUSTOM_SECONDS = 5;
export const MAX_CUSTOM_SECONDS = 3 * 3600;

export function isValidSeconds(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && (n === 0 || (n >= MIN_CUSTOM_SECONDS && n <= MAX_CUSTOM_SECONDS));
}

export function formatDuration(seconds: number): string {
  if (seconds === 0) return '∞';
  if (seconds < 120) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (seconds >= 3600) return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`;
  return seconds % 60 === 0 ? `${minutes} min` : `${minutes}:${pad(seconds % 60)}`;
}

export function stepDuration(seconds: number, dir: -1 | 1): number {
  const band = seconds + dir;
  const step = band <= 300 ? 15 : band <= 1800 ? 60 : 300;
  return Math.max(15, Math.min(MAX_CUSTOM_SECONDS, seconds + dir * step));
}

export function parseDurationInput(raw: string): number | null {
  const value = raw.trim().toLowerCase();
  let seconds: number;
  if (/^\d+$/.test(value)) {
    seconds = Number(value);
  } else if (/^\d+(?::[0-5]?\d){1,2}$/.test(value)) {
    seconds = value.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  } else {
    const parts = /^(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?$/.exec(value);
    if (!parts || !value) return null;
    const [, h = '0', m = '0', s = '0'] = parts;
    seconds = Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  return isValidSeconds(seconds) ? seconds : null;
}

export function newRound(deckIds: string[], seconds: number, tilt: boolean, tap = true, showImages = true): Round {
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    deckIds, seconds, tilt, tap, showImages, shown: [], current: null, remainingMs: seconds * 1000, phase: 'ready',
  };
}

/**
 * What scores in this round right now. A tilt-only round on a phone that cannot sense motion
 * (refused, or a browser that never sends it) takes taps instead, so it can still be played.
 */
export function accepts(r: Pick<Round, 'tilt' | 'tap'>, motionLive: boolean): { tilt: boolean; tap: boolean } {
  const tilt = r.tilt && motionLive;
  return { tilt, tap: r.tap !== false || !tilt };
}

export const score = (shown: readonly Shown[]): number => shown.filter((s) => s.ok).length;

/** Flips one result, for fixing a mis-tilt on the results screen. */
export const toggle = (shown: readonly Shown[], i: number): Shown[] =>
  shown.map((s, j) => (j === i ? { ...s, ok: !s.ok } : s));

/** Records the word on screen and moves to the next one. */
export function mark(round: Round, ok: boolean, next: string | null, nextPackId?: string): Round {
  const entry: Shown | null = round.current
    ? (round.currentPackId ? { word: round.current, ok, packId: round.currentPackId } : { word: round.current, ok })
    : null;
  const shown = entry ? [...round.shown, entry] : round.shown;
  return { ...round, shown, current: next, currentPackId: next ? nextPackId : undefined };
}

/**
 * Puts the first word on screen when play opens. `out` is true when there is nothing to
 * deal (empty or deleted decks): the round must end right away instead of waiting forever.
 */
export function openPlay(round: Round, next: () => string | undefined, packOf?: (word: string) => string | undefined): { round: Round; out: boolean } {
  if (round.current) return { round, out: false };
  const first = next();
  return first ? { round: { ...round, current: first, currentPackId: packOf?.(first) }, out: false } : { round, out: true };
}

/**
 * Ends the round. The word left on screen was never played, so it is not in the results; the
 * caller puts it back in its deck (`putBack` on the dealer) so it can come up in a later round.
 */
export function finish(round: Round, reason: EndReason): Round {
  return { ...round, current: null, phase: 'results', ended: reason, remainingMs: reason === 'time' ? 0 : round.remainingMs };
}

const keyOf = (w: string) => w.trim().toLowerCase();

/**
 * Deals from one or several decks. Each deck keeps its own no-repeat bag across rounds and
 * restarts; a word never comes up twice in one round, and the dealer runs dry (undefined)
 * once every word of the chosen decks has been shown this round. `putBack` undoes a deal.
 */
export function makeDealer(decks: readonly WordDeck[], alreadyShown: readonly string[] = [], rand: () => number = Math.random) {
  const pools = decks
    .filter((d) => d.words.length > 0)
    .map((d) => ({ id: d.id, size: d.words.length, words: d.words, bag: makeBag('forehead:' + d.id, d.words, keyOf) }));
  type Pool = (typeof pools)[number];
  /** Which pool dealt each word, so putting one back reaches the right bag. */
  const dealtBy = new Map<string, Pool>();
  const all = new Set(decks.flatMap((d) => d.words.map(keyOf)));
  const shown = new Set(alreadyShown.map(keyOf));
  const total = pools.reduce((n, p) => n + p.size, 0);

  function pickPool() {
    let r = rand() * total;
    for (const p of pools) if ((r -= p.size) < 0) return p;
    return pools[pools.length - 1];
  }

  return {
    next(): string | undefined {
      if (pools.length === 0 || [...all].every((k) => shown.has(k))) return undefined;
      for (let tries = 0; tries < 500; tries++) {
        const pool = pickPool();
        const w = pool.bag.next();
        if (w && !shown.has(keyOf(w))) {
          shown.add(keyOf(w));
          dealtBy.set(keyOf(w), pool);
          return w;
        }
      }
      const left = decks.flatMap((d) => d.words.map((w) => ({ w, id: d.id }))).find((x) => !shown.has(keyOf(x.w)));
      if (left) {
        shown.add(keyOf(left.w));
        const p = pools.find((x) => x.id === left.id);
        if (p) dealtBy.set(keyOf(left.w), p);
        return left.w;
      }
      return undefined;
    },
    /** Which pack id dealt `word`, if known. */
    packOf(word: string): string | undefined {
      return dealtBy.get(keyOf(word))?.id;
    },
    /**
     * The word on screen when the round ended was never played: it goes back into its deck, unseen.
     * A word dealt before a reload has no record here, so every deck holding it takes it back.
     */
    putBack(word: string): void {
      const k = keyOf(word);
      shown.delete(k);
      const from = dealtBy.get(k);
      for (const p of from ? [from] : pools) {
        const own = p.words.find((w) => keyOf(w) === k);
        if (own) p.bag.putBack(own);
      }
      dealtBy.delete(k);
    },
  };
}
