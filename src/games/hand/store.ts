import { load, save } from '../../lib/storage';
import { keepGame, loadSaved } from '../../lib/room/saved';
import { isCode } from '../../lib/room/code';
import { ANSWER_TIMES, DEFAULT_SETTINGS, EACH, HANDS, JUDGES, TARGETS, type Game, type Settings } from './logic';

const GAME = 'hand:host';
const SETTINGS = 'hand:settings';

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g && typeof g.code === 'string' && isCode(g.code) && Array.isArray(g.players) && g.hands && Array.isArray(g.deck) ? g : null;
}
export const loadRoom = () => loadSaved(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string) => keepGame(GAME, g, room);

const oneOf = <T>(list: readonly T[], x: unknown, fallback: T): T => list.includes(x as T) ? x as T : fallback;

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  const d = DEFAULT_SETTINGS;
  return {
    seconds: oneOf(ANSWER_TIMES, s.seconds, d.seconds), target: oneOf(TARGETS, s.target, d.target),
    packs: Array.isArray(s.packs) && s.packs.length ? s.packs.filter((p) => typeof p === 'string') : d.packs,
    trade: s.trade === true, house: s.house === true, blanks: s.blanks === true,
    hand: oneOf<number>(HANDS, s.hand, d.hand), each: oneOf<number>(EACH, s.each, d.each), judges: oneOf<number>(JUDGES, s.judges, d.judges),
    swap: s.swap === true, crown: s.crown === true,
  };
}
export const saveSettings = (s: Settings) => save(SETTINGS, s);
