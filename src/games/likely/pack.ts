// Most Likely To's prompts for a room or the one-phone mode: only the picked packs', read as they
// are now, shuffled, one per prompt.
import type { LikelyPack } from '../../lib/packTypes';
import { pickedOr } from '../../lib/lend';
import { shuffle } from '../../lib/random';
import { likelyKey } from './rules';
import { DEFAULT_SETTINGS } from './state';

/** The picked packs that exist; when none of them does, the default picks (Classic), never every pack. */
export const pickedPacks = (packs: readonly LikelyPack[], ids: readonly string[]): LikelyPack[] => pickedOr(packs, ids, DEFAULT_SETTINGS.packs);

/** The picked packs' prompts, shuffled, none twice. */
export function roomPrompts(packs: readonly LikelyPack[], ids: readonly string[], rand: () => number = Math.random): string[] {
  const seen = new Set<string>();
  return shuffle(pickedPacks(packs, ids).flatMap((p) => p.prompts), rand)
    .filter((q) => !seen.has(likelyKey(q)) && !!seen.add(likelyKey(q)));
}
