// What Copycat remembers on this phone (localStorage via lib/storage).
import { load, remove, save } from '../../lib/storage';
import { LIVES, valid, type Game } from './logic';

const SETUP = 'copycat:setup', BEST = 'copycat:best', GAME = 'copycat:game';

export interface Setup { solo: boolean; lives: number; remind: boolean }

export function loadSetup(): Setup {
  const s = load<Partial<Setup> | null>(SETUP, null);
  return { solo: s?.solo === true, lives: LIVES.find((n) => n === s?.lives) ?? 1, remind: s?.remind === true };
}
export const saveSetup = (s: Setup): void => save(SETUP, s);

/** The game going on, kept through a reload. */
export const loadGame = (): Game | null => valid(load<unknown>(GAME, null));
export const saveGame = (g: Game): void => (g.phase === 'over' ? remove(GAME) : save(GAME, g));

export function loadBest(): number {
  const n = load<unknown>(BEST, 0);
  return Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0;
}
/** Keeps `n` if it is the longest solo pattern so far; says whether it is. */
export function recordBest(n: number): boolean {
  if (n <= loadBest()) return false;
  save(BEST, n);
  return true;
}
