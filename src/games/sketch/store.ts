import { load, save, remove } from '../../lib/storage';
import { bigStore } from '../../lib/bigStore';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGame, loadSaved } from '../../lib/room/saved';
import type { Drawing } from '../../lib/ink';
import { DEFAULT_SETTINGS, DRAW_TIMES, GUESS_TIMES, ROUND_CHOICES, WRITE_TIMES, type Game, type Settings } from './core';

export const loadRoom = () => loadSaved('sketch:host', (x) => x as Game);
export const loadGame = () => loadRoom().game;
/**
 * The game, with its room's id. Drawings from before rooms (`OLD_ART`, ids only) stay readable until
 * a game naming a room is stored: until then a reload reads the game as it was, and its drawings.
 */
export function saveGame(g: Game | null, room: string): boolean {
  const ok = keepGame('sketch:host', g, room);
  if (ok && room) remove(OLD_ART);
  return ok;
}
const ART = 'sketch:drawings';
const OLD_ART = 'sketch:art';
const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/**
 * The drawings of the room `room` (its id, as saved with its game): another room's are none. The
 * record from before drawings carried their room belongs to the one game saved then, which has no
 * room id either (`room` empty); a game with a room id never takes it.
 */
export async function loadArt(room: string): Promise<Record<string, Drawing>> {
  if (!room) return isObject(load<unknown>(OLD_ART, null)) ? load<Record<string, Drawing>>(OLD_ART, {}) : {};
  const s = await bigStore.get<unknown>(ART);
  return isObject(s) && s.room === room && isObject(s.art) ? s.art as Record<string, Drawing> : {};
}
/** Whether it was stored. */
export const saveArt = (a: Record<string, Drawing>, room: string): Promise<boolean> => bigStore.set(ART, { room, art: a });
export const clearArt = (): Promise<void> => { remove(OLD_ART); return bigStore.remove(ART); };

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>('sketch:settings', {});
  const d = DEFAULT_SETTINGS;
  return {
    mode: resolvePref('sketch', 'mode', ['telephone', 'guess'] as const, s.mode, d.mode),
    packs: Array.isArray(s.packs) && s.packs.length ? s.packs : d.packs,
    writeSecs: resolvePref('sketch', 'writeSecs', WRITE_TIMES as readonly number[], s.writeSecs, d.writeSecs, { trait: 'turnSecs' }),
    drawSecs: resolvePref('sketch', 'drawSecs', DRAW_TIMES as readonly number[], s.drawSecs, d.drawSecs, { trait: 'roundSecs' }),
    rounds: resolvePref('sketch', 'rounds', ROUND_CHOICES as readonly number[], s.rounds, d.rounds),
    guessSecs: resolvePref('sketch', 'guessSecs', GUESS_TIMES as readonly number[], s.guessSecs, d.guessSecs, { trait: 'roundSecs' }),
  };
}
export function saveSettings(s: Settings): void {
  save('sketch:settings', s);
  recordPrefs('sketch', { mode: s.mode, writeSecs: s.writeSecs, drawSecs: s.drawSecs, rounds: s.rounds, guessSecs: s.guessSecs }, { writeSecs: 'turnSecs', drawSecs: 'roundSecs', guessSecs: 'roundSecs' });
}

/** What this phone has typed or drawn for one job (a Telephone step, a turn's drawing, a guess), so a reload keeps it. */
export type Draft = { id: string; text: string; drawing: Drawing; sent?: boolean };
export function loadDraft(id: string): Draft {
  const saved = load<Draft | null>('sketch:draft', null);
  return saved?.id === id ? saved : { id, text: '', drawing: [] };
}
/** Whether this phone has saved one for this job, a cleared one too. */
export const hasDraft = (id: string): boolean => load<Draft | null>('sketch:draft', null)?.id === id;
export const saveDraft = (draft: Draft) => save('sketch:draft', draft);
