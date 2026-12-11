import type { PackGameId } from '../app.config';
import { WIZARD_SERVER } from './wizardServer';

/**
 * Games with a Community entry in their pack list and whose wizard packs are shared. Adding a
 * game here turns both on; its make page (and Add more) then calls `shareWizardPack`.
 */
export const LIBRARY_GAMES: readonly PackGameId[] = ['forehead', 'dial', 'gibberish', 'quick', 'quiz', 'taboo', 'snark', 'brawl', 'hand', 'sketch', 'rather', 'trivia', 'likely'];

export const libraryOn = (game: string): game is PackGameId => !!WIZARD_SERVER && (LIBRARY_GAMES as readonly string[]).includes(game);
