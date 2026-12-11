import type { WordDeck } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customDecks } from './stores';

const wordFiles = import.meta.glob<WordDeck>('../../content/forehead/*.json', { eager: true, import: 'default' });

const BUILTIN_DECK_ORDER = [
  'movies', 'tv', 'celebs', 'music', 'characters', 'animals', 'food', 'charades',
  'places', 'everyday', 'jobs', 'sports', 'games', 'throwback', 'internet', 'after-dark',
];

const builtinDecks = ordered(Object.values(wordFiles), BUILTIN_DECK_ORDER);
registerBuiltins('forehead', builtinDecks);

export { customDecks };
export const wordDecks = (): WordDeck[] => merged(customDecks.saved(), builtinDecks);
