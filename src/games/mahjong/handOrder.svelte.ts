// Persistent hand-order controller & pure reconciliation helpers for Hong Kong Mahjong.
// Supports strict auto-sorting (Wan -> Dot -> Bamboo -> Winds -> Dragons) with a separated
// drawn tile slot, or manual drag/keyboard reordering that stays stable across discards/melds.
import { load, save } from '../../lib/storage';
import { sortTiles, type TileId } from './tiles';

const HAND_PREFS_KEY = 'mahjong:hand-prefs';

export interface HandPrefs {
  autoSort: boolean;
}

export const DEFAULT_HAND_PREFS: HandPrefs = {
  autoSort: true,
};

function sanitizePrefs(raw: Partial<HandPrefs> | null | undefined): HandPrefs {
  return {
    autoSort: typeof raw?.autoSort === 'boolean' ? raw.autoSort : DEFAULT_HAND_PREFS.autoSort,
  };
}

/** Loads persisted hand sorting preferences (`autoSort` defaults to `true`). */
export function loadHandPrefs(): HandPrefs {
  return sanitizePrefs(load<Partial<HandPrefs>>(HAND_PREFS_KEY, DEFAULT_HAND_PREFS));
}

/** Persists a partial update to hand sorting preferences and returns the merged result. */
export function saveHandPrefs(patch: Partial<HandPrefs>): HandPrefs {
  const merged = sanitizePrefs({ ...loadHandPrefs(), ...patch });
  save(HAND_PREFS_KEY, merged);
  return merged;
}

export interface ReconciledHand {
  mainIds: TileId[];
  drawnId: TileId | null;
  nextCustom: TileId[];
}

/**
 * Reconciles a previous manual tile ordering with the current hand and active drawn tile.
 * - Filters `prevCustom` to tiles still present in `currentHand` so discards/melds never scramble order.
 * - Keeps `drawnId` separated on the right unless `drawnPlaced` is true and it is already in `prevCustom`.
 * - Appends any newly appearing non-drawn tiles to the right end of `mainIds` (sorted deterministically).
 */
export function reconcileHandOrder(
  prevCustom: readonly TileId[],
  currentHand: readonly TileId[],
  drawnId: TileId | null,
  drawnPlaced = false,
): ReconciledHand {
  const handSet = new Set(currentHand);

  const kept: TileId[] = [];
  const keptSet = new Set<TileId>();
  for (const id of prevCustom) {
    if (handSet.has(id) && !keptSet.has(id)) {
      kept.push(id);
      keptSet.add(id);
    }
  }

  const hasDrawn = drawnId !== null && handSet.has(drawnId);

  if (hasDrawn && drawnPlaced && keptSet.has(drawnId)) {
    const extras = currentHand.filter((id) => !keptSet.has(id));
    const mainIds = extras.length > 0 ? [...kept, ...sortTiles(extras)] : kept;
    return { mainIds, drawnId: null, nextCustom: [...mainIds] };
  }

  if (hasDrawn) {
    const mainKept = kept.filter((id) => id !== drawnId);
    const mainKeptSet = new Set(mainKept);
    const extras = currentHand.filter((id) => id !== drawnId && !mainKeptSet.has(id));
    const mainIds = extras.length > 0 ? [...mainKept, ...sortTiles(extras)] : mainKept;
    return { mainIds, drawnId, nextCustom: [...mainIds] };
  }

  if (kept.length === 0) {
    const sorted = sortTiles(currentHand);
    return { mainIds: sorted, drawnId: null, nextCustom: [...sorted] };
  }

  const extras = currentHand.filter((id) => !keptSet.has(id));
  const mainIds = extras.length > 0 ? [...kept, ...sortTiles(extras)] : kept;
  return { mainIds, drawnId: null, nextCustom: [...mainIds] };
}

/** Moves the tile at `fromIndex` to `toIndex`, returning a new array. */
export function moveTileInOrder(
  order: readonly TileId[],
  fromIndex: number,
  toIndex: number,
): TileId[] {
  const next = [...order];
  if (fromIndex < 0 || fromIndex >= next.length) return next;
  const clampedTo = Math.max(0, Math.min(next.length - 1, Math.trunc(toIndex)));
  if (fromIndex === clampedTo) return next;
  const [item] = next.splice(fromIndex, 1);
  next.splice(clampedTo, 0, item);
  return next;
}

/** Inserts a separated drawn tile into `mainOrder` at `targetIndex` (clamped to `0..mainOrder.length`). */
export function insertDrawnIntoOrder(
  mainOrder: readonly TileId[],
  drawnId: TileId,
  targetIndex: number,
): TileId[] {
  const next = mainOrder.filter((id) => id !== drawnId);
  const clampedTo = Math.max(0, Math.min(next.length, Math.trunc(targetIndex)));
  next.splice(clampedTo, 0, drawnId);
  return next;
}

function sameIds(a: readonly TileId[], b: readonly TileId[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** Creates a reactive hand-ordering controller backed by Svelte 5 `$state`. */
export function createHandOrder() {
  let autoSort = $state<boolean>(loadHandPrefs().autoSort);
  let customOrder = $state<TileId[]>([]);
  let placedDrawnId = $state<TileId | null>(null);
  let mainIds = $state<TileId[]>([]);
  let drawnId = $state<TileId | null>(null);

  let lastGameId = '';
  let lastHandIndex = -1;
  let lastHand: TileId[] = [];
  let lastRawDrawn: TileId | null = null;

  function apply() {
    const validDrawn = lastRawDrawn !== null && lastHand.includes(lastRawDrawn) ? lastRawDrawn : null;
    if (autoSort) {
      const base = validDrawn !== null ? lastHand.filter((id) => id !== validDrawn) : lastHand;
      const nextMain = sortTiles(base);
      if (!sameIds(mainIds, nextMain)) mainIds = nextMain;
      if (drawnId !== validDrawn) drawnId = validDrawn;
      return;
    }

    const res = reconcileHandOrder(
      customOrder,
      lastHand,
      validDrawn,
      placedDrawnId !== null && placedDrawnId === validDrawn,
    );
    if (!sameIds(customOrder, res.nextCustom)) customOrder = res.nextCustom;
    if (!sameIds(mainIds, res.mainIds)) mainIds = res.mainIds;
    if (drawnId !== res.drawnId) drawnId = res.drawnId;
  }

  function sync(gameId: string, handIndex: number, hand: readonly TileId[], drawn: TileId | null): void {
    if (gameId !== lastGameId || handIndex !== lastHandIndex) {
      lastGameId = gameId;
      lastHandIndex = handIndex;
      customOrder = [];
      placedDrawnId = null;
    }

    lastHand = [...hand];
    lastRawDrawn = drawn;

    if (placedDrawnId !== null && (placedDrawnId !== drawn || !hand.includes(placedDrawnId))) {
      placedDrawnId = null;
    }

    apply();
  }

  function setAutoSort(on: boolean): void {
    const next = Boolean(on);
    if (autoSort === next) return;
    if (!next) {
      // Seed manual order from current visual main order so tiles never jump when turning auto-sort off.
      customOrder = [...mainIds];
      placedDrawnId = null;
    } else {
      placedDrawnId = null;
    }
    autoSort = saveHandPrefs({ autoSort: next }).autoSort;
    apply();
  }

  function toggleAutoSort(): void {
    setAutoSort(!autoSort);
  }

  function sortNow(): void {
    placedDrawnId = null;
    const validDrawn = lastRawDrawn !== null && lastHand.includes(lastRawDrawn) ? lastRawDrawn : null;
    const base = validDrawn !== null ? lastHand.filter((id) => id !== validDrawn) : lastHand;
    customOrder = sortTiles(base);
    apply();
  }

  function reorder(tile: TileId, targetIndex: number): void {
    const isDrawnSlot = drawnId !== null && tile === drawnId;
    const fromMainIdx = mainIds.indexOf(tile);
    if (!isDrawnSlot && fromMainIdx < 0) return;

    if (!isDrawnSlot) {
      const clampedTarget = Math.max(0, Math.min(mainIds.length - 1, Math.trunc(targetIndex)));
      if (clampedTarget === fromMainIdx) return;
      if (autoSort) {
        customOrder = [...mainIds];
        autoSort = saveHandPrefs({ autoSort: false }).autoSort;
      }
      customOrder = moveTileInOrder(mainIds, fromMainIdx, clampedTarget);
      apply();
      return;
    }

    if (autoSort) {
      customOrder = [...mainIds];
      autoSort = saveHandPrefs({ autoSort: false }).autoSort;
    }
    customOrder = insertDrawnIntoOrder(mainIds, tile, targetIndex);
    placedDrawnId = tile;
    apply();
  }

  function nudge(tile: TileId, delta: -1 | 1): void {
    if (drawnId !== null && tile === drawnId) {
      if (delta === -1) {
        reorder(tile, Math.max(0, mainIds.length - 1));
      }
      return;
    }
    const idx = mainIds.indexOf(tile);
    if (idx < 0) return;
    const target = Math.max(0, Math.min(mainIds.length - 1, idx + delta));
    if (target === idx) return;
    reorder(tile, target);
  }

  return {
    get autoSort() {
      return autoSort;
    },
    get mainIds() {
      return mainIds;
    },
    get drawnId() {
      return drawnId;
    },
    sync,
    setAutoSort,
    toggleAutoSort,
    sortNow,
    reorder,
    nudge,
  };
}
