import { GAMES, type GameId } from '../app.config';

export type HowToTab = 'visual' | 'text';

const KEY = 'partybox:howto:tab';
const GAME_IDS: ReadonlySet<string> = new Set(GAMES.map((g) => g.id));

/** Reads the player's last chosen HowTo tab; defaults to the visual Quick look. */
export function loadHowToTab(): HowToTab {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return raw === 'text' || raw === 'visual' ? raw : 'visual';
  } catch {
    return 'visual';
  }
}

/** Saves the chosen HowTo tab so the preference follows the player across games. */
export function saveHowToTab(tab: HowToTab): void {
  try {
    globalThis.localStorage?.setItem(KEY, tab);
  } catch {
    // Private browsing or blocked storage: keep running with the in-memory choice.
  }
}

/** Extracts the game id from the first segment of a route path (e.g. '/forehead/play' → 'forehead'). */
export function gameFromRoute(path: string): GameId | null {
  const clean = path.split(/[?#]/, 1)[0];
  const first = clean.replace(/^\/+/, '').split('/', 1)[0];
  return first && GAME_IDS.has(first) ? (first as GameId) : null;
}
