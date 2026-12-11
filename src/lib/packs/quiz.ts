import type { QuizBoard } from '../packTypes';
import { registerBuiltins } from './builtins';
import { ordered, merged } from './customStore';
import { customQuiz } from './stores';

const quizFiles = import.meta.glob<QuizBoard>('../../content/quiz/*.json', { eager: true, import: 'default' });
const builtinQuiz = ordered(Object.values(quizFiles), ['pop-culture-mix', 'totally-random-trivia', 'throwback-2000s-2010s']);
registerBuiltins('quiz', builtinQuiz);

export { customQuiz };
export const quizBoards = (): QuizBoard[] => merged(customQuiz.saved(), builtinQuiz);
