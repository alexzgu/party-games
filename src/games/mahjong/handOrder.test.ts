import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createHandOrder,
  insertDrawnIntoOrder,
  loadHandPrefs,
  moveTileInOrder,
  reconcileHandOrder,
  saveHandPrefs,
} from './handOrder.svelte';
import { kindOf, sortTiles, type TileId } from './tiles';

// Helper to build a distinct physical TileId for a given TileKind (0..33) and copy (0..3).
const tid = (kind: number, copy = 0): TileId => (kind << 2) + copy;

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => {
      map.clear();
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

describe('handOrder prefs persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults autoSort to true when nothing is persisted', () => {
    expect(loadHandPrefs()).toEqual({ autoSort: true });
    const ctrl = createHandOrder();
    expect(ctrl.autoSort).toBe(true);
  });

  it('persists autoSort=false across controller instances', () => {
    const saved = saveHandPrefs({ autoSort: false });
    expect(saved).toEqual({ autoSort: false });
    expect(loadHandPrefs()).toEqual({ autoSort: false });
    expect(localStorage.getItem('hr:mahjong:hand-prefs')).toBe(JSON.stringify({ autoSort: false }));

    const ctrl = createHandOrder();
    expect(ctrl.autoSort).toBe(false);
  });

  it('sanitizes corrupt stored values back to default autoSort=true', () => {
    localStorage.setItem('hr:mahjong:hand-prefs', JSON.stringify({ autoSort: 'yes' }));
    expect(loadHandPrefs()).toEqual({ autoSort: true });
  });
});

describe('pure helpers', () => {
  it('reconcileHandOrder sorts initial hand when prevCustom is empty and keeps drawnId separate', () => {
    const wan1 = tid(0);
    const dot2 = tid(10);
    const bamboo3 = tid(20);
    const east = tid(27);
    const red = tid(31);
    const res = reconcileHandOrder([], [red, bamboo3, east, wan1, dot2], dot2, false);
    expect(res.mainIds).toEqual([wan1, bamboo3, east, red]);
    expect(res.drawnId).toBe(dot2);
    expect(res.nextCustom).toEqual([wan1, bamboo3, east, red]);
  });

  it('reconcileHandOrder preserves manual order when tiles are discarded or melded', () => {
    const a = tid(31);
    const b = tid(0);
    const c = tid(20);
    const d = tid(10);
    const e = tid(27);
    const res = reconcileHandOrder([a, b, c, d, e], [a, c, e], null, false);
    expect(res.mainIds).toEqual([a, c, e]);
    expect(res.drawnId).toBeNull();
    expect(res.nextCustom).toEqual([a, c, e]);
  });

  it('reconcileHandOrder keeps drawnPlaced tile in mainIds when already placed', () => {
    const a = tid(0);
    const b = tid(10);
    const c = tid(20);
    const drawn = tid(31);
    const res = reconcileHandOrder([a, drawn, b, c], [a, b, c, drawn], drawn, true);
    expect(res.mainIds).toEqual([a, drawn, b, c]);
    expect(res.drawnId).toBeNull();
    expect(res.nextCustom).toEqual([a, drawn, b, c]);
  });

  it('reconcileHandOrder appends kept previously drawn tile to the right on next turn', () => {
    const a = tid(31);
    const b = tid(20);
    const c = tid(0);
    const prevDrawn = tid(10);
    const nextDrawn = tid(27);
    const res = reconcileHandOrder([a, b, c], [a, b, c, prevDrawn, nextDrawn], nextDrawn, false);
    expect(res.mainIds).toEqual([a, b, c, prevDrawn]);
    expect(res.drawnId).toBe(nextDrawn);
    expect(res.nextCustom).toEqual([a, b, c, prevDrawn]);
  });

  it('moveTileInOrder moves cleanly within bounds and ignores out-of-range indices', () => {
    const order = [1, 2, 3, 4];
    expect(moveTileInOrder(order, 0, 2)).toEqual([2, 3, 1, 4]);
    expect(moveTileInOrder(order, 3, 1)).toEqual([1, 4, 2, 3]);
    expect(moveTileInOrder(order, 2, 99)).toEqual([1, 2, 4, 3]);
    expect(moveTileInOrder(order, -1, 2)).toEqual([1, 2, 3, 4]);
    expect(order).toEqual([1, 2, 3, 4]);
  });

  it('insertDrawnIntoOrder inserts drawn tile cleanly and clamps targetIndex', () => {
    const main = [10, 20, 30];
    expect(insertDrawnIntoOrder(main, 99, 0)).toEqual([99, 10, 20, 30]);
    expect(insertDrawnIntoOrder(main, 99, 1)).toEqual([10, 99, 20, 30]);
    expect(insertDrawnIntoOrder(main, 99, 10)).toEqual([10, 20, 30, 99]);
    expect(insertDrawnIntoOrder([10, 99, 20, 30], 99, 3)).toEqual([10, 20, 30, 99]);
  });
});

describe('createHandOrder controller', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('auto-sorts strictly Wan -> Dot -> Bamboo -> Wind -> Dragon with drawnId separate', () => {
    const wan1 = tid(0);
    const wan9 = tid(8);
    const dot1 = tid(9);
    const dot9 = tid(17);
    const bamboo1 = tid(18);
    const bamboo9 = tid(26);
    const east = tid(27);
    const north = tid(30);
    const red = tid(31);
    const white = tid(33);
    const drawn = tid(12); // 4 Dot

    const ctrl = createHandOrder();
    ctrl.sync(
      'game-1',
      0,
      [white, bamboo9, north, wan9, red, dot9, east, drawn, bamboo1, dot1, wan1],
      drawn,
    );

    expect(ctrl.autoSort).toBe(true);
    expect(ctrl.drawnId).toBe(drawn);
    expect(ctrl.mainIds.map(kindOf)).toEqual([0, 8, 9, 17, 18, 26, 27, 30, 31, 33]);
    expect(ctrl.mainIds).toEqual(sortTiles(ctrl.mainIds));
  });

  it('auto-sort OFF preserves manual order across discards, keeps new drawn separate, and resets on new hand', () => {
    const a = tid(0); // 1m
    const b = tid(9); // 1p
    const c = tid(18); // 1s
    const d = tid(27); // East
    const e = tid(31); // Red
    const drawn1 = tid(13); // 5p
    const drawn2 = tid(22); // 5s

    const ctrl = createHandOrder();
    ctrl.sync('game-1', 0, [a, b, c, d, e, drawn1], drawn1);
    ctrl.toggleAutoSort();
    expect(ctrl.autoSort).toBe(false);
    expect(loadHandPrefs().autoSort).toBe(false);
    // Turning auto-sort OFF seeds customOrder from current mainIds without jumping.
    expect(ctrl.mainIds).toEqual([a, b, c, d, e]);
    expect(ctrl.drawnId).toBe(drawn1);

    // Manually reorder: move Red to front.
    ctrl.reorder(e, 0);
    expect(ctrl.mainIds).toEqual([e, a, b, c, d]);

    // Discard `b` and keep `drawn1` as a normal tile while drawing `drawn2`.
    ctrl.sync('game-1', 0, [a, c, d, e, drawn1, drawn2], drawn2);
    expect(ctrl.mainIds).toEqual([e, a, c, d, drawn1]);
    expect(ctrl.drawnId).toBe(drawn2);

    // New hand index resets manual order back to sorted initial hand.
    ctrl.sync('game-1', 1, [e, d, c, b, a], null);
    expect(ctrl.mainIds).toEqual([a, b, c, d, e]);
    expect(ctrl.drawnId).toBeNull();

    // New game id also resets manual order.
    ctrl.reorder(d, 0);
    expect(ctrl.mainIds[0]).toBe(d);
    ctrl.sync('game-2', 1, [e, d, c, b, a], null);
    expect(ctrl.mainIds).toEqual([a, b, c, d, e]);
  });

  it('ignores reorder() and nudge() completely while autoSort is ON', () => {
    const a = tid(0);
    const b = tid(9);
    const c = tid(18);
    const d = tid(27);
    const drawn = tid(31);

    const ctrl = createHandOrder();
    expect(ctrl.autoSort).toBe(true);
    ctrl.sync('game-1', 0, [d, c, b, a, drawn], drawn);
    expect(ctrl.mainIds).toEqual([a, b, c, d]);
    expect(ctrl.drawnId).toBe(drawn);

    // Reordering a main tile is a strict no-op and never flips autoSort.
    ctrl.reorder(d, 0);
    expect(ctrl.autoSort).toBe(true);
    expect(loadHandPrefs().autoSort).toBe(true);
    expect(ctrl.mainIds).toEqual([a, b, c, d]);
    expect(ctrl.drawnId).toBe(drawn);

    // Reordering the drawn tile into the hand is also a strict no-op.
    ctrl.reorder(drawn, 1);
    expect(ctrl.autoSort).toBe(true);
    expect(loadHandPrefs().autoSort).toBe(true);
    expect(ctrl.mainIds).toEqual([a, b, c, d]);
    expect(ctrl.drawnId).toBe(drawn);

    // Nudging main or drawn tiles is a strict no-op.
    ctrl.nudge(d, -1);
    ctrl.nudge(a, 1);
    ctrl.nudge(drawn, -1);
    expect(ctrl.autoSort).toBe(true);
    expect(loadHandPrefs().autoSort).toBe(true);
    expect(ctrl.mainIds).toEqual([a, b, c, d]);
    expect(ctrl.drawnId).toBe(drawn);
  });

  it('allows dragging drawnId into mainIds when autoSort is OFF and keeps it there across syncs', () => {
    const a = tid(0);
    const b = tid(9);
    const c = tid(18);
    const drawn = tid(31);

    const ctrl = createHandOrder();
    ctrl.sync('game-1', 0, [a, b, c, drawn], drawn);
    ctrl.setAutoSort(false);
    expect(ctrl.autoSort).toBe(false);
    expect(ctrl.mainIds).toEqual([a, b, c]);
    expect(ctrl.drawnId).toBe(drawn);

    // Drag drawn tile into slot 1 while in manual mode.
    ctrl.reorder(drawn, 1);
    expect(ctrl.autoSort).toBe(false);
    expect(loadHandPrefs().autoSort).toBe(false);
    expect(ctrl.mainIds).toEqual([a, drawn, b, c]);
    expect(ctrl.drawnId).toBeNull();

    // Subsequent syncs for the same hand keep drawn right where the user placed it.
    ctrl.sync('game-1', 0, [a, b, c, drawn], drawn);
    expect(ctrl.mainIds).toEqual([a, drawn, b, c]);
    expect(ctrl.drawnId).toBeNull();

    // Once that drawn tile is replaced by a new draw, the new draw appears on the right again.
    const nextDrawn = tid(27);
    ctrl.sync('game-1', 0, [a, b, drawn, nextDrawn], nextDrawn);
    expect(ctrl.mainIds).toEqual([a, drawn, b]);
    expect(ctrl.drawnId).toBe(nextDrawn);
  });

  it('nudge moves tiles left/right, respects bounds, and nudges drawnId left when autoSort is OFF', () => {
    const a = tid(0);
    const b = tid(9);
    const c = tid(18);
    const drawn = tid(31);

    const ctrl = createHandOrder();
    ctrl.sync('game-1', 0, [a, b, c, drawn], drawn);
    ctrl.setAutoSort(false);

    // Nudging left-most tile left is a no-op.
    ctrl.nudge(a, -1);
    expect(ctrl.mainIds).toEqual([a, b, c]);

    // Nudging drawnId right is a no-op.
    ctrl.nudge(drawn, 1);
    expect(ctrl.drawnId).toBe(drawn);

    // Nudging drawnId left moves it into the last main slot.
    ctrl.nudge(drawn, -1);
    expect(ctrl.autoSort).toBe(false);
    expect(ctrl.mainIds).toEqual([a, b, drawn, c]);
    expect(ctrl.drawnId).toBeNull();

    // Now nudging rightmost tile right is a no-op.
    ctrl.nudge(c, 1);
    expect(ctrl.mainIds).toEqual([a, b, drawn, c]);

    // Nudging drawn left again shifts it one slot further left.
    ctrl.nudge(drawn, -1);
    expect(ctrl.mainIds).toEqual([a, drawn, b, c]);

    // Nudging b right swaps it with c.
    ctrl.nudge(b, 1);
    expect(ctrl.mainIds).toEqual([a, drawn, c, b]);
  });

  it('switching autoSort OFF -> ON clears placedDrawnId, immediately sorts, and stays sorted after discards/draws/melds', () => {
    const a = tid(0); // 1m
    const b = tid(9); // 1p
    const c = tid(18); // 1s
    const d = tid(27); // East
    const drawn = tid(31); // Red
    const nextDrawn = tid(1); // 2m

    const ctrl = createHandOrder();
    ctrl.sync('game-1', 0, [a, b, c, drawn], drawn);
    ctrl.setAutoSort(false);
    ctrl.reorder(drawn, 0);
    expect(ctrl.autoSort).toBe(false);
    expect(ctrl.mainIds).toEqual([drawn, a, b, c]);
    expect(ctrl.drawnId).toBeNull();

    // Toggle back to auto-sort ON: immediately sorts and restores drawnId on the right.
    ctrl.setAutoSort(true);
    expect(ctrl.autoSort).toBe(true);
    expect(loadHandPrefs().autoSort).toBe(true);
    expect(ctrl.mainIds).toEqual([a, b, c]);
    expect(ctrl.drawnId).toBe(drawn);

    // Subsequent discard + keep + new draw stays strictly sorted.
    ctrl.sync('game-1', 0, [c, drawn, a, d, nextDrawn], nextDrawn);
    expect(ctrl.mainIds).toEqual([a, c, d, drawn]);
    expect(ctrl.drawnId).toBe(nextDrawn);

    // Subsequent meld removing tiles stays strictly sorted.
    ctrl.sync('game-1', 0, [drawn, a, nextDrawn], null);
    expect(ctrl.mainIds).toEqual([a, nextDrawn, drawn]);
    expect(ctrl.drawnId).toBeNull();

    // Reorder remains blocked after toggling back to auto-sort.
    ctrl.reorder(drawn, 0);
    expect(ctrl.autoSort).toBe(true);
    expect(ctrl.mainIds).toEqual([a, nextDrawn, drawn]);
  });
});
