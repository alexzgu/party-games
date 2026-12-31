// Hong Kong Old Style Mahjong tile representation (136 tiles: 34 kinds × 4 copies).
// Shared TileKind / TileId contract with Tile.svelte:
//   0..8   Characters (1–9 Wan / 萬)
//   9..17  Dots / Circles (1–9 Tong / 筒)
//   18..26 Bamboo (1–9 Suo / 索)
//   27..30 Winds (East 東, South 南, West 西, North 北)
//   31..33 Dragons (Red 中, Green 發, White 白)

/** One of 34 distinct tile kinds (`0..33`). */
export type TileKind = number;

/** Unique physical tile instance (`0..135`); `kindOf(id) = id >> 2`, copy `id & 3`. */
export type TileId = number;

/** Tile suit: Characters (`m`), Dots (`p`), Bamboo (`s`), Winds (`w`), Dragons (`d`). */
export type Suit = 'm' | 'p' | 's' | 'w' | 'd';

/** Wind index: `0 = East`, `1 = South`, `2 = West`, `3 = North`. */
export type Wind = 0 | 1 | 2 | 3;

export const TILE_KINDS = 34;
export const TOTAL_TILES = 136;

export const WIND_NAMES = ['East', 'South', 'West', 'North'] as const;
export const WIND_HANZI = ['東', '南', '西', '北'] as const;

export const DRAGON_NAMES = ['Red Dragon', 'Green Dragon', 'White Dragon'] as const;
export const DRAGON_HANZI = ['中', '發', '白'] as const;

/** All 13 terminal and honor tile kinds (used for Thirteen Orphans & terminals checks). */
export const ORPHAN_KINDS: readonly TileKind[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

const NUMBER_HANZI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

/** Tile kind (`0..33`) of a physical tile ID (`0..135`). */
export const kindOf = (t: TileId): TileKind => t >> 2;

/** Copy index (`0..3`) of a physical tile ID (`0..135`). */
export const copyOf = (t: TileId): number => t & 3;

/** Suit of a tile kind (`0..33`). */
export function suitOf(kind: TileKind): Suit {
  if (kind < 9) return 'm';
  if (kind < 18) return 'p';
  if (kind < 27) return 's';
  if (kind < 31) return 'w';
  return 'd';
}

/** Rank (`1..9`) for numbered suits (`m`/`p`/`s`), or `0` for honor tiles (winds/dragons). */
export const rankOf = (kind: TileKind): number => (kind < 27 ? (kind % 9) + 1 : 0);

/** True for winds (`27..30`) and dragons (`31..33`). */
export const isHonor = (kind: TileKind): boolean => kind >= 27 && kind <= 33;

/** True for wind tiles (`27..30`). */
export const isWind = (kind: TileKind): boolean => kind >= 27 && kind <= 30;

/** True for dragon tiles (`31..33`). */
export const isDragon = (kind: TileKind): boolean => kind >= 31 && kind <= 33;

/** True for 1s and 9s of numbered suits. */
export const isTerminal = (kind: TileKind): boolean => kind >= 0 && kind < 27 && (kind % 9 === 0 || kind % 9 === 8);

/** True for 2–8 of numbered suits (no terminals or honors). */
export const isSimple = (kind: TileKind): boolean => kind >= 0 && kind < 27 && kind % 9 > 0 && kind % 9 < 8;

/** True for terminals (1s/9s) and honors (winds/dragons). */
export const isTerminalOrHonor = (kind: TileKind): boolean => isTerminal(kind) || isHonor(kind);

/** Human-readable English tile name, e.g. `"5 Bamboo"`, `"East Wind"`, `"Red Dragon"`. */
export function tileName(kind: TileKind): string {
  const s = suitOf(kind);
  if (s === 'm') return `${rankOf(kind)} Wan`;
  if (s === 'p') return `${rankOf(kind)} Dot`;
  if (s === 's') return `${rankOf(kind)} Bamboo`;
  if (s === 'w') return `${WIND_NAMES[kind - 27]} Wind`;
  return DRAGON_NAMES[kind - 31] ?? 'Unknown';
}

/** Compact badge code for a tile kind, e.g. `"1m"`, `"9p"`, `"5s"`, `"E"`, `"R"`, `"G"`, `"Wh"`. */
export function tileShort(kind: TileKind): string {
  const s = suitOf(kind);
  if (s === 'm' || s === 'p' || s === 's') return `${rankOf(kind)}${s}`;
  if (s === 'w') return WIND_NAMES[kind - 27]?.[0] ?? '?';
  return kind === 31 ? 'R' : kind === 32 ? 'G' : 'Wh';
}

/** Traditional Chinese label for a tile kind. */
export function tileHanzi(kind: TileKind): string {
  const s = suitOf(kind);
  const r = rankOf(kind);
  if (s === 'm') return `${NUMBER_HANZI[r - 1]}萬`;
  if (s === 'p') return `${NUMBER_HANZI[r - 1]}筒`;
  if (s === 's') return `${NUMBER_HANZI[r - 1]}索`;
  if (s === 'w') return WIND_HANZI[kind - 27] ?? '?';
  return DRAGON_HANZI[kind - 31] ?? '?';
}

/** Returns a new array of tile IDs sorted by kind (`0..33`), then instance ID. */
export function sortTiles(ids: readonly TileId[]): TileId[] {
  return [...ids].sort((a, b) => kindOf(a) - kindOf(b) || a - b);
}

/** Fresh ordered 136-tile deck (`0..135`). */
export function fullDeck(): TileId[] {
  return Array.from({ length: TOTAL_TILES }, (_, i) => i);
}

/** Runtime guard for a valid tile ID (`0..135`). */
export const validTileId = (x: unknown): x is TileId =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < TOTAL_TILES;

/** Runtime guard for a valid tile kind (`0..33`). */
export const validTileKind = (x: unknown): x is TileKind =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x < TILE_KINDS;
