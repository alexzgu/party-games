// Pure Hong Kong Old Style Mahjong Fan solver, payout curve, and Tenpai / waiting-tile analyzer.
import {
  ORPHAN_KINDS,
  TILE_KINDS,
  isDragon,
  isHonor,
  isSimple,
  isTerminal,
  isTerminalOrHonor,
  isWind,
  kindOf,
  suitOf,
  type Suit,
  type TileId,
  type TileKind,
  type Wind,
} from './tiles';

export type MeldKind = 'chow' | 'pong' | 'kong' | 'ckong';

export interface Meld {
  kind: MeldKind;
  tiles: TileId[];
  /** Seat index (`0..3`) the claimed tile came from; omitted for concealed kongs. */
  from?: number;
}

export interface WinContext {
  seatWind: Wind;
  roundWind: Wind;
  selfDraw: boolean;
  lastTile?: boolean;
  kongDraw?: boolean;
  robKong?: boolean;
  heavenly?: boolean;
  earthly?: boolean;
  winTileKind: TileKind;
}

export interface FanItem {
  name: string;
  hanzi: string;
  fan: number;
}

export type HandScore =
  | {
      valid: true;
      fan: number;
      limit: boolean;
      points: number;
      items: FanItem[];
      groups: number[][];
    }
  | { valid: false };

const LIMIT_FAN = 13;

/** HK Old Style payout curve indexed by Fan (`0..10+`), capped at `maxFan` (default 10). */
const PAYOUT = [8, 16, 32, 64, 128, 192, 192, 256, 256, 256, 384] as const;

/** Base points paid on a win of `fan` Fan, capped at `maxFan` (default 10). */
export function basePoints(fan: number, maxFan = 10): number {
  const cap = Math.max(0, Math.min(maxFan, PAYOUT.length - 1));
  const clamped = Math.max(0, Math.min(fan, cap));
  return PAYOUT[clamped];
}

/** Point delta each loser pays on self-draw (exact half of base points). */
export const selfDrawShare = (fan: number, maxFan = 10): number => Math.round(basePoints(fan, maxFan) / 2);

interface GroupSet {
  type: 'chow' | 'pong' | 'kong';
  kinds: TileKind[];
  concealed: boolean;
}

function meldToGroup(m: Meld): GroupSet {
  const kinds = m.tiles.map(kindOf).sort((a, b) => a - b);
  if (m.kind === 'chow') return { type: 'chow', kinds, concealed: false };
  if (m.kind === 'pong') return { type: 'pong', kinds, concealed: false };
  return { type: 'kong', kinds, concealed: m.kind === 'ckong' };
}

function isThirteenOrphans(counts: readonly number[]): { pair: TileKind } | null {
  let pair: TileKind = -1;
  for (let k = 0; k < TILE_KINDS; k++) {
    const c = counts[k];
    if (isTerminalOrHonor(k)) {
      if (c === 0) return null;
      if (c === 2) {
        if (pair !== -1) return null;
        pair = k;
      } else if (c !== 1) {
        return null;
      }
    } else if (c !== 0) {
      return null;
    }
  }
  return pair === -1 ? null : { pair };
}

function isNineGates(counts: readonly number[]): boolean {
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    let totalInSuit = 0;
    let ok = true;
    for (let offset = 0; offset < 9; offset++) {
      const c = counts[suitBase + offset];
      const need = offset === 0 || offset === 8 ? 3 : 1;
      if (c < need) {
        ok = false;
        break;
      }
      totalInSuit += c;
    }
    if (ok && totalInSuit === 14) return true;
  }
  return false;
}

function sevenPairsGroups(counts: readonly number[]): number[][] | null {
  const pairs: number[][] = [];
  for (let k = 0; k < TILE_KINDS; k++) {
    const c = counts[k];
    if (c === 0) continue;
    if (c === 2) {
      pairs.push([k, k]);
    } else if (c === 4) {
      pairs.push([k, k], [k, k]);
    } else {
      return null;
    }
  }
  return pairs.length === 7 ? pairs : null;
}

function collectSets(counts: number[], start: number, needed: number, acc: GroupSet[], out: GroupSet[][]): void {
  if (needed === 0) {
    out.push([...acc]);
    return;
  }
  let k = start;
  while (k < TILE_KINDS && counts[k] === 0) k++;
  if (k >= TILE_KINDS) return;

  // Option 1: Triplet
  if (counts[k] >= 3) {
    counts[k] -= 3;
    acc.push({ type: 'pong', kinds: [k, k, k], concealed: true });
    collectSets(counts, k, needed - 1, acc, out);
    acc.pop();
    counts[k] += 3;
  }

  // Option 2: Sequence (only numbered suits, ranks 1..7)
  if (k < 27 && k % 9 <= 6 && counts[k + 1] > 0 && counts[k + 2] > 0) {
    counts[k]--;
    counts[k + 1]--;
    counts[k + 2]--;
    acc.push({ type: 'chow', kinds: [k, k + 1, k + 2], concealed: true });
    collectSets(counts, k, needed - 1, acc, out);
    acc.pop();
    counts[k]++;
    counts[k + 1]++;
    counts[k + 2]++;
  }
}

function canFormStandard(counts: readonly number[]): boolean {
  let pairGroups = 0;
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += counts[suitBase + i];
    const rem = sum % 3;
    if (rem === 1) return false;
    if (rem === 2) {
      pairGroups++;
      if (pairGroups > 1) return false;
    }
  }
  for (let k = 27; k < TILE_KINDS; k++) {
    const rem = counts[k] % 3;
    if (rem === 1) return false;
    if (rem === 2) {
      pairGroups++;
      if (pairGroups > 1) return false;
    }
  }
  return pairGroups === 1;
}

function allStandardDecompositions(counts: readonly number[], neededSets: number): { pair: TileKind; sets: GroupSet[] }[] {
  if (!canFormStandard(counts)) return [];
  const results: { pair: TileKind; sets: GroupSet[] }[] = [];
  const work = [...counts];
  for (let pair = 0; pair < TILE_KINDS; pair++) {
    if (work[pair] < 2) continue;
    work[pair] -= 2;
    const found: GroupSet[][] = [];
    collectSets(work, 0, neededSets, [], found);
    for (const sets of found) results.push({ pair, sets });
    work[pair] += 2;
  }
  return results;
}

/** Total winner payout: 3 × `selfDrawShare` on self-draw, or `basePoints` on discard win. */
const winPoints = (fan: number, selfDraw: boolean, maxFan: number): number =>
  selfDraw ? selfDrawShare(fan, maxFan) * 3 : basePoints(fan, maxFan);

function makeLimit(
  items: FanItem[],
  groups: number[][],
  maxFan: number,
  selfDraw: boolean,
): Extract<HandScore, { valid: true }> {
  return {
    valid: true,
    fan: LIMIT_FAN,
    limit: true,
    points: winPoints(LIMIT_FAN, selfDraw, maxFan),
    items,
    groups,
  };
}

function scoreSituational(ctx: WinContext, concealedHand: boolean, includeConcealed: boolean): FanItem[] {
  const items: FanItem[] = [];
  if (includeConcealed && concealedHand) items.push({ name: 'Concealed Hand', hanzi: '門前清', fan: 1 });
  if (ctx.selfDraw) items.push({ name: 'Self-Draw', hanzi: '自摸', fan: 1 });
  if (ctx.lastTile) items.push({ name: 'Last Tile Win', hanzi: '海底撈月', fan: 1 });
  if (ctx.kongDraw) items.push({ name: 'Kong Replacement', hanzi: '槓上開花', fan: 1 });
  if (ctx.robKong) items.push({ name: 'Robbing the Kong', hanzi: '搶槓', fan: 1 });
  return items;
}

function suitStats(allKinds: readonly TileKind[]): {
  numberedSuits: Set<Suit>;
  hasHonors: boolean;
  allHonors: boolean;
  allTerminals: boolean;
  allTermOrHonor: boolean;
  allSimples: boolean;
} {
  const numberedSuits = new Set<Suit>();
  let hasHonors = false;
  let allHonors = true;
  let allTerminals = true;
  let allTermOrHonor = true;
  let allSimples = true;

  for (const k of allKinds) {
    const s = suitOf(k);
    if (s === 'm' || s === 'p' || s === 's') {
      numberedSuits.add(s);
      allHonors = false;
      if (!isTerminal(k)) allTerminals = false;
      if (!isSimple(k)) allSimples = false;
      if (!isTerminalOrHonor(k)) allTermOrHonor = false;
    } else {
      hasHonors = true;
      allTerminals = false;
      allSimples = false;
    }
  }
  return { numberedSuits, hasHonors, allHonors, allTerminals, allTermOrHonor, allSimples };
}

function scoreSevenPairs(
  pairs: number[][],
  allKinds: readonly TileKind[],
  ctx: WinContext,
  maxFan: number,
): Extract<HandScore, { valid: true }> {
  const stats = suitStats(allKinds);
  const limits: FanItem[] = [];
  if (ctx.heavenly) limits.push({ name: 'Heavenly Hand', hanzi: '天糊', fan: LIMIT_FAN });
  if (ctx.earthly) limits.push({ name: 'Earthly Hand', hanzi: '地糊', fan: LIMIT_FAN });
  if (stats.allHonors) limits.push({ name: 'All Honors', hanzi: '字一色', fan: LIMIT_FAN });
  if (stats.allTerminals) limits.push({ name: 'All Terminals', hanzi: '清么九', fan: LIMIT_FAN });
  if (limits.length > 0) return makeLimit(limits, pairs, maxFan, ctx.selfDraw);

  const items: FanItem[] = [{ name: 'Seven Pairs', hanzi: '七對子', fan: 4 }];
  if (!stats.hasHonors && stats.numberedSuits.size === 1) {
    items.push({ name: 'Pure Suit', hanzi: '清一色', fan: 7 });
  } else if (stats.hasHonors && stats.numberedSuits.size === 1) {
    items.push({ name: 'Half Flush', hanzi: '混一色', fan: 3 });
  }
  if (stats.allTermOrHonor) {
    items.push({ name: 'Mixed Terminals & Honors', hanzi: '混么九', fan: 4 });
  }
  if (stats.allSimples) {
    items.push({ name: 'All Simples', hanzi: '斷么九', fan: 1 });
  }
  // Seven Pairs is inherently concealed, so do not stack Concealed Hand on top of its 4 Fan.
  items.push(...scoreSituational(ctx, true, false));

  const fan = items.reduce((sum, it) => sum + it.fan, 0);
  return {
    valid: true,
    fan,
    limit: fan >= maxFan,
    points: winPoints(fan, ctx.selfDraw, maxFan),
    items,
    groups: pairs,
  };
}

function scoreStandard(
  pair: TileKind,
  concealedSets: readonly GroupSet[],
  meldGroups: readonly GroupSet[],
  concealedCounts: readonly number[],
  allKinds: readonly TileKind[],
  ctx: WinContext,
  maxFan: number,
): Extract<HandScore, { valid: true }> {
  const allSets = [...concealedSets, ...meldGroups];
  const groups = [...allSets.map((s) => s.kinds), [pair, pair]];
  const stats = suitStats(allKinds);

  const isAllExposedConcealed = meldGroups.every((m) => m.concealed);
  const allKongs = allSets.length === 4 && allSets.every((s) => s.type === 'kong');
  const allPongsOrKongs = allSets.length === 4 && allSets.every((s) => s.type === 'pong' || s.type === 'kong');

  // Four Concealed Pongs (坎坎糊): all 4 sets are concealed pongs/kongs.
  // On a discard win, only valid if the discard completed the pair (not one of the concealed triplets).
  const fourConcealedPongs =
    allPongsOrKongs &&
    isAllExposedConcealed &&
    (ctx.selfDraw || pair === ctx.winTileKind);

  const pongKinds = allSets.filter((s) => s.type === 'pong' || s.type === 'kong').map((s) => s.kinds[0]);
  const dragonPongs = pongKinds.filter(isDragon);
  const windPongs = pongKinds.filter(isWind);

  const limits: FanItem[] = [];
  if (ctx.heavenly) limits.push({ name: 'Heavenly Hand', hanzi: '天糊', fan: LIMIT_FAN });
  if (ctx.earthly) limits.push({ name: 'Earthly Hand', hanzi: '地糊', fan: LIMIT_FAN });
  if (meldGroups.length === 0 && isNineGates(concealedCounts)) {
    limits.push({ name: 'Nine Gates', hanzi: '九蓮寶燈', fan: LIMIT_FAN });
  }
  if (stats.allHonors) limits.push({ name: 'All Honors', hanzi: '字一色', fan: LIMIT_FAN });
  if (stats.allTerminals) limits.push({ name: 'All Terminals', hanzi: '清么九', fan: LIMIT_FAN });
  if (dragonPongs.length === 3) limits.push({ name: 'Big Three Dragons', hanzi: '大三元', fan: LIMIT_FAN });
  if (windPongs.length === 4) limits.push({ name: 'Big Four Winds', hanzi: '大四喜', fan: LIMIT_FAN });
  if (fourConcealedPongs) limits.push({ name: 'Four Concealed Pongs', hanzi: '坎坎糊', fan: LIMIT_FAN });
  if (allKongs) limits.push({ name: 'Four Kongs', hanzi: '十八羅漢', fan: LIMIT_FAN });
  if (limits.length > 0) return makeLimit(limits, groups, maxFan, ctx.selfDraw);

  const items: FanItem[] = [];

  // Suit / flush patterns
  if (!stats.hasHonors && stats.numberedSuits.size === 1) {
    items.push({ name: 'Pure Suit', hanzi: '清一色', fan: 7 });
  } else if (stats.hasHonors && stats.numberedSuits.size === 1) {
    items.push({ name: 'Half Flush', hanzi: '混一色', fan: 3 });
  }

  // Terminals & Simples
  if (stats.allTermOrHonor) {
    items.push({ name: 'Mixed Terminals & Honors', hanzi: '混么九', fan: 4 });
  }
  if (stats.allSimples) {
    items.push({ name: 'All Simples', hanzi: '斷么九', fan: 1 });
  }

  // Structure patterns (Mixed Terminals & Honors is 4 Fan inclusive of All Pongs: 花么不計對對糊)
  if (allPongsOrKongs && !stats.allTermOrHonor) {
    items.push({ name: 'All Pongs', hanzi: '對對糊', fan: 3 });
  } else if (allSets.length === 4 && allSets.every((s) => s.type === 'chow')) {
    const valPair = isDragon(pair) || pair === 27 + ctx.seatWind || pair === 27 + ctx.roundWind;
    if (!valPair) items.push({ name: 'All Chows', hanzi: '平糊', fan: 1 });
  }

  // Dragons (Small Three Dragons subsumes individual dragon pongs)
  if (dragonPongs.length === 2 && isDragon(pair)) {
    items.push({ name: 'Small Three Dragons', hanzi: '小三元', fan: 5 });
  } else {
    if (dragonPongs.includes(31)) items.push({ name: 'Red Dragon', hanzi: '紅中', fan: 1 });
    if (dragonPongs.includes(32)) items.push({ name: 'Green Dragon', hanzi: '發財', fan: 1 });
    if (dragonPongs.includes(33)) items.push({ name: 'White Dragon', hanzi: '白板', fan: 1 });
  }

  // Winds (Small Four Winds subsumes individual seat/round wind pongs)
  if (windPongs.length === 3 && isWind(pair)) {
    items.push({ name: 'Small Four Winds', hanzi: '小四喜', fan: 6 });
  } else {
    const seatWindKind = 27 + ctx.seatWind;
    const roundWindKind = 27 + ctx.roundWind;
    if (windPongs.includes(seatWindKind)) items.push({ name: 'Seat Wind', hanzi: '門風', fan: 1 });
    if (windPongs.includes(roundWindKind)) items.push({ name: 'Round Wind', hanzi: '圈風', fan: 1 });
  }

  // Situational 1-Fan bonuses
  items.push(...scoreSituational(ctx, isAllExposedConcealed, true));

  if (items.length === 0) {
    items.push({ name: 'Chicken Hand', hanzi: '雞糊', fan: 0 });
  }

  const fan = items.reduce((sum, it) => sum + it.fan, 0);
  return {
    valid: true,
    fan,
    limit: fan >= maxFan,
    points: winPoints(fan, ctx.selfDraw, maxFan),
    items,
    groups,
  };
}

/**
 * Evaluates a complete Mahjong hand (`concealedKinds` + `melds`) under Hong Kong Old Style rules.
 * Checks standard decompositions, Seven Pairs, and Thirteen Orphans, returning the highest-Fan valid score.
 */
export function scoreHand(
  concealedKinds: readonly number[],
  melds: readonly Meld[],
  ctx: WinContext,
  maxFan = 10,
): HandScore {
  const expectedConcealed = 14 - melds.length * 3;
  if (melds.length > 4 || concealedKinds.length !== expectedConcealed) return { valid: false };

  const concealedCounts = new Array<number>(TILE_KINDS).fill(0);
  const totalCounts = new Array<number>(TILE_KINDS).fill(0);
  const allKinds: TileKind[] = [];

  for (const k of concealedKinds) {
    if (!Number.isInteger(k) || k < 0 || k >= TILE_KINDS) return { valid: false };
    concealedCounts[k]++;
    totalCounts[k]++;
    if (totalCounts[k] > 4) return { valid: false };
    allKinds.push(k);
  }

  const meldGroups: GroupSet[] = [];
  for (const m of melds) {
    const g = meldToGroup(m);
    for (const k of g.kinds) {
      if (!Number.isInteger(k) || k < 0 || k >= TILE_KINDS) return { valid: false };
      totalCounts[k]++;
      if (totalCounts[k] > 4) return { valid: false };
      allKinds.push(k);
    }
    meldGroups.push(g);
  }

  let best: Extract<HandScore, { valid: true }> | null = null;
  const consider = (cand: Extract<HandScore, { valid: true }>) => {
    if (!best || cand.fan > best.fan || (cand.fan === best.fan && cand.points > best.points)) {
      best = cand;
    }
  };

  // Special hands (concealed only, 0 melds)
  if (melds.length === 0) {
    const orphans = isThirteenOrphans(concealedCounts);
    if (orphans) {
      const limitItems: FanItem[] = [];
      if (ctx.heavenly) limitItems.push({ name: 'Heavenly Hand', hanzi: '天糊', fan: LIMIT_FAN });
      if (ctx.earthly) limitItems.push({ name: 'Earthly Hand', hanzi: '地糊', fan: LIMIT_FAN });
      limitItems.push({ name: 'Thirteen Orphans', hanzi: '十三么', fan: LIMIT_FAN });
      const groups = [ORPHAN_KINDS.filter((k) => k !== orphans.pair), [orphans.pair, orphans.pair]];
      consider(makeLimit(limitItems, groups, maxFan, ctx.selfDraw));
    }

    const pairs = sevenPairsGroups(concealedCounts);
    if (pairs) {
      consider(scoreSevenPairs(pairs, allKinds, ctx, maxFan));
    }
  }

  // Standard 4-set + 1-pair decompositions
  const decomps = allStandardDecompositions(concealedCounts, 4 - melds.length);
  for (const { pair, sets } of decomps) {
    consider(scoreStandard(pair, sets, meldGroups, concealedCounts, allKinds, ctx, maxFan));
  }

  return best ?? { valid: false };
}

/**
 * Finds all tile kinds (`0..33`) that complete a 13-tile (adjusted for melds) hand into a valid
 * winning hand meeting `minFan`. When `includeSelfDraw` is true (default) and `ctx.selfDraw` is
 * false, tiles that only reach `minFan` via self-draw (Tsumo) are also included.
 */
export function waitingTiles(
  concealedTiles: readonly TileId[],
  melds: readonly Meld[],
  ctx: Omit<WinContext, 'winTileKind'>,
  minFan: number,
  maxFan = 10,
  includeSelfDraw = true,
): { kind: number; fan: number }[] {
  const expected = 13 - melds.length * 3;
  if (melds.length > 4 || concealedTiles.length !== expected) return [];

  const concealedKinds = concealedTiles.map(kindOf);
  const owned = new Array<number>(TILE_KINDS).fill(0);
  const concealedCount = new Array<number>(TILE_KINDS).fill(0);
  for (const k of concealedKinds) {
    owned[k]++;
    concealedCount[k]++;
  }
  for (const m of melds) {
    for (const t of m.tiles) owned[kindOf(t)]++;
  }

  // Check if hand might be waiting on Thirteen Orphans (at least 12 distinct orphans in hand)
  let orphanKindsHeld = 0;
  if (melds.length === 0) {
    for (const ok of ORPHAN_KINDS) {
      if (concealedCount[ok] > 0) orphanKindsHeld++;
    }
  }
  const maybeOrphans = melds.length === 0 && orphanKindsHeld >= 12;

  const waits: { kind: number; fan: number }[] = [];
  for (let k = 0; k < TILE_KINDS; k++) {
    if (owned[k] >= 4) continue;

    // Fast relevance prune: candidate must either connect to a concealed tile or complete 13 Orphans
    if (!maybeOrphans) {
      let relevant = concealedCount[k] > 0;
      if (!relevant && k < 27) {
        const r = k % 9;
        if (r >= 1 && concealedCount[k - 1] > 0) relevant = true;
        else if (r <= 7 && concealedCount[k + 1] > 0) relevant = true;
        else if (r >= 2 && concealedCount[k - 2] > 0) relevant = true;
        else if (r <= 6 && concealedCount[k + 2] > 0) relevant = true;
      }
      if (!relevant) continue;
    }

    const res = scoreHand([...concealedKinds, k], melds, { ...ctx, winTileKind: k }, maxFan);
    if (res.valid && res.fan >= minFan) {
      waits.push({ kind: k, fan: res.fan });
    } else if (includeSelfDraw && !ctx.selfDraw) {
      const tsumo = scoreHand([...concealedKinds, k], melds, { ...ctx, selfDraw: true, winTileKind: k }, maxFan);
      if (tsumo.valid && tsumo.fan >= minFan) {
        waits.push({ kind: k, fan: tsumo.fan });
      }
    }
  }
  return waits;
}

/**
 * Given a 14-tile (adjusted for melds) hand, maps each tile kind whose discard leaves the player
 * Tenpai to its sorted list of waiting tile kinds.
 */
export function tenpaiDiscards(
  hand14: readonly TileId[],
  melds: readonly Meld[],
  ctx: Omit<WinContext, 'winTileKind'>,
  minFan: number,
  maxFan = 10,
  includeSelfDraw = true,
): Record<number, number[]> {
  const expected = 14 - melds.length * 3;
  if (melds.length > 4 || hand14.length !== expected) return {};

  const out: Record<number, number[]> = {};
  const seen = new Set<TileKind>();

  for (let i = 0; i < hand14.length; i++) {
    const dk = kindOf(hand14[i]);
    if (seen.has(dk)) continue;
    seen.add(dk);

    const rest = [...hand14.slice(0, i), ...hand14.slice(i + 1)];
    const waits = waitingTiles(rest, melds, ctx, minFan, maxFan, includeSelfDraw);
    if (waits.length > 0) {
      out[dk] = waits.map((w) => w.kind);
    }
  }
  return out;
}
