import index from 'virtual:builtin-index';
import { customStore } from './customStore';
import type {
  BrawlPack, GibberishPack, HandPack, LikelyPack, QuickPack, QuizBoard,
  RatherPack, SaladPack, SketchPack, SnarkPack, SpectrumPack, TabooPack, TriviaPack, WordDeck,
} from '../packTypes';

export const customDecks = customStore<WordDeck>('custom:decks', 'forehead', index.forehead ?? []);
export const customSpectra = customStore<SpectrumPack>('custom:spectra', 'dial', index.dial ?? []);
export const customGibberish = customStore<GibberishPack>('custom:gibberish', 'gibberish', index.gibberish ?? []);
export const customQuiz = customStore<QuizBoard>('custom:quiz', 'quiz', index.quiz ?? []);
export const customTaboo = customStore<TabooPack>('custom:taboo', 'taboo', index.taboo ?? []);
export const customQuick = customStore<QuickPack>('custom:quick', 'quick', index.quick ?? []);
export const customSnark = customStore<SnarkPack>('custom:snark', 'snark', index.snark ?? []);
export const customSalad = customStore<SaladPack>('custom:salad', 'salad', index.salad ?? []);
export const customBrawl = customStore<BrawlPack>('custom:brawl', 'brawl', index.brawl ?? []);
export const customSketch = customStore<SketchPack>('custom:sketch', 'sketch', index.sketch ?? []);
export const customHand = customStore<HandPack>('custom:hand', 'hand', index.hand ?? []);
export const customRather = customStore<RatherPack>('custom:rather', 'rather', index.rather ?? []);
export const customLikely = customStore<LikelyPack>('custom:likely', 'likely', index.likely ?? []);
export const customTrivia = customStore<TriviaPack>('custom:trivia', 'trivia', index.trivia ?? []);

const stores = { decks: customDecks, spectra: customSpectra, gibberish: customGibberish, quiz: customQuiz };

export function isBuiltin(id: string, kind: keyof typeof stores): boolean {
  return stores[kind].isBuiltin(id);
}
