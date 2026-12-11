import type { PackGameId } from '../app.config';

/** What the items are called on screen, plural (all of a pack's lists together). */
const UNIT: Record<PackGameId, string> = {
  forehead: 'words', dial: 'cards', gibberish: 'cards', quiz: 'clues', quick: 'prompts', snark: 'prompts', taboo: 'cards',
  brawl: 'titles', hand: 'cards', sketch: 'items', rather: 'questions', trivia: 'questions', likely: 'prompts',
};

/** What a game's items are called on screen: plural, and one of them ("words", "word"). */
export const unitOf = (game: PackGameId, n = 2): string => (n === 1 ? UNIT[game].slice(0, -1) : UNIT[game]);
