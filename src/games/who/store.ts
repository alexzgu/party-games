// Local storage for Who's That? preferences and in-progress solo/pass games.
// Never stores raw photo data URLs — photo decks store albumId + itemIds and resolve from albums.svelte.ts.
import { load, remove, save } from '../../lib/storage';
import type { BotDifficulty, LocalGameState, LocalMode, StrikeRule } from './logic';

const PREFS_KEY = 'who:prefs';
const SAVED_KEY = 'who:saved';

export interface WhoPrefs {
  mode: LocalMode;
  difficulty: BotDifficulty;
  strikes: StrikeRule;
  deck: 'builtin' | string;
  names: [string, string];
}

const DEFAULT_PREFS: WhoPrefs = {
  mode: 'bot',
  difficulty: 'hard',
  strikes: 1,
  deck: 'builtin',
  names: ['Player 1', 'Player 2'],
};

export function loadPrefs(): WhoPrefs {
  const raw = load<Partial<WhoPrefs>>(PREFS_KEY, DEFAULT_PREFS);
  const mode: LocalMode = raw.mode === 'pass' ? 'pass' : 'bot';
  const difficulty: BotDifficulty = raw.difficulty === 'easy' ? 'easy' : 'hard';
  const strikes: StrikeRule = raw.strikes === 2 ? 2 : 1;
  const deck = typeof raw.deck === 'string' && raw.deck.trim() ? raw.deck : 'builtin';
  const names: [string, string] = Array.isArray(raw.names) && typeof raw.names[0] === 'string' && typeof raw.names[1] === 'string'
    ? [raw.names[0].slice(0, 20) || 'Player 1', raw.names[1].slice(0, 20) || 'Player 2']
    : ['Player 1', 'Player 2'];
  return { mode, difficulty, strikes, deck, names };
}

export function savePrefs(prefs: WhoPrefs): void {
  save(PREFS_KEY, prefs);
}

const isStringArray = (x: unknown): x is string[] => Array.isArray(x) && x.every((v) => typeof v === 'string');

function validSaved(x: unknown): x is LocalGameState {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const r = x as Record<string, unknown>;
  if (r.mode === 'bot') {
    return (
      (r.phase === 'pick' || r.phase === 'play') &&
      (r.difficulty === 'easy' || r.difficulty === 'hard') &&
      (r.strikes === 1 || r.strikes === 2) &&
      typeof r.seed === 'number' &&
      typeof r.playerSecretId === 'string' &&
      typeof r.botSecretId === 'string' &&
      isStringArray(r.flipped) &&
      Array.isArray(r.undoStack) &&
      Array.isArray(r.playerAsked) &&
      Array.isArray(r.botAsked) &&
      (r.botExcluded === undefined || isStringArray(r.botExcluded))
    );
  }
  if (r.mode === 'pass') {
    return (
      (r.phase === 'pick' || r.phase === 'handoff' || r.phase === 'play') &&
      (r.strikes === 1 || r.strikes === 2) &&
      typeof r.deck === 'string' &&
      typeof r.seed === 'number' &&
      isStringArray(r.faceIds) &&
      (r.active === 0 || r.active === 1) &&
      Array.isArray(r.secrets) && r.secrets.length === 2 &&
      Array.isArray(r.flipped) && r.flipped.length === 2
    );
  }
  return false;
}

export function loadSavedGame(): LocalGameState | null {
  const raw = load<unknown>(SAVED_KEY, null);
  return validSaved(raw) ? raw : null;
}

export function saveLocalGame(game: LocalGameState | null): void {
  if (!game || game.phase === 'over') {
    remove(SAVED_KEY);
    return;
  }
  save(SAVED_KEY, game);
}
