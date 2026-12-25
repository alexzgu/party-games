import type { Drawing } from '../../lib/ink';
import { BUILTIN_DECKS } from '../../lib/pictures/builtin';
import type { PictureItem, RevealStyle } from '../../lib/pictures/types';
import { active, type Player } from '../../lib/room/seating';
import type { Clocked } from '../../lib/room/table';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const NAME_MAX = 20;
export const GUESS_MAX = 80;
export const FEED_MAX = 20;
export const ROUND_END_MS = 5000;
export const DRAW_MS = 60_000;
export const ROUND_CHOICES = [4, 6, 8] as const;
export const STEP_CHOICES = [6, 10, 15] as const;

export interface Settings {
  rounds: number;
  style: RevealStyle;
  stepSec: number;
  source: 'builtin' | 'draw' | 'photos';
  decks: string[];
  albumId?: string;
  /** The host's own photos may go to the phones in the room; without it they show on this device alone. */
  share?: true;
}

export function defaultSettings(source: Settings['source'] = 'builtin'): Settings {
  return { rounds: 6, style: source === 'photos' ? 'blur' : 'tiles', stepSec: 10, source,
    decks: BUILTIN_DECKS.map((d) => d.id) };
}
export const DEFAULT_SETTINGS = defaultSettings();

export const DRAW_PROMPTS = [
  'Octopus', 'Bicycle', 'Cupcake', 'Giraffe', 'Treasure Chest', 'Skateboard', 'Pineapple',
  'Robot', 'Mermaid', 'Race Car', 'Snow Globe', 'Jellyfish', 'Bowling Pin', 'Scarecrow',
  'Dragon', 'Rubber Duck', 'Watermelon', 'Alarm Clock', 'Roller Coaster', 'Peacock',
] as const;

export type Phase = 'lobby' | 'draw' | 'reveal' | 'roundEnd' | 'over';
export type Note = 'close' | 'miss' | 'solved';
export type Solve = { stage: number; points: number; at: number };
export type PublicGuess = { pid: string; text: string; close: boolean; at: number };
export type ScoredPlayer = Player & { score: number };
export type Game = Clocked & {
  id: string;
  code: string;
  settings: Settings;
  phase: Phase;
  players: ScoredPlayer[];
  kicked: string[];
  left: string[];
  roster: string[];
  drawPrompts: Record<string, string>;
  drawWords: string[];
  drawings: Record<string, Drawing>;
  items: PictureItem[];
  round: number;
  roundSeed: number;
  stage: number;
  /** Mirrors the table deadline during reveal, null otherwise. */
  stageAt: number | null;
  solved: Record<string, Solve>;
  guesses: PublicGuess[];
  notes: Record<string, Note>;
};

export function newGame(id: string, code: string, settings: Settings = DEFAULT_SETTINGS): Game {
  return {
    id, code, settings: { ...settings, decks: [...settings.decks],
      rounds: ROUND_CHOICES.some((n) => n === settings.rounds) ? settings.rounds : 6,
      stepSec: STEP_CHOICES.some((n) => n === settings.stepSec) ? settings.stepSec : 10 },
    phase: 'lobby', at: 0, deadline: null, paused: null, frozen: null, quiet: null,
    players: [], kicked: [], left: [], roster: [], drawPrompts: {}, drawWords: [], drawings: {}, items: [],
    round: 0, roundSeed: 0, stage: 0, stageAt: null, solved: {}, guesses: [], notes: {},
  };
}

export const pictureAt = (g: Game): PictureItem | undefined => g.items[g.round - 1];
export const scoredPlayers = (g: Game): ScoredPlayer[] => g.players.filter((p) => !g.kicked.includes(p.pid));
export const standings = (g: Game): ScoredPlayer[] => scoredPlayers(g).sort((a, b) => b.score - a.score);
export const stagePoints = (stage: number, first = false) => (5 - stage) * 100 + (first ? 50 : 0);

/** Only active seats with an assignment are expected to draw. */
export const assignedDrawers = (g: Game): string[] =>
  active(g).flatMap(({ pid }) => Object.hasOwn(g.drawPrompts, pid) ? [pid] : []);
