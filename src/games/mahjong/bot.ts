// Easy and Hard Hong Kong Mahjong AI bots implementing RoomSession's `Brain<View>`.
import type { Brain, Look, Plan } from '../../lib/room/bots';
import type { BotLevel } from '../../lib/room/botLevel.svelte';
import { MAX_FAN, type ClaimChoice, type ClaimOptions } from './logic';
import { tenpaiDiscards, waitingTiles, type Meld } from './scoring';
import {
  TILE_KINDS,
  isDragon,
  isHonor,
  isTerminal,
  kindOf,
  suitOf,
  type Suit,
  type TileId,
  type TileKind,
  type Wind,
} from './tiles';
import type { View } from './view';

export interface BotContext {
  hand: readonly TileId[];
  melds: readonly Meld[];
  seatWind: Wind;
  roundWind: Wind;
  minFan: number;
  visibleCounts?: readonly number[];
}

function isValuableHonor(kind: TileKind, seatWind: Wind, roundWind: Wind): boolean {
  return isDragon(kind) || kind === 27 + seatWind || kind === 27 + roundWind;
}

/** Counts every publicly visible tile kind (discards + exposed melds + own hand). */
export function visibleTileCounts(v: View): number[] {
  const counts = new Array<number>(TILE_KINDS).fill(0);
  for (const t of v.myHand) counts[kindOf(t)]++;
  for (const s of v.seats) {
    for (const d of s.discards) counts[kindOf(d)]++;
    for (const m of s.melds) {
      for (const t of m.tiles) {
        if (t >= 0) counts[kindOf(t)]++;
      }
    }
  }
  if (v.pending) counts[kindOf(v.pending.tile)]++;
  return counts;
}

function dominantSuit(hand: readonly TileId[], melds: readonly Meld[]): { suit: Suit; ratio: number } {
  const suitCounts: Record<'m' | 'p' | 's', number> = { m: 0, p: 0, s: 0 };
  let honors = 0;
  let total = 0;

  const addKind = (k: TileKind) => {
    const s = suitOf(k);
    total++;
    if (s === 'm' || s === 'p' || s === 's') suitCounts[s]++;
    else honors++;
  };

  for (const t of hand) addKind(kindOf(t));
  for (const m of melds) {
    for (const t of m.tiles) if (t >= 0) addKind(kindOf(t));
  }

  let bestSuit: 'm' | 'p' | 's' = 'm';
  let bestCount = suitCounts.m;
  if (suitCounts.p > bestCount) {
    bestSuit = 'p';
    bestCount = suitCounts.p;
  }
  if (suitCounts.s > bestCount) {
    bestSuit = 's';
    bestCount = suitCounts.s;
  }
  return { suit: bestSuit, ratio: total > 0 ? (bestCount + honors) / total : 0 };
}

/** Shanten-lite hand evaluator for Hard bot: scores melds, pairs, proto-sequences, and Fan steering. */
export function evaluateHand(
  hand: readonly TileId[],
  melds: readonly Meld[],
  seatWind: Wind,
  roundWind: Wind,
  minFan: number,
): number {
  const counts = new Array<number>(TILE_KINDS).fill(0);
  for (const t of hand) counts[kindOf(t)]++;

  let score = 0;
  const work = [...counts];

  // Extract complete triplets first
  let triplets = 0;
  for (let k = 0; k < TILE_KINDS; k++) {
    if (work[k] >= 3) {
      work[k] -= 3;
      triplets++;
      score += isValuableHonor(k, seatWind, roundWind) ? 13 : 9.5;
    }
  }

  // Extract complete sequences
  let sequences = 0;
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r <= 6; r++) {
      const k = suitBase + r;
      while (work[k] > 0 && work[k + 1] > 0 && work[k + 2] > 0) {
        work[k]--;
        work[k + 1]--;
        work[k + 2]--;
        sequences++;
        score += 8.5;
      }
    }
  }

  // Count pairs
  let pairs = 0;
  for (let k = 0; k < TILE_KINDS; k++) {
    if (work[k] >= 2) {
      work[k] -= 2;
      pairs++;
      score += isValuableHonor(k, seatWind, roundWind) ? 6.5 : 4.2;
    }
  }

  // Count proto-sequences (ryanmen / kanchan / penchan)
  for (let suitBase = 0; suitBase < 27; suitBase += 9) {
    for (let r = 0; r < 9; r++) {
      const k = suitBase + r;
      if (work[k] <= 0) continue;
      if (r <= 7 && work[k + 1] > 0) {
        work[k]--;
        work[k + 1]--;
        // Open-ended (2-3 .. 7-8) beats edge (1-2 / 8-9)
        score += r === 0 || r === 7 ? 2.2 : 4.0;
      } else if (r <= 6 && work[k + 2] > 0) {
        work[k]--;
        work[k + 2]--;
        score += 2.0;
      }
    }
  }

  // Penalize isolated tiles (honors & terminals worst)
  for (let k = 0; k < TILE_KINDS; k++) {
    if (work[k] <= 0) continue;
    if (isHonor(k)) {
      score -= isValuableHonor(k, seatWind, roundWind) ? 0.5 * work[k] : 3.2 * work[k];
    } else if (isTerminal(k)) {
      score -= 1.4 * work[k];
    } else {
      score -= 0.4 * work[k];
    }
  }

  // Fan steering: Half Flush / Pure Suit and All Pongs (especially when minFan >= 3)
  const fanWeight = minFan >= 3 ? 1.8 : minFan >= 1 ? 0.9 : 0.45;
  const dom = dominantSuit(hand, melds);
  const hasChows = melds.some((m) => m.kind === 'chow');
  const exposedPongs = melds.filter((m) => m.kind !== 'chow').length;

  if (dom.ratio >= 0.62) {
    let flushTiles = 0;
    for (const t of hand) {
      const k = kindOf(t);
      const s = suitOf(k);
      if (s === dom.suit || isHonor(k)) flushTiles++;
    }
    score += flushTiles * 1.4 * fanWeight;
  }

  if (!hasChows && triplets + exposedPongs + pairs >= 3) {
    score += (triplets + exposedPongs) * 2.2 * fanWeight + pairs * 1.3 * fanWeight;
  }

  // Slight penalty for too many sequences when already deep in All Pongs with high minFan
  if (minFan >= 3 && exposedPongs >= 2 && sequences > 0 && dom.ratio < 0.75) {
    score -= sequences * 2.0;
  }

  return score;
}

/** Simple per-tile keep-value for Easy bot. */
function easyTileKeepValue(hand: readonly TileId[], idx: number, seatWind: Wind, roundWind: Wind): number {
  const k = kindOf(hand[idx]);
  let same = 0;
  let adj1 = 0;
  let adj2 = 0;
  for (let i = 0; i < hand.length; i++) {
    if (i === idx) continue;
    const o = kindOf(hand[i]);
    if (o === k) same++;
    else if (k < 27 && o < 27 && Math.floor(k / 9) === Math.floor(o / 9)) {
      const diff = Math.abs(k - o);
      if (diff === 1) adj1++;
      else if (diff === 2) adj2++;
    }
  }
  let val = same * 3.5 + adj1 * 2.0 + adj2 * 0.9;
  if (isValuableHonor(k, seatWind, roundWind)) val += same > 0 ? 3.0 : 0.4;
  else if (isHonor(k)) val -= same > 0 ? 0.2 : 2.5;
  else if (isTerminal(k)) val -= 0.8;
  return val;
}

/** Picks a legal tile ID from `ctx.hand` to discard. */
export function chooseDiscard(ctx: BotContext, level: BotLevel, rand: () => number): TileId {
  const { hand, melds, seatWind, roundWind, minFan, visibleCounts } = ctx;
  if (hand.length <= 1) return hand[0];

  // Check if any discard leaves us Tenpai (including Tsumo-only Tenpai)!
  const tenpai = tenpaiDiscards(hand, melds, { seatWind, roundWind, selfDraw: false }, minFan, MAX_FAN, true);
  const tenpaiKinds = Object.keys(tenpai).map(Number);

  if (tenpaiKinds.length > 0) {
    let bestKind = tenpaiKinds[0];
    let bestWeight = -1;
    for (const dk of tenpaiKinds) {
      const waits = tenpai[dk];
      let weight = 0;
      for (const wk of waits) {
        const seen = visibleCounts ? visibleCounts[wk] : 0;
        const left = Math.max(0.25, 4 - seen);
        weight += level === 'hard' ? left : 1;
      }
      if (weight > bestWeight) {
        bestWeight = weight;
        bestKind = dk;
      }
    }
    const found = hand.find((t) => kindOf(t) === bestKind);
    if (found !== undefined) return found;
  }

  if (level === 'easy') {
    let worstIdx = 0;
    let worstVal = Infinity;
    for (let i = 0; i < hand.length; i++) {
      const v = easyTileKeepValue(hand, i, seatWind, roundWind) + rand() * 0.8;
      if (v < worstVal) {
        worstVal = v;
        worstIdx = i;
      }
    }
    return hand[worstIdx];
  }

  // Hard bot: try discarding each unique tile kind and pick the one leaving highest hand evaluation
  const tried = new Set<TileKind>();
  let bestTile = hand[hand.length - 1];
  let bestScore = -Infinity;

  for (let i = 0; i < hand.length; i++) {
    const k = kindOf(hand[i]);
    if (tried.has(k)) continue;
    tried.add(k);

    const rest = [...hand.slice(0, i), ...hand.slice(i + 1)];
    const s = evaluateHand(rest, melds, seatWind, roundWind, minFan) + rand() * 0.15;
    if (s > bestScore) {
      bestScore = s;
      bestTile = hand[i];
    }
  }
  return bestTile;
}

/** Highest `evaluateHand` score achievable after discarding one tile from a post-claim hand. */
function bestPostClaimEval(
  nextHand: readonly TileId[],
  nextMelds: readonly Meld[],
  seatWind: Wind,
  roundWind: Wind,
  minFan: number,
): number {
  if (nextHand.length === 0) return evaluateHand(nextHand, nextMelds, seatWind, roundWind, minFan);
  const tried = new Set<TileKind>();
  let best = -Infinity;
  for (let i = 0; i < nextHand.length; i++) {
    const k = kindOf(nextHand[i]);
    if (tried.has(k)) continue;
    tried.add(k);
    const rest = [...nextHand.slice(0, i), ...nextHand.slice(i + 1)];
    const val = evaluateHand(rest, nextMelds, seatWind, roundWind, minFan);
    if (val > best) best = val;
  }
  return best;
}

/** Picks a legal claim choice (`'win' | 'kong' | 'pong' | chow | 'pass'`). */
export function chooseClaim(
  ctx: BotContext,
  discardTile: TileId,
  options: ClaimOptions,
  level: BotLevel,
  rand: () => number,
): ClaimChoice {
  // Always take a winning claim!
  if (options.win) return 'win';

  const { hand, melds, seatWind, roundWind, minFan } = ctx;
  const dk = kindOf(discardTile);

  if (level === 'easy') {
    if (options.kong && rand() < 0.5) return 'kong';
    if (options.pong) {
      if (isValuableHonor(dk, seatWind, roundWind) || rand() < 0.6) return 'pong';
    }
    if (options.chows.length > 0 && minFan === 0 && rand() < 0.35) {
      return { t: 'chow', pair: options.chows[0] };
    }
    return 'pass';
  }

  // Hard bot: don't break existing Tenpai (including Tsumo-only Tenpai) unless claiming wins
  const currentWaits = waitingTiles(hand, melds, { seatWind, roundWind, selfDraw: false }, minFan, MAX_FAN, true);
  if (currentWaits.length > 0) return 'pass';

  const baseEval = evaluateHand(hand, melds, seatWind, roundWind, minFan);
  const dom = dominantSuit(hand, melds);
  const discardSuit = suitOf(dk);
  const matchesFlush = discardSuit === dom.suit || isHonor(dk);

  if (options.kong) {
    if (isValuableHonor(dk, seatWind, roundWind) || minFan < 3 || matchesFlush) {
      return 'kong';
    }
  }

  if (options.pong) {
    if (isValuableHonor(dk, seatWind, roundWind)) return 'pong';
    if (minFan >= 3 && dom.ratio >= 0.7 && !matchesFlush) {
      // Don't break a strong Half/Pure Flush for an off-suit pong
    } else {
      const matching = hand.filter((t) => kindOf(t) === dk).slice(0, 2);
      const used = new Set(matching);
      const nextHand = hand.filter((t) => !used.has(t));
      const nextMelds: Meld[] = [...melds, { kind: 'pong', tiles: [...matching, discardTile] }];
      const afterDiscard = bestPostClaimEval(nextHand, nextMelds, seatWind, roundWind, minFan) + 7.5;
      if (afterDiscard >= baseEval + 1.0) return 'pong';
    }
  }

  if (options.chows.length > 0) {
    const hasOnlyPongs = melds.length > 0 && melds.every((m) => m.kind !== 'chow');
    if (minFan >= 3 && hasOnlyPongs && !matchesFlush) return 'pass';
    if (minFan >= 3 && !matchesFlush) return 'pass';

    let bestPair: [TileId, TileId] | null = null;
    let bestGain = 1.8; // require meaningful improvement before exposing a chow
    for (const pair of options.chows) {
      const used = new Set(pair);
      const nextHand = hand.filter((t) => !used.has(t));
      const nextMelds: Meld[] = [...melds, { kind: 'chow', tiles: [pair[0], pair[1], discardTile] }];
      const nextVal = bestPostClaimEval(nextHand, nextMelds, seatWind, roundWind, minFan) + 6.5;
      const gain = nextVal - baseEval;
      if (gain > bestGain) {
        bestGain = gain;
        bestPair = pair;
      }
    }
    if (bestPair) return { t: 'chow', pair: bestPair };
  }

  return 'pass';
}

/** Decides whether to declare a self-kong (`ckong` or added `kong`), returning the kind or `null`. */
export function chooseSelfKong(
  ctx: BotContext,
  kongKinds: readonly TileKind[],
  level: BotLevel,
  rand: () => number,
): TileKind | null {
  if (kongKinds.length === 0) return null;
  if (level === 'easy') return rand() < 0.5 ? kongKinds[0] : null;

  // Hard bot: declare if it doesn't destroy a Tenpai wait (or always on valuable honors)
  const { hand, melds, seatWind, roundWind, minFan } = ctx;
  const tenpaiBefore = Object.keys(
    tenpaiDiscards(hand, melds, { seatWind, roundWind, selfDraw: false }, minFan, MAX_FAN, true),
  ).length;

  for (const k of kongKinds) {
    if (isValuableHonor(k, seatWind, roundWind)) return k;
    if (tenpaiBefore === 0) return k;
  }
  return null;
}

/** Creates a Hong Kong Mahjong `Brain<View>` for `RoomSession` / `Bots`. */
export function mahjongBrain(): Brain<View> {
  return {
    decide(look: Look<View>): Plan | null {
      const { view: v, rand, left } = look;
      const level: BotLevel = look.level ?? 'hard';
      if (v.paused || !v.me || v.mySeat === null) return null;

      const mySeatView = v.seats[v.mySeat];
      if (!mySeatView) return null;

      const pace = v.settings.pace ?? 'normal';
      const clampWait = (ms: number) =>
        left === null ? ms : Math.max(200, Math.min(ms, left - 400));
      const isPostMeld =
        v.lastAction?.seat === v.mySeat &&
        (v.lastAction.kind === 'chow' ||
          v.lastAction.kind === 'pong' ||
          v.lastAction.kind === 'kong' ||
          v.lastAction.kind === 'ckong' ||
          v.lastAction.kind === 'akong');
      const meldBeat = isPostMeld ? (pace === 'fast' ? 350 : 900) : 0;

      const thinkWait = () =>
        pace === 'fast'
          ? level === 'easy'
            ? 450 + Math.round(rand() * 350)
            : 400 + Math.round(rand() * 300)
          : level === 'easy'
            ? 1250 + Math.round(rand() * 500)
            : 1100 + Math.round(rand() * 450);

      const claimWait = () =>
        pace === 'fast'
          ? 350 + Math.round(rand() * 300)
          : 850 + Math.round(rand() * 400);

      const winWait = () =>
        pace === 'fast'
          ? 250 + Math.round(rand() * 200)
          : 700 + Math.round(rand() * 300);

      const ctx: BotContext = {
        hand: v.myHand,
        melds: mySeatView.melds,
        seatWind: mySeatView.seatWind,
        roundWind: v.roundWind,
        minFan: v.settings.minFan,
        visibleCounts: visibleTileCounts(v),
      };

      // Claim phase
      if (v.phase === 'claim' && v.pending && v.claimOptions && v.myClaim === null) {
        const choice = chooseClaim(ctx, v.pending.tile, v.claimOptions, level, rand);
        const wait = clampWait(choice === 'win' ? winWait() : claimWait());
        return {
          key: `claim:${v.at}:${v.me}`,
          wait,
          act: () => [{ t: 'claim', at: v.at, choice }],
        };
      }

      // Discard phase (bot's turn)
      if (v.phase === 'discard' && v.myTurn) {
        const key = `turn:${v.at}:${v.me}`;
        if (v.canSelfWin) {
          return {
            key,
            wait: clampWait(winWait()),
            act: () => [{ t: 'selfWin', at: v.at }],
          };
        }

        const kongKind = chooseSelfKong(ctx, v.selfKongKinds, level, rand);
        if (kongKind !== null) {
          return {
            key,
            wait: clampWait(thinkWait() + meldBeat),
            act: () => [{ t: 'selfKong', at: v.at, kind: kongKind }],
          };
        }

        if (v.myHand.length > 0) {
          const tile = chooseDiscard(ctx, level, rand);
          return {
            key,
            wait: clampWait(thinkWait() + meldBeat),
            act: () => [{ t: 'discard', at: v.at, tile }],
          };
        }
      }

      return null;
    },
  };
}
