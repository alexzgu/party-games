import { load, save } from '../../lib/storage';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGameLocal, loadSavedLocal } from '../../lib/room/saved';
import { isCode } from '../../lib/room/code';
import { DEAL_COUNTS, DEFAULT_SETTINGS, TURN_TIMES, type Game, type Settings } from './logic';

const GAME = 'big2:host';
const SETTINGS = 'big2:settings';

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g && typeof g.code === 'string' && isCode(g.code) && Array.isArray(g.players) && Array.isArray(g.seats) && Array.isArray(g.roster)
    && Array.isArray(g.passed) && Array.isArray(g.log) && g.hands && typeof g.hands === 'object' && g.totals && typeof g.totals === 'object'
    && g.gone && typeof g.gone === 'object' && g.settings && typeof g.settings === 'object' ? rescored(g) : null;
}
/** A game saved under the old scoring, where points counted against you, goes on from nothing each. */
export const rescored = (g: Game): Game => (g.scoring === 2 ? g : { ...g, scoring: 2, totals: {}, result: g.result && { ...g.result, rows: g.result.rows.map((r) => ({ ...r, points: 0 })) } });
export const loadRoom = () => loadSavedLocal(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string, localPid: string | null) => keepGameLocal(GAME, g, room, localPid);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  return {
    deals: resolvePref('big2', 'deals', DEAL_COUNTS as readonly number[], s.deals, DEFAULT_SETTINGS.deals),
    seconds: resolvePref('big2', 'seconds', TURN_TIMES as readonly number[], s.seconds, DEFAULT_SETTINGS.seconds, { trait: 'turnSecs' }),
  };
}
export function saveSettings(s: Settings): void {
  save(SETTINGS, s);
  recordPrefs('big2', { deals: s.deals, seconds: s.seconds }, { seconds: 'turnSecs' });
}
