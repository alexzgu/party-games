// Bulk selection helpers for PackList ("All shown" / "Only mine" / "Clear").
// Pure functions so every multi-select pack game gets bulk actions through its existing selection state.

export interface BulkPackItem {
  id: string;
  custom?: boolean;
}

export interface BulkTargets {
  /** IDs of all currently visible packs, in order, deduplicated. */
  allShown: string[];
  /** Target selection that adds every visible pack while keeping any hidden selections intact. */
  withAllShown: string[];
  /** Target selection keeping hidden selections intact while selecting only visible custom packs. */
  onlyMine: string[];
  /** True when at least one visible pack is not currently selected. */
  canSelectAll: boolean;
  /** True when at least one custom pack is visible and the selection does not already match `onlyMine`. */
  canOnlyMine: boolean;
  /** True when more than one pack is currently selected. */
  canClear: boolean;
}

function uniqueIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Exact list of IDs to toggle so `currentSelected` becomes `targetIds` (ignoring duplicates and
 * order). Lists additions before removals so a caller that refuses to empty the selection never
 * temporarily drops to zero items while switching sets.
 */
export function idsToToggle(currentSelected: readonly string[], targetIds: readonly string[]): string[] {
  const current = uniqueIds(currentSelected);
  const target = uniqueIds(targetIds);
  const currentSet = new Set(current);
  const targetSet = new Set(target);
  const toAdd = target.filter((id) => !currentSet.has(id));
  const toRemove = current.filter((id) => !targetSet.has(id));
  return [...toAdd, ...toRemove];
}

/** Computes bulk selection targets and chip availability for the currently shown packs. */
export function bulkTargets(shown: readonly BulkPackItem[], selected: readonly string[]): BulkTargets {
  const allShown = uniqueIds(shown.map((p) => p.id));
  const shownSet = new Set(allShown);
  const current = uniqueIds(selected);
  const selectedSet = new Set(current);
  const hiddenSelected = current.filter((id) => !shownSet.has(id));
  const withAllShown = uniqueIds([...current, ...allShown]);
  const shownMine = uniqueIds(shown.filter((p) => p.custom).map((p) => p.id));
  const onlyMine = uniqueIds([...hiddenSelected, ...shownMine]);

  const canSelectAll = allShown.some((id) => !selectedSet.has(id));
  const canOnlyMine = shownMine.length > 0 && idsToToggle(current, onlyMine).length > 0;
  const canClear = current.length > 1;

  return { allShown, withAllShown, onlyMine, canSelectAll, canOnlyMine, canClear };
}

/** Whether PackList should show the compact bulk-action chip strip. */
export function showBulkStrip(totalCount: number, shownCount: number, selectedCount: number, single: boolean): boolean {
  if (single || shownCount === 0) return false;
  return totalCount >= 6 || (selectedCount >= 2 && shownCount >= 2);
}
