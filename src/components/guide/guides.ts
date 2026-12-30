import type { Component } from 'svelte';
import type { GameId } from '../../app.config';

export type GuideLoader = () => Promise<{ default: Component }>;

/** Lazy visual guide components for every game's Quick look storyboard. */
export const GUIDE_LOADERS: Record<GameId, GuideLoader> = {
  forehead: () => import('./forehead.svelte'),
  dial: () => import('./dial.svelte'),
  gibberish: () => import('./gibberish.svelte'),
  quiz: () => import('./quiz.svelte'),
  taboo: () => import('./taboo.svelte'),
  quick: () => import('./quick.svelte'),
  snark: () => import('./snark.svelte'),
  salad: () => import('./salad.svelte'),
  brawl: () => import('./brawl.svelte'),
  sketch: () => import('./sketch.svelte'),
  hand: () => import('./hand.svelte'),
  odd: () => import('./odd.svelte'),
  rather: () => import('./rather.svelte'),
  fish: () => import('./fish.svelte'),
  trivia: () => import('./trivia.svelte'),
  big2: () => import('./big2.svelte'),
  holdem: () => import('./holdem.svelte'),
  spoons: () => import('./spoons.svelte'),
  eights: () => import('./eights.svelte'),
  reveal: () => import('./reveal.svelte'),
  who: () => import('./who.svelte'),
  raid: () => import('./raid.svelte'),
  snake: () => import('./snake.svelte'),
  cross: () => import('./cross.svelte'),
  copycat: () => import('./copycat.svelte'),
  sweet: () => import('./sweet.svelte'),
  pong: () => import('./pong.svelte'),
  solitaire: () => import('./solitaire.svelte'),
  likely: () => import('./likely.svelte'),
};

const cache = new Map<GameId, Component>();

/** Whether this game has a bespoke Quick look visual guide. */
export function hasVisualGuide(id: GameId | null | undefined): id is GameId {
  return !!id && Object.prototype.hasOwnProperty.call(GUIDE_LOADERS, id);
}

/** Returns an already-loaded visual guide synchronously so reopening "?" is instant. */
export function cachedVisualGuide(id: GameId | null | undefined): Component | null {
  return id ? cache.get(id) ?? null : null;
}

/** Lazily loads and caches a game's visual guide component. */
export async function loadVisualGuide(id: GameId): Promise<Component | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  const loader = GUIDE_LOADERS[id];
  if (!loader) return null;
  const mod = await loader();
  cache.set(id, mod.default);
  return mod.default;
}
