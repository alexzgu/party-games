// What Odd One Out remembers on this phone: the game in progress and the last setup, picks
// included (the player list is every pass-the-phone game's: lib/friends.ts), under its own keys (Heads Down.'s picks and settings are never written).
import { load, remove, save } from '../../lib/storage';
import type { GameState } from './logic';
import { validGame, validSetup, type SetupPrefs } from './valid';
import { wordDecks } from '../../lib/packs/forehead';
import { defaultPicks } from './deal';
import { keptPicks } from '../../lib/lend';

const GAME = 'odd:game';
const SETUP = 'odd:setup';

export const loadGame = (): GameState | null => validGame(load<unknown>(GAME, null));
export const saveGame = (s: GameState | null) => (s ? save(GAME, s) : remove(GAME));

export const loadSetup = (): SetupPrefs => validSetup(load<unknown>(SETUP, null));
export const saveSetup = (p: SetupPrefs) => save(SETUP, p);

/** The packs picked in setup now (the first-visit picks when nothing was saved yet, or every picked pack was deleted). */
export function setupPicks(): string[] {
  const decks = wordDecks();
  return keptPicks(decks, loadSetup().packIds ?? defaultPicks(decks), defaultPicks(decks));
}
