import { load, save } from '../../lib/storage';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGameLocal, loadSavedLocal } from '../../lib/room/saved';
import { isCode } from '../../lib/room/code';
import { BLIND_CHOICES, DEFAULT_SETTINGS, RISE_CHOICES, STACK_CHOICES, TURN_TIMES, type Game, type Settings } from './logic';

const GAME = 'holdem:host';
const SETTINGS = 'holdem:settings';

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g && typeof g.code === 'string' && isCode(g.code) && Array.isArray(g.players) && Array.isArray(g.roster)
    && Array.isArray(g.seats) && Array.isArray(g.board) && Array.isArray(g.log) && g.chips && typeof g.chips === 'object'
    && g.settings && typeof g.settings === 'object' ? g : null;
}

export const loadRoom = () => loadSavedLocal(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string, localPid: string | null) => keepGameLocal(GAME, g, room, localPid);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  return {
    chips: resolvePref('holdem', 'chips', STACK_CHOICES as readonly number[], s.chips, DEFAULT_SETTINGS.chips),
    blind: resolvePref('holdem', 'blind', BLIND_CHOICES as readonly number[], s.blind, DEFAULT_SETTINGS.blind),
    rise: (RISE_CHOICES as readonly number[]).includes(s.rise!) ? s.rise : DEFAULT_SETTINGS.rise,
    seconds: resolvePref('holdem', 'seconds', TURN_TIMES as readonly number[], s.seconds, DEFAULT_SETTINGS.seconds, { trait: 'turnSecs' }),
  };
}

export function saveSettings(s: Settings): void {
  save(SETTINGS, s);
  recordPrefs('holdem', { chips: s.chips, blind: s.blind, seconds: s.seconds }, { seconds: 'turnSecs' });
}
