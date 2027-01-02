// Beginner Best-Tile Advisor for Hong Kong Mahjong.
// STRICTLY View-only: never imports Game or reads hidden hands/wall.
import { chooseClaim, chooseSelfKong, evaluateHand, visibleTileCounts, type BotContext } from './bot';
import { MAX_FAN } from './logic';
import { tenpaiDiscards, type Meld } from './scoring';
import {
  TILE_KINDS,
  isDragon,
  isHonor,
  isTerminal,
  isWind,
  kindOf,
  suitOf,
  tileName,
  type Suit,
  type TileId,
  type TileKind,
  type Wind,
} from './tiles';
import type { View } from './view';

export interface DiscardAdvice {
  tile: TileId;
  kind: TileKind;
  reason: string;
  waits?: number;
  waitKinds?: TileKind[];
  tenpaiAfter?: boolean;
}

export interface ClaimAdvice {
  kind: 'hu' | 'kong' | 'pong' | 'chow' | 'pass';
  chowTiles?: [TileId, TileId];
  reason: string;
}

export interface SelfActionAdvice {
  kind: 'zimo' | 'ankong' | 'addkong';
  tileKind?: TileKind;
  reason: string;
}

export interface MahjongAdvice {
  phase: 'discard' | 'claim';
  selfAction?: SelfActionAdvice;
  recommendedDiscard?: DiscardAdvice;
  recommendedClaim?: ClaimAdvice;
  headline: string;
}

const DET = () => 0;

function isValuableHonor(kind: TileKind, seatWind: Wind, roundWind: Wind): boolean {
  return isDragon(kind) || kind === 27 + seatWind || kind === 27 + roundWind;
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
    for (const t of m.tiles) {
      if (t >= 0) addKind(kindOf(t));
    }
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

function isIsolatedKind(kind: TileKind, handCounts: readonly number[]): boolean {
  if (handCounts[kind] > 1) return false;
  if (kind >= 27) return true;
  const s = suitOf(kind);
  for (let delta = -2; delta <= 2; delta++) {
    if (delta === 0) continue;
    const neighbor = kind + delta;
    if (neighbor >= 0 && neighbor < 27 && suitOf(neighbor) === s && handCounts[neighbor] > 0) {
      return false;
    }
  }
  return true;
}

function describeDiscard(
  kind: TileKind,
  hand: readonly TileId[],
  melds: readonly Meld[],
  handCounts: readonly number[],
  tableSeen: number,
  seatWind: Wind,
  roundWind: Wind,
): string {
  const isolated = isIsolatedKind(kind, handCounts);
  const valuable = isValuableHonor(kind, seatWind, roundWind);
  const dom = dominantSuit(hand, melds);

  if (isWind(kind) && !valuable && isolated) {
    return 'Isolated wind — least useful to your hand';
  }
  if (isHonor(kind) && isolated) {
    return 'Isolated honor — least useful to your hand';
  }
  if (tableSeen >= 3) {
    return 'Safe discard — 3 copies already seen on the table';
  }
  if (isTerminal(kind) && isolated) {
    return 'Isolated terminal — hardest to turn into a run';
  }
  if (!isHonor(kind) && dom.ratio >= 0.65 && suitOf(kind) !== dom.suit) {
    return 'Off-suit tile — keeps your single-suit hand intact';
  }
  if (tableSeen >= 2) {
    return 'Relatively safe — 2 copies already seen on the table';
  }
  return 'Breaks the fewest pairs and runs';
}

/**
 * Pure, deterministic View-only advisor recommending the best move for the current player.
 * Returns `null` for spectators, non-active phases, opponent turns, or already-submitted claims.
 */
export function advise(v: View): MahjongAdvice | null {
  if (v.spectator || v.mySeat === null || (v.phase !== 'discard' && v.phase !== 'claim')) {
    return null;
  }

  const mySeat = v.seats[v.mySeat];
  if (!mySeat) return null;

  const seen = visibleTileCounts(v);
  const ctx: BotContext = {
    hand: v.myHand,
    melds: mySeat.melds,
    seatWind: mySeat.seatWind,
    roundWind: v.roundWind,
    minFan: v.settings.minFan,
    visibleCounts: seen,
  };

  if (v.phase === 'discard') {
    if (!v.myTurn || v.myHand.length === 0) return null;

    if (v.canSelfWin) {
      const fan = v.selfWinFan ?? 0;
      const selfAction: SelfActionAdvice = {
        kind: 'zimo',
        reason: `${fan} Fan — Self-draw! All 3 opponents pay.`,
      };
      return {
        phase: 'discard',
        selfAction,
        headline: `Win now (${fan} Fan self-draw)`,
      };
    }

    let selfAction: SelfActionAdvice | undefined;
    if (v.selfKongKinds.length > 0) {
      const kongKind = chooseSelfKong(ctx, v.selfKongKinds, 'hard', DET);
      if (kongKind !== null) {
        let copies = 0;
        for (const t of v.myHand) {
          if (kindOf(t) === kongKind) copies++;
        }
        const kind: 'ankong' | 'addkong' = copies === 4 ? 'ankong' : 'addkong';
        const reason =
          kind === 'ankong'
            ? `Concealed Kong of ${tileName(kongKind)} — locks 4-of-a-kind and draws a bonus tile`
            : `Add 4th ${tileName(kongKind)} to your Pong for a bonus draw`;
        selfAction = { kind, tileKind: kongKind, reason };
      }
    }

    const tenpai = tenpaiDiscards(
      v.myHand,
      mySeat.melds,
      { seatWind: mySeat.seatWind, roundWind: v.roundWind, selfDraw: false },
      v.settings.minFan,
      MAX_FAN,
      true,
    );
    const tenpaiKinds = Object.keys(tenpai)
      .map(Number)
      .sort((a, b) => a - b);

    let recommendedDiscard: DiscardAdvice;

    if (tenpaiKinds.length > 0) {
      let bestDk = tenpaiKinds[0];
      let bestWaitKinds = tenpai[bestDk];
      let bestLiveWaits = -1;

      for (const dk of tenpaiKinds) {
        const waitKinds = tenpai[dk];
        const liveWaits = waitKinds.reduce((sum, wk) => sum + Math.max(0, 4 - seen[wk]), 0);
        if (
          liveWaits > bestLiveWaits ||
          (liveWaits === bestLiveWaits && waitKinds.length > bestWaitKinds.length)
        ) {
          bestDk = dk;
          bestWaitKinds = waitKinds;
          bestLiveWaits = liveWaits;
        }
      }

      const tile = v.myHand.find((t) => kindOf(t) === bestDk) ?? v.myHand[0];
      const reason =
        bestLiveWaits > 0
          ? `Keeps you 1 tile from winning (${bestLiveWaits} live ${bestLiveWaits === 1 ? 'wait' : 'waits'})`
          : 'Keeps you 1 tile from winning (all wait copies already seen)';

      recommendedDiscard = {
        tile,
        kind: bestDk,
        reason,
        waits: bestLiveWaits,
        waitKinds: bestWaitKinds,
        tenpaiAfter: true,
      };
    } else {
      const handCounts = new Array<number>(TILE_KINDS).fill(0);
      for (const t of v.myHand) handCounts[kindOf(t)]++;

      const uniqueKinds = [...new Set(v.myHand.map(kindOf))].sort((a, b) => a - b);
      let bestTile = v.myHand[0];
      let bestKind = kindOf(bestTile);
      let bestScore = -Infinity;
      let bestTableSeen = 0;

      for (const k of uniqueKinds) {
        const idx = v.myHand.findIndex((t) => kindOf(t) === k);
        if (idx < 0) continue;
        const rest = [...v.myHand.slice(0, idx), ...v.myHand.slice(idx + 1)];
        const handScore = evaluateHand(rest, mySeat.melds, mySeat.seatWind, v.roundWind, v.settings.minFan);
        const tableSeen = Math.max(0, seen[k] - handCounts[k]);
        const safetyBonus = tableSeen >= 3 ? 0.9 : tableSeen === 2 ? 0.35 : tableSeen === 1 ? 0.1 : 0;
        const totalScore = handScore + safetyBonus;

        if (totalScore > bestScore) {
          bestScore = totalScore;
          bestTile = v.myHand[idx];
          bestKind = k;
          bestTableSeen = tableSeen;
        }
      }

      const reason = describeDiscard(
        bestKind,
        v.myHand,
        mySeat.melds,
        handCounts,
        bestTableSeen,
        mySeat.seatWind,
        v.roundWind,
      );

      recommendedDiscard = {
        tile: bestTile,
        kind: bestKind,
        reason,
        tenpaiAfter: false,
      };
    }

    const headline = selfAction
      ? `Consider ${selfAction.kind === 'ankong' ? 'Concealed Kong' : 'Added Kong'} (${tileName(selfAction.tileKind!)}) or discard ${tileName(recommendedDiscard.kind)}`
      : `Discard ${tileName(recommendedDiscard.kind)}`;

    return {
      phase: 'discard',
      ...(selfAction ? { selfAction } : {}),
      recommendedDiscard,
      headline,
    };
  }

  // Claim phase
  if (!v.pending || !v.claimOptions || v.myClaim !== null) return null;

  const dk = kindOf(v.pending.tile);
  const choice = chooseClaim(ctx, v.pending.tile, v.claimOptions, 'hard', DET);

  let recommendedClaim: ClaimAdvice;
  let headline: string;

  if (choice === 'win') {
    recommendedClaim = {
      kind: 'hu',
      reason: v.pending.robKong
        ? 'Rob the Kong to win the hand!'
        : `Win now (${v.claimOptions.winFan ?? 0} Fan) — take ${tileName(dk)} for Mahjong!`,
    };
    headline = 'Call Mahjong!';
  } else if (choice === 'kong') {
    recommendedClaim = {
      kind: 'kong',
      reason: `Claim Kong on ${tileName(dk)} for 4-of-a-kind and a bonus draw`,
    };
    headline = 'Claim Kong';
  } else if (choice === 'pong') {
    const valuable = isValuableHonor(dk, mySeat.seatWind, v.roundWind);
    recommendedClaim = {
      kind: 'pong',
      reason: valuable
        ? `Pong ${tileName(dk)} for +1 Fan and a complete triplet`
        : `Pong ${tileName(dk)} to lock in a triplet`,
    };
    headline = 'Claim Pong';
  } else if (choice === 'pass') {
    recommendedClaim = {
      kind: 'pass',
      reason:
        v.waiting.length > 0
          ? "Pass — you're already 1 tile from winning; keep your wait intact"
          : v.settings.minFan >= 3
            ? 'Pass — claiming weakens your path to 3+ Fan'
            : 'Pass — keeping your hand flexible is stronger here',
    };
    headline = 'Pass';
  } else {
    recommendedClaim = {
      kind: 'chow',
      chowTiles: choice.pair,
      reason: `Chow ${tileName(dk)} to complete a run`,
    };
    headline = 'Claim Chow';
  }

  return {
    phase: 'claim',
    recommendedClaim,
    headline,
  };
}
