import { load, save } from '../../lib/storage';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGameLocal, loadSavedLocal } from '../../lib/room/saved';
import { isCode } from '../../lib/room/code';
import { DEFAULT_SETTINGS, ROUND_CHOICES, type Game, type Settings } from './logic';

const GAME = 'spoons:host';
const SETTINGS = 'spoons:settings';
const SPEED_CHOICES: readonly Settings['speed'][] = ['normal', 'chill'];

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g && typeof g.code === 'string' && isCode(g.code)
    && Array.isArray(g.players) && Array.isArray(g.kicked) && Array.isArray(g.left)
    && Array.isArray(g.roster) && Array.isArray(g.seats)
    && Array.isArray(g.stock) && Array.isArray(g.discard) && Array.isArray(g.grabs)
    && g.hands && typeof g.hands === 'object'
    && g.picks && typeof g.picks === 'object'
    && g.score && typeof g.score === 'object'
    && g.misses && typeof g.misses === 'object'
    && typeof g.deal === 'number' && Number.isSafeInteger(g.deal) && g.deal >= 0
    && g.settings && typeof g.settings === 'object' ? g : null;
}

export const loadRoom = () => loadSavedLocal(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string, localPid: string | null) =>
  keepGameLocal(GAME, g, room, localPid);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  return {
    rounds: resolvePref('spoons', 'rounds', ROUND_CHOICES as readonly number[], s.rounds, DEFAULT_SETTINGS.rounds),
    speed: resolvePref('spoons', 'speed', SPEED_CHOICES, s.speed, DEFAULT_SETTINGS.speed),
  };
}

export function saveSettings(s: Settings): void {
  save(SETTINGS, s);
  recordPrefs('spoons', { rounds: s.rounds, speed: s.speed });
}
