import { load, save } from '../../lib/storage';
import { bigStore } from '../../lib/bigStore';
import { recordPrefs, resolvePref } from '../../lib/prefLearn';
import { keepGame, loadSaved } from '../../lib/room/saved';
import { DEFAULT_SETTINGS, DRAW_TIMES, type Game, type Settings } from './logic';
import type { Drawing } from '../../lib/ink';

export const loadRoom = () => loadSaved('brawl:host', (x) => x as Game);
export const loadGame = () => loadRoom().game;
export const saveGame = (g: Game | null, room: string) => keepGame('brawl:host', g, room);
const ART = 'brawl:art';
export const loadArt = async (): Promise<Record<string, Drawing>> => (await bigStore.get<Record<string, Drawing>>(ART)) ?? {};
export const saveArt = (a: Record<string, Drawing>): Promise<boolean> => bigStore.set(ART, a);
export const clearArt = (): Promise<void> => bigStore.remove(ART);

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>('brawl:settings', {});
  return {
    seconds: resolvePref('brawl', 'seconds', DRAW_TIMES as readonly number[], s.seconds, DEFAULT_SETTINGS.seconds, { trait: 'roundSecs' }),
    packs: Array.isArray(s.packs) && s.packs.length ? s.packs : DEFAULT_SETTINGS.packs,
  };
}
export function saveSettings(s: Settings): void {
  save('brawl:settings', s);
  recordPrefs('brawl', { seconds: s.seconds }, { seconds: 'roundSecs' });
}

type Draft = { id: string; name: string; drawing: Drawing; sent?: boolean };
export const loadDraft = (id: string): Draft => {
  const saved = load<Draft | null>('brawl:draft', null);
  return saved?.id === id ? saved : { id, name: '', drawing: [] };
};
export const saveDraft = (draft: Draft) => save('brawl:draft', draft);
