// Single typed registry for all 30 games: topology, pack model, and lazy component/guide loaders.
// CRITICAL: keep every game and guide behind dynamic `() => import(...)`, and keep metadata,
// game loaders, and guide loaders independently tree-shakeable so the startup entry bundle
// never pulls in visual guide preload manifests, game code, or built-in content packs.
import type { Component } from 'svelte';
import type { GameId, PackGameId } from '../app.config';

export type GameTopology = 'one-phone' | 'room' | 'card-room' | 'duet' | 'arcade';
export type PackMode = 'own' | 'forehead' | 'none';
export type LazyComponent = () => Promise<{ default: Component }>;

export interface GameMeta {
  readonly topology: GameTopology;
  readonly packs: PackMode;
  /** False when the game ships built-in packs only (no on-phone pack creation/import/export). */
  readonly customPacks?: false;
}

export interface GameEntry extends GameMeta {
  readonly loadGame: LazyComponent;
  readonly loadGuide: LazyComponent;
}

export const GAME_META: Readonly<Record<GameId, GameMeta>> = {
  forehead: { topology: 'one-phone', packs: 'own' },
  dial: { topology: 'one-phone', packs: 'own' },
  gibberish: { topology: 'one-phone', packs: 'own' },
  quiz: { topology: 'one-phone', packs: 'own' },
  taboo: { topology: 'one-phone', packs: 'own' },
  quick: { topology: 'one-phone', packs: 'own' },
  snark: { topology: 'room', packs: 'own' },
  salad: { topology: 'room', packs: 'own', customPacks: false },
  brawl: { topology: 'room', packs: 'own' },
  sketch: { topology: 'room', packs: 'own' },
  hand: { topology: 'room', packs: 'own' },
  odd: { topology: 'one-phone', packs: 'forehead' },
  copycat: { topology: 'one-phone', packs: 'none' },
  rather: { topology: 'room', packs: 'own' },
  fish: { topology: 'card-room', packs: 'none' },
  trivia: { topology: 'room', packs: 'own' },
  big2: { topology: 'card-room', packs: 'none' },
  holdem: { topology: 'card-room', packs: 'none' },
  spoons: { topology: 'card-room', packs: 'none' },
  eights: { topology: 'card-room', packs: 'none' },
  likely: { topology: 'room', packs: 'own' },
  reveal: { topology: 'room', packs: 'none' },
  who: { topology: 'duet', packs: 'none' },
  raid: { topology: 'room', packs: 'none' },
  mahjong: { topology: 'room', packs: 'none' },
  snake: { topology: 'duet', packs: 'none' },
  cross: { topology: 'duet', packs: 'none' },
  sweet: { topology: 'arcade', packs: 'none' },
  pong: { topology: 'arcade', packs: 'none' },
  solitaire: { topology: 'arcade', packs: 'none' },
};

/** Lazy page loaders for every game (`App.svelte`). */
export const GAME_LOADERS: Readonly<Record<GameId, LazyComponent>> = {
  forehead: () => import('../games/forehead/Game.svelte'),
  dial: () => import('../games/dial/Game.svelte'),
  gibberish: () => import('../games/gibberish/Game.svelte'),
  quiz: () => import('../games/quiz/Game.svelte'),
  taboo: () => import('../games/taboo/Game.svelte'),
  quick: () => import('../games/quick/Game.svelte'),
  snark: () => import('../games/snark/Game.svelte'),
  salad: () => import('../games/salad/Game.svelte'),
  brawl: () => import('../games/brawl/Game.svelte'),
  sketch: () => import('../games/sketch/Game.svelte'),
  hand: () => import('../games/hand/Game.svelte'),
  odd: () => import('../games/odd/Game.svelte'),
  copycat: () => import('../games/copycat/Game.svelte'),
  rather: () => import('../games/rather/Game.svelte'),
  fish: () => import('../games/fish/Game.svelte'),
  trivia: () => import('../games/trivia/Game.svelte'),
  big2: () => import('../games/big2/Game.svelte'),
  holdem: () => import('../games/holdem/Game.svelte'),
  spoons: () => import('../games/spoons/Game.svelte'),
  eights: () => import('../games/eights/Game.svelte'),
  likely: () => import('../games/likely/Game.svelte'),
  reveal: () => import('../games/reveal/Game.svelte'),
  who: () => import('../games/who/Game.svelte'),
  raid: () => import('../games/raid/Game.svelte'),
  mahjong: () => import('../games/mahjong/Game.svelte'),
  snake: () => import('../games/snake/Game.svelte'),
  cross: () => import('../games/cross/Game.svelte'),
  sweet: () => import('../games/sweet/Game.svelte'),
  pong: () => import('../games/pong/Game.svelte'),
  solitaire: () => import('../games/solitaire/Game.svelte'),
};

/** Lazy Quick look guide loaders for every game (`components/guide/guides.ts`). */
export const GUIDE_LOADERS: Readonly<Record<GameId, LazyComponent>> = {
  forehead: () => import('../components/guide/forehead.svelte'),
  dial: () => import('../components/guide/dial.svelte'),
  gibberish: () => import('../components/guide/gibberish.svelte'),
  quiz: () => import('../components/guide/quiz.svelte'),
  taboo: () => import('../components/guide/taboo.svelte'),
  quick: () => import('../components/guide/quick.svelte'),
  snark: () => import('../components/guide/snark.svelte'),
  salad: () => import('../components/guide/salad.svelte'),
  brawl: () => import('../components/guide/brawl.svelte'),
  sketch: () => import('../components/guide/sketch.svelte'),
  hand: () => import('../components/guide/hand.svelte'),
  odd: () => import('../components/guide/odd.svelte'),
  copycat: () => import('../components/guide/copycat.svelte'),
  rather: () => import('../components/guide/rather.svelte'),
  fish: () => import('../components/guide/fish.svelte'),
  trivia: () => import('../components/guide/trivia.svelte'),
  big2: () => import('../components/guide/big2.svelte'),
  holdem: () => import('../components/guide/holdem.svelte'),
  spoons: () => import('../components/guide/spoons.svelte'),
  eights: () => import('../components/guide/eights.svelte'),
  likely: () => import('../components/guide/likely.svelte'),
  reveal: () => import('../components/guide/reveal.svelte'),
  who: () => import('../components/guide/who.svelte'),
  raid: () => import('../components/guide/raid.svelte'),
  mahjong: () => import('../components/guide/mahjong.svelte'),
  snake: () => import('../components/guide/snake.svelte'),
  cross: () => import('../components/guide/cross.svelte'),
  sweet: () => import('../components/guide/sweet.svelte'),
  pong: () => import('../components/guide/pong.svelte'),
  solitaire: () => import('../components/guide/solitaire.svelte'),
};

const ALL_IDS = /* @__PURE__ */ (() => Object.keys(GAME_META) as GameId[])();

/** Complete combined registry entry per game (metadata + lazy game & guide loaders). */
export const REGISTRY: Readonly<Record<GameId, GameEntry>> = /* @__PURE__ */ (() =>
  Object.fromEntries(
    ALL_IDS.map((id) => [
      id,
      { ...GAME_META[id], loadGame: GAME_LOADERS[id], loadGuide: GUIDE_LOADERS[id] },
    ]),
  ) as Record<GameId, GameEntry>)();

/** Game IDs with no content packs (`packs === 'none'`). */
export const NO_PACKS: readonly GameId[] = /* @__PURE__ */ (() =>
  ALL_IDS.filter((id) => GAME_META[id].packs === 'none'))();

/** Games that borrow another game's pack module (e.g. Odd One Out plays Heads Down. packs). */
export const PACK_BORROWS: Readonly<Partial<Record<GameId, PackGameId>>> = /* @__PURE__ */ (() =>
  Object.fromEntries(
    ALL_IDS.filter((id) => GAME_META[id].packs === 'forehead').map((id) => [id, 'forehead' as PackGameId]),
  ))();

/** Games whose packs players can create, import, and export on a phone. */
export const PACK_GAME_IDS: readonly PackGameId[] = /* @__PURE__ */ (() =>
  ALL_IDS.filter((id): id is PackGameId => GAME_META[id].packs === 'own' && GAME_META[id].customPacks !== false))();

/** All 16 full room games (remote spectators, phone-leader controls, and mid-game host handover). */
export const FULL_ROOM_GAMES: readonly GameId[] = /* @__PURE__ */ (() =>
  ALL_IDS.filter((id) => GAME_META[id].topology === 'room' || GAME_META[id].topology === 'card-room'))();

/** The 5 card-table room games sharing `src/components/cards/`. */
export const CARD_ROOM_GAMES: readonly GameId[] = /* @__PURE__ */ (() =>
  ALL_IDS.filter((id) => GAME_META[id].topology === 'card-room'))();

/** The 3 two-phone `DuetRoom` games. */
export const DUET_GAMES: readonly GameId[] = /* @__PURE__ */ (() =>
  ALL_IDS.filter((id) => GAME_META[id].topology === 'duet'))();

/** True when `id` is a registered game ID. */
export const hasGame = (id: string): id is GameId => Object.prototype.hasOwnProperty.call(GAME_META, id);
