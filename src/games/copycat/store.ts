// What Copycat remembers on this phone (localStorage via lib/storage).
import { load, remove, save } from '../../lib/storage';
import { LIVES, MAX_PLAYERS, valid, type Game } from './logic';

const PLAYERS = 'copycat:players', SETUP = 'copycat:setup', BEST = 'copycat:best', GAME = 'copycat:game';
/** The same friends as in the other pass-round games, for a first game here. */
const OTHERS = ['quick:players', 'gibberish:players'];

export interface Setup { solo: boolean; lives: number; remind: boolean }

const names = (x: unknown): string[] =>
  Array.isArray(x) ? [...new Set(x.filter((n): n is string => typeof n === 'string' && n.trim() !== ''))].slice(0, MAX_PLAYERS) : [];

export const loadPlayers = (): string[] => {
  for (const key of [PLAYERS, ...OTHERS]) { const list = names(load<unknown>(key, null)); if (list.length) return list; }
  return [];
};
export const savePlayers = (list: string[]): void => save(PLAYERS, list);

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
