import { isCode } from '../../lib/room/code';
import { keepGame, loadSaved } from '../../lib/room/saved';
import { load, save } from '../../lib/storage';
import { BOSS_IDS } from './bosses';
import { DEFAULT_SETTINGS, type BossPick, type Difficulty, type Game, type Settings } from './state';

const GAME = 'raid:host';
const SETTINGS = 'raid:settings';

const PHASES = ['lobby', 'battle', 'over'];
const BOSS_PICKS: readonly BossPick[] = ['random', ...BOSS_IDS];
const DIFFS: readonly Difficulty[] = ['normal', 'heroic'];

export function validGame(x: unknown): Game | null {
  if (!x || typeof x !== 'object') return null;
  const g = x as Game;
  const ok =
    typeof g.id === 'string' &&
    typeof g.code === 'string' &&
    isCode(g.code) &&
    PHASES.includes(g.phase) &&
    typeof g.at === 'number' &&
    Array.isArray(g.players) &&
    Array.isArray(g.kicked) &&
    Array.isArray(g.left) &&
    Array.isArray(g.feed) &&
    !!g.settings &&
    typeof g.settings === 'object' &&
    g.players.every((p) => p && typeof p.pid === 'string' && typeof p.name === 'string' && typeof p.hp === 'number');
  return ok ? g : null;
}

export const loadRoom = () => loadSaved(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string) => keepGame(GAME, g, room);

const oneOf = <T>(list: readonly T[], x: unknown, fallback: T): T => (list.includes(x as T) ? (x as T) : fallback);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  return {
    boss: oneOf(BOSS_PICKS, s.boss, DEFAULT_SETTINGS.boss),
    difficulty: oneOf(DIFFS, s.difficulty, DEFAULT_SETTINGS.difficulty),
  };
}

export const saveSettings = (s: Settings): void => save(SETTINGS, s);
