// What Inn Co Hear Ant remembers on this phone: the game in progress, the player list and the
// last setup. Everything goes through the guarded storage helpers.
import { load, remove, save } from '../../lib/storage';
import { learnedDefault } from '../../lib/prefLearn';
import { TIMER_CHOICES, validGame, validSetup, type GameState, type SetupPrefs } from './logic';

const GAME = 'gibberish:game';
const PLAYERS = 'gibberish:players';
const SETUP = 'gibberish:setup';

export const loadGame = (): GameState | null => validGame(load<unknown>(GAME, null));
export const saveGame = (s: GameState | null) => (s ? save(GAME, s) : remove(GAME));

export const loadPlayers = (): string[] => {
  const names = load<unknown>(PLAYERS, []);
  return Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string' && n.trim() !== '') : [];
};
export const savePlayers = (names: string[]) => save(PLAYERS, names);

export function loadSetup(): SetupPrefs {
  const raw = load<unknown>(SETUP, null);
  const setup = validSetup(raw);
  if (raw === null) {
    return { ...setup, seconds: learnedDefault('gibberish', 'seconds', TIMER_CHOICES as readonly number[], setup.seconds, 'turnSecs') };
  }
  return setup;
}
export const saveSetup = (p: SetupPrefs) => save(SETUP, p);
