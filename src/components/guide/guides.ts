import type { Component } from 'svelte';
import type { GameId } from '../../app.config';
import { GUIDE_LOADERS as REGISTRY_GUIDES, type LazyComponent } from '../../lib/registry';

export type GuideLoader = LazyComponent;

/** Lazy visual guide components for every game's Quick look storyboard. */
export const GUIDE_LOADERS: Readonly<Record<GameId, GuideLoader>> = REGISTRY_GUIDES;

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
