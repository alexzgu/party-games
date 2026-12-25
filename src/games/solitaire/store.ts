// What Solitaire keeps on this phone: the game with its last undos, and the wins (localStorage via lib/storage).
import { load, remove, save } from '../../lib/storage';
import { valid, type Draw, type Game } from './logic';

const GAME = 'solitaire:game', STATS = 'solitaire:stats', DRAW = 'solitaire:draw';
/** Undos kept through a reload; the page itself keeps them all. */
const KEEP = 40;

export interface Saved { game: Game; past: Game[]; seconds: number }
export const saveGame = (s: Saved | null): void => (s ? save(GAME, { ...s, past: s.past.slice(-KEEP) }) : remove(GAME));
export function loadGame(): Saved | null {
  const s = load<Saved | null>(GAME, null);
  const game = valid(s?.game);
  if (!s || !game) return null;
  return { game, past: Array.isArray(s.past) ? s.past.map(valid).filter((g) => g !== null) : [], seconds: Number.isFinite(s.seconds) && s.seconds >= 0 ? s.seconds : 0 };
}

export const loadDraw = (): Draw => (load<unknown>(DRAW, 1) === 3 ? 3 : 1);
export const saveDraw = (d: Draw): void => save(DRAW, d);

export interface Stats {
  /** Deals that had a first move. */
  played: number;
  won: number;
  /** The quickest win in seconds, 0 for none, per number of cards turned. */
  best: Record<Draw, number>;
}
const count = (x: unknown): number => (Number.isInteger(x) && (x as number) > 0 ? (x as number) : 0);
export function loadStats(): Stats {
  const s = load<Partial<Stats> | null>(STATS, null);
  return { played: count(s?.played), won: count(s?.won), best: { 1: count(s?.best?.[1]), 3: count(s?.best?.[3]) } };
}
export const countPlayed = (): void => { const s = loadStats(); save(STATS, { ...s, played: s.played + 1 }); };
/** Counts a win; says whether it is the quickest. */
export function countWon(draw: Draw, seconds: number): boolean {
  const s = loadStats(), took = Math.max(1, Math.round(seconds)), quickest = !s.best[draw] || took < s.best[draw];
  save(STATS, { ...s, won: s.won + 1, best: { ...s.best, [draw]: quickest ? took : s.best[draw] } });
  return quickest;
}
