// A log of finished rounds and games, newest first, kept on this phone for scorekeeping.
import { GAMES, type GameId } from '../app.config';
import { load, trySave } from './storage';

export interface HistoryEntry {
  id: string;
  game: GameId;
  /** ms since epoch, when it finished */
  at: number;
  /** One line for the list, e.g. "Sam got 7 of 10" or "Early Birds beat Night Owls 10–6". */
  title: string;
  /** Final scores, best first. For a solo Heads Down. round: one row. */
  scores: { name: string; score: number }[];
  /** Packs or decks played. */
  packs: string[];
  /** Stable ids when the game records them, even if a pack is renamed or deleted. */
  packIds?: string[];
  /** Optional lines shown when the entry is opened (words got/passed, clues given...). */
  details?: string[];
  /** False when the round or game was ended before it finished; missing means finished. */
  finished?: boolean;
}

const KEY = 'history';
const MAX = 500;

const inApp = new Set<string>(GAMES.map((g) => g.id));

const strings = (v: unknown) => Array.isArray(v) && v.every(x => typeof x === 'string');

function validEntry(e: HistoryEntry): boolean {
  return !!e && inApp.has(e.game) && typeof e.id === 'string' && !!e.id && typeof e.title === 'string'
    && Number.isFinite(e.at) && Number.isFinite(new Date(e.at).getTime())
    && Array.isArray(e.scores) && e.scores.every(s => s && typeof s.name === 'string' && Number.isFinite(s.score))
    && strings(e.packs) && (e.packIds === undefined || strings(e.packIds))
    && (e.details === undefined || strings(e.details)) && (e.finished === undefined || typeof e.finished === 'boolean');
}

/** Every entry, newest first; those of a game no longer in the app are left out. */
export function history(): HistoryEntry[] {
  const ids = new Set<string>();
  return load<HistoryEntry[]>(KEY, []).filter(e => {
    if (!validEntry(e) || ids.has(e.id)) return false;
    ids.add(e.id);
    return true;
  });
}

/** Keep as many scores as possible, sacrificing older details before any entries. */
function save(entries: HistoryEntry[]): void {
  if (trySave(KEY, entries)) return;
  const next = [...entries];
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i].details === undefined) continue;
    const { details: _details, ...summary } = next[i];
    next[i] = summary;
    if (trySave(KEY, next)) return;
  }
  while (next.length > 1) {
    next.pop();
    if (trySave(KEY, next)) return;
  }
}

/** Adds an entry and returns its id. */
export function record(entry: Omit<HistoryEntry, 'id' | 'at'>): string {
  const full: HistoryEntry = { ...entry, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now() };
  save([full, ...history()].slice(0, MAX));
  return full.id;
}

/** Rewrites fields of an entry in place (e.g. a score fixed after the round). */
export function updateEntry(id: string, patch: Partial<Omit<HistoryEntry, 'id' | 'game'>>): void {
  save(history().map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

export function removeEntry(id: string): void {
  save(history().filter((e) => e.id !== id));
}

export function clearHistory(): void {
  save([]);
}
