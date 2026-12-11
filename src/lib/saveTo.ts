// The "Save to" picker's rows (components/SaveTo.svelte): "A new pack" always first, then the
// player's own packs, searched and sorted like the pack lists.
import { packAge } from './packTypes';
import { matches, sorted, type SortKey } from './listing';

export interface SavePack { id: string; name: string; emoji?: string; added?: string }

/** The value that means "make a new pack". */
export const NEW_PACK = 'new';

/** The pack rows a search leaves, in the chosen order (packs without a date count as oldest). */
export function packRows(packs: readonly SavePack[], query: string, sort: SortKey): SavePack[] {
  return sorted(packs.filter((p) => matches(p.name, query)), sort, (p) => p.name, packAge);
}

/** What the closed box says for a value: "A new pack" or "Add to 🃏 Name". */
export function saveLabel(packs: readonly SavePack[], value: string): string {
  const p = packs.find((x) => x.id === value);
  return p ? `Add to ${p.emoji ? `${p.emoji} ` : ''}${p.name}` : 'A new pack';
}
