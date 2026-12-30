import { load, save } from '../../lib/storage';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGameLocal, loadSavedLocal } from '../../lib/room/saved';
import { isCode } from '../../lib/room/code';
import { DEFAULT_SETTINGS, TARGETS, TURN_TIMES, type Game, type Settings } from './logic';

const GAME = 'eights:host';
const SETTINGS = 'eights:settings';

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g &&
    typeof g.code === 'string' &&
    isCode(g.code) &&
    Array.isArray(g.players) &&
    Array.isArray(g.seats) &&
    Array.isArray(g.roster) &&
    Array.isArray(g.stock) &&
    Array.isArray(g.discard) &&
    Array.isArray(g.log) &&
    g.hands &&
    typeof g.hands === 'object' &&
    g.totals &&
    typeof g.totals === 'object' &&
    g.gone &&
    typeof g.gone === 'object' &&
    g.settings &&
    typeof g.settings === 'object'
    ? g
    : null;
}

export const loadRoom = () => loadSavedLocal(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string, localPid: string | null) => keepGameLocal(GAME, g, room, localPid);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  return {
    target: resolvePref('eights', 'target', TARGETS as readonly number[], s.target, DEFAULT_SETTINGS.target),
    specials: typeof s.specials === 'boolean' ? s.specials : resolvePref('eights', 'specials', [true, false], s.specials, DEFAULT_SETTINGS.specials),
    seconds: resolvePref('eights', 'seconds', TURN_TIMES as readonly number[], s.seconds, DEFAULT_SETTINGS.seconds, { trait: 'turnSecs' }),
  };
}

export function saveSettings(s: Settings): void {
  save(SETTINGS, s);
  recordPrefs('eights', { target: s.target, specials: s.specials, seconds: s.seconds }, { seconds: 'turnSecs' });
}
