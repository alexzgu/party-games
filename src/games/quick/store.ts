// What Brain Freeze remembers on this phone: the game in progress and the last setup
// (the player list is every pass-the-phone game's: lib/friends.ts). Everything goes through the guarded storage helpers.
import { load, remove, save } from '../../lib/storage';
import { learnedDefault } from '../../lib/prefLearn';
import { SECONDS_CHOICES, validGame, validSetup, type GameState, type SetupPrefs } from './logic';

const GAME = 'quick:game';
const SETUP = 'quick:setup';

export const loadGame = (): GameState | null => validGame(load<unknown>(GAME, null));
export const saveGame = (s: GameState | null) => (s ? save(GAME, s) : remove(GAME));

export function loadSetup(): SetupPrefs {
  const raw = load<unknown>(SETUP, null);
  const setup = validSetup(raw);
  if (raw === null) {
    return { ...setup, seconds: learnedDefault('quick', 'seconds', SECONDS_CHOICES as readonly number[], setup.seconds, 'turnSecs') };
  }
  return setup;
}
export const saveSetup = (p: SetupPrefs) => save(SETUP, p);
