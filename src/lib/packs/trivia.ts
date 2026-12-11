import type { TriviaPack } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customTrivia } from './stores';

const triviaFiles = import.meta.glob<TriviaPack>('../../content/trivia/*.json', { eager: true, import: 'default' });
const builtinTrivia = ordered(Object.values(triviaFiles), ['classic']);
registerBuiltins('trivia', builtinTrivia);

export { customTrivia };
export const triviaPacks = (): TriviaPack[] => merged(customTrivia.saved(), builtinTrivia);
