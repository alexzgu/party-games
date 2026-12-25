import { BUILTIN_DECKS } from '../../lib/pictures/builtin';
import type { RevealStyle } from '../../lib/pictures/types';
import { isCode } from '../../lib/room/code';
import { keepGame, loadSaved } from '../../lib/room/saved';
import { load, save } from '../../lib/storage';
import { DEFAULT_SETTINGS, ROUND_CHOICES, STEP_CHOICES, type Game, type Settings } from './state';

const GAME = 'reveal:host';
const SETTINGS = 'reveal:settings';

const STYLES: readonly RevealStyle[] = ['tiles', 'blur', 'zoom'];
const SOURCES: readonly Settings['source'][] = ['builtin', 'draw', 'photos'];
const VALID_DECKS = new Set<string>(BUILTIN_DECKS.map((d) => d.id));

function validGame(x: unknown): Game | null {
  const g = x as Game | null;
  return g && typeof g.code === 'string' && isCode(g.code) && typeof g.phase === 'string' &&
    Array.isArray(g.players) && Array.isArray(g.items) && !!g.settings && typeof g.settings === 'object'
    ? g : null;
}

export const loadRoom = () => loadSaved(GAME, validGame);
export const loadGame = (): Game | null => loadRoom().game;
export const saveGame = (g: Game | null, room: string) => keepGame(GAME, g, room);

const oneOf = <T>(list: readonly T[], x: unknown, fallback: T): T => list.includes(x as T) ? x as T : fallback;

export function loadSettings(): Settings {
  const s = load<Partial<Settings>>(SETTINGS, {});
  const d = DEFAULT_SETTINGS;
  const decks = Array.isArray(s.decks)
    ? s.decks.filter((id): id is string => typeof id === 'string' && VALID_DECKS.has(id))
    : [];
  const albumId = typeof s.albumId === 'string' && s.albumId ? s.albumId : undefined;
  return {
    rounds: oneOf(ROUND_CHOICES, s.rounds, d.rounds),
    style: oneOf(STYLES, s.style, d.style),
    stepSec: oneOf(STEP_CHOICES, s.stepSec, d.stepSec),
    source: oneOf(SOURCES, s.source, d.source),
    decks: decks.length ? decks : [...d.decks],
    ...(albumId ? { albumId } : {}),
    ...(s.share === true ? { share: true as const } : {}),
  };
}

export const saveSettings = (s: Settings) => save(SETTINGS, s);
