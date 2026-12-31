import { describe, expect, it } from 'vitest';
import {
  basePoints,
  scoreHand,
  selfDrawShare,
  tenpaiDiscards,
  waitingTiles,
  type Meld,
  type WinContext,
} from './scoring';
import { ORPHAN_KINDS, type TileId, type TileKind } from './tiles';

/** Helper: physical tile ID from kind (`0..33`) and copy (`0..3`). */
const tid = (kind: TileKind, copy = 0): TileId => kind * 4 + copy;

/** Helper: default discard win context (East round, South seat so East isn't seat wind). */
const ctx = (overrides: Partial<WinContext> = {}): WinContext => ({
  seatWind: 1, // South
  roundWind: 0, // East
  selfDraw: false,
  winTileKind: 0,
  ...overrides,
});

const meld = (kind: Meld['kind'], tileKinds: TileKind[], from = 1): Meld => {
  const seen = new Map<TileKind, number>();
  return {
    kind,
    tiles: tileKinds.map((k) => {
      const c = seen.get(k) ?? 0;
      seen.set(k, c + 1);
      return tid(k, c);
    }),
    ...(kind === 'ckong' ? {} : { from }),
  };
};

describe('Hong Kong Mahjong Fan scoring', () => {
  describe('payout curve', () => {
    it('matches HK Old Style basePoints table and zero-sum self-draw shares', () => {
      const expected = [8, 16, 32, 64, 128, 192, 192, 256, 256, 256, 384];
      for (let f = 0; f < expected.length; f++) {
        expect(basePoints(f)).toBe(expected[f]);
        expect(selfDrawShare(f) * 2).toBe(expected[f]);
      }
      expect(basePoints(13)).toBe(384);
      expect(basePoints(13, 8)).toBe(256);
    });
  });

  describe('invalid hands', () => {
    it('rejects wrong tile counts and non-winning hands', () => {
      expect(scoreHand([0, 1, 2], [], ctx()).valid).toBe(false);
      // 14 random disconnected tiles
      expect(scoreHand([0, 2, 4, 6, 8, 9, 11, 13, 15, 17, 18, 20, 27, 31], [], ctx()).valid).toBe(false);
      // 5 copies of 1m (impossible)
      expect(scoreHand([0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8], [], ctx()).valid).toBe(false);
    });
  });

  describe('Chicken Hand & 1-Fan patterns', () => {
    it('scores Chicken Hand (0 Fan) on an exposed mixed discard win with no bonuses', () => {
      // Exposed 1m-2m-3m, concealed 4p-5p-6p, 7s-8s-9s, 2m-2m-2m, pair 31-31 (Red Dragon pair breaks All Chows)
      const melds = [meld('chow', [0, 1, 2])];
      const concealed = [12, 13, 14, 24, 25, 26, 1, 1, 1, 31, 31];
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 31 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(0);
      expect(res.points).toBe(8);
      expect(res.items).toEqual([{ name: 'Chicken Hand', hanzi: '雞糊', fan: 0 }]);
    });

    it('scores All Chows (平糊) only when pair is not Dragon, Seat Wind, or Round Wind', () => {
      const melds = [meld('chow', [0, 1, 2])];
      // Valid pair: 5p (kind 13) -> All Chows (1 Fan)
      const good = scoreHand([12, 13, 14, 24, 25, 26, 3, 4, 5, 13, 13], melds, ctx({ winTileKind: 13 }));
      expect(good.valid && good.items.some((i) => i.hanzi === '平糊')).toBe(true);
      if (good.valid) expect(good.fan).toBe(1);

      // Invalid pair: Red Dragon (31) -> NOT All Chows -> Chicken Hand (0 Fan)
      const dragonPair = scoreHand([12, 13, 14, 24, 25, 26, 3, 4, 5, 31, 31], melds, ctx({ winTileKind: 31 }));
      expect(dragonPair.valid && dragonPair.items.some((i) => i.hanzi === '平糊')).toBe(false);
      if (dragonPair.valid) expect(dragonPair.fan).toBe(0);

      // Invalid pair: Seat Wind (South = 28) -> NOT All Chows
      const seatPair = scoreHand([12, 13, 14, 24, 25, 26, 3, 4, 5, 28, 28], melds, ctx({ seatWind: 1, roundWind: 0 }));
      expect(seatPair.valid && seatPair.items.some((i) => i.hanzi === '平糊')).toBe(false);

      // Valid pair: North Wind (30) when seat=South(1), round=East(0) -> IS All Chows
      const guestWindPair = scoreHand([12, 13, 14, 24, 25, 26, 3, 4, 5, 30, 30], melds, ctx({ seatWind: 1, roundWind: 0 }));
      expect(guestWindPair.valid && guestWindPair.items.some((i) => i.hanzi === '平糊')).toBe(true);
    });

    it('scores All Simples (斷么九) and stacks with All Chows', () => {
      const melds = [meld('chow', [1, 2, 3])]; // 2m 3m 4m
      const concealed = [10, 11, 12, 19, 20, 21, 13, 14, 15, 22, 22]; // all 2..8
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 22 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(expect.arrayContaining(['斷么九', '平糊']));
      expect(res.fan).toBe(2);
    });

    it('scores Dragon pongs, Seat Wind, and Round Wind (double East = 2 Fan)', () => {
      const melds = [meld('pong', [27, 27, 27]), meld('pong', [31, 31, 31])]; // East + Red Dragon
      const concealed = [0, 1, 2, 12, 13, 14, 20, 20];
      const res = scoreHand(concealed, melds, ctx({ seatWind: 0, roundWind: 0, winTileKind: 20 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(expect.arrayContaining(['紅中', '門風', '圈風']));
      expect(res.fan).toBe(3);

      // Green & White Dragon pongs
      const gw = scoreHand(
        [0, 1, 2, 12, 13, 14, 20, 20],
        [meld('pong', [32, 32, 32]), meld('pong', [33, 33, 33])],
        ctx({ winTileKind: 20 }),
      );
      expect(gw.valid).toBe(true);
      if (gw.valid) {
        expect(gw.items.map((i) => i.hanzi)).toEqual(expect.arrayContaining(['發財', '白板']));
        expect(gw.fan).toBe(2);
      }
    });

    it('scores Concealed Hand (including with concealed kong), Self-Draw, Last Tile, Kong Draw, Robbing Kong', () => {
      // Concealed kong still qualifies for Concealed Hand (門前清)!
      const melds = [meld('ckong', [0, 0, 0, 0])];
      const concealed = [10, 11, 12, 20, 21, 22, 3, 4, 5, 31, 31];
      const res = scoreHand(
        concealed,
        melds,
        ctx({ selfDraw: true, lastTile: true, kongDraw: true, winTileKind: 31 }),
      );
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(
        expect.arrayContaining(['門前清', '自摸', '海底撈月', '槓上開花']),
      );
      expect(res.fan).toBe(4);

      // Robbing the Kong (discard win with exposed meld)
      const rob = scoreHand(
        [12, 13, 14, 24, 25, 26, 1, 1, 1, 31, 31],
        [meld('chow', [0, 1, 2])],
        ctx({ robKong: true, winTileKind: 31 }),
      );
      expect(rob.valid).toBe(true);
      if (rob.valid) {
        expect(rob.items).toEqual([{ name: 'Robbing the Kong', hanzi: '搶槓', fan: 1 }]);
        expect(rob.fan).toBe(1);
      }
    });
  });

  describe('Mid & High Fan patterns (and non-double-counting)', () => {
    it('scores All Pongs (對對糊, 3 Fan) and prefers it over All Chows on 111222333', () => {
      const melds = [meld('pong', [0, 0, 0])]; // 1m pong
      // Concealed 2m 2m 2m, 3m 3m 3m, 5p 5p 5p, pair 9s 9s -> All Pongs (3 Fan)
      const res = scoreHand([1, 1, 1, 2, 2, 2, 13, 13, 13, 26, 26], melds, ctx({ winTileKind: 26 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(['對對糊']);
      expect(res.fan).toBe(3);
    });

    it('scores Half Flush (混一色, 3 Fan) and does NOT stack it with Pure Suit (清一色, 7 Fan)', () => {
      // Half Flush: Bamboo + West Wind (guest wind)
      const half = scoreHand(
        [18, 19, 20, 21, 22, 23, 29, 29, 29, 26, 26],
        [meld('chow', [24, 25, 26])],
        ctx({ seatWind: 1, roundWind: 0, winTileKind: 26 }),
      );
      expect(half.valid).toBe(true);
      if (half.valid) {
        expect(half.items.map((i) => i.hanzi)).toEqual(['混一色']);
        expect(half.fan).toBe(3);
      }

      // Pure Suit: Bamboo only (exposed chow so no Concealed Hand, pair 9s so no All Simples, 1s pong so no All Chows)
      const pure = scoreHand(
        [18, 18, 18, 21, 22, 23, 24, 25, 26, 26, 26],
        [meld('chow', [18, 19, 20])],
        ctx({ winTileKind: 26 }),
      );
      expect(pure.valid).toBe(true);
      if (pure.valid) {
        expect(pure.items.map((i) => i.hanzi)).toEqual(['清一色']);
        expect(pure.fan).toBe(7);
      }
    });

    it('scores Mixed Terminals & Honors (混么九, 4 Fan) without double-counting All Pongs', () => {
      const melds = [meld('pong', [0, 0, 0]), meld('pong', [8, 8, 8])]; // 1m, 9m
      const concealed = [9, 9, 9, 29, 29, 29, 26, 26]; // 1p, West(guest), 9s pair
      const res = scoreHand(concealed, melds, ctx({ seatWind: 1, roundWind: 0, winTileKind: 26 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(['混么九']);
      expect(res.items.some((i) => i.hanzi === '對對糊')).toBe(false);
      expect(res.fan).toBe(4);
    });

    it('computes HandScore.points as 3x selfDrawShare on self-draw vs basePoints on discard', () => {
      // Standard 5-Fan self-draw (Half Flush 3 + Red Dragon 1 + Self-Draw 1 = 5 Fan -> share 96 -> 288 pts)
      const melds = [meld('pong', [31, 31, 31])];
      const bamboo = [18, 19, 20, 21, 22, 23, 24, 25, 26, 26, 26];
      const tsumo5 = scoreHand(bamboo, melds, ctx({ selfDraw: true, winTileKind: 26 }));
      expect(tsumo5.valid).toBe(true);
      if (tsumo5.valid) {
        expect(tsumo5.fan).toBe(5);
        expect(tsumo5.points).toBe(selfDrawShare(5) * 3);
        expect(tsumo5.points).toBe(288);
      }

      // Discard win on the same hand (4 Fan -> basePoints(4) = 128)
      const ron4 = scoreHand(bamboo, melds, ctx({ selfDraw: false, winTileKind: 26 }));
      expect(ron4.valid).toBe(true);
      if (ron4.valid) {
        expect(ron4.fan).toBe(4);
        expect(ron4.points).toBe(basePoints(4));
        expect(ron4.points).toBe(128);
      }

      // Seven Pairs self-draw (Half Flush 3 + Seven Pairs 4 + Self-Draw 1 = 8 Fan -> share 128 -> 384 pts)
      const spTsumo = scoreHand(
        [0, 0, 1, 1, 3, 3, 5, 5, 8, 8, 27, 27, 31, 31],
        [],
        ctx({ selfDraw: true, winTileKind: 8 }),
      );
      expect(spTsumo.valid).toBe(true);
      if (spTsumo.valid) {
        expect(spTsumo.fan).toBe(8);
        expect(spTsumo.points).toBe(selfDrawShare(8) * 3);
        expect(spTsumo.points).toBe(384);
      }

      // 13-Fan Limit hand: 384 on discard vs 576 on self-draw
      const orphan = [...ORPHAN_KINDS, 31];
      const limitRon = scoreHand(orphan, [], ctx({ selfDraw: false, winTileKind: 31 }));
      const limitTsumo = scoreHand(orphan, [], ctx({ selfDraw: true, winTileKind: 31 }));
      expect(limitRon.valid && limitRon.points).toBe(384);
      expect(limitTsumo.valid && limitTsumo.points).toBe(576);
    });

    it('scores Small Three Dragons (小三元, 5 Fan) without adding separate 1-Fan Dragon pongs', () => {
      const melds = [meld('pong', [31, 31, 31]), meld('pong', [32, 32, 32])]; // Red + Green
      const concealed = [0, 1, 2, 12, 13, 14, 33, 33]; // White pair
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 33 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(['小三元']);
      expect(res.fan).toBe(5);
    });

    it('scores Small Four Winds (小四喜, 6 Fan) without adding Seat/Round Wind 1-Fan items', () => {
      const melds = [meld('pong', [27, 27, 27]), meld('pong', [28, 28, 28]), meld('pong', [29, 29, 29])];
      const concealed = [0, 1, 2, 30, 30]; // North pair + 1m-2m-3m (also Half Flush = 3 Fan)
      const res = scoreHand(concealed, melds, ctx({ seatWind: 0, roundWind: 0, winTileKind: 30 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.items.map((i) => i.hanzi)).toEqual(['混一色', '小四喜']);
      expect(res.items.some((i) => i.hanzi === '門風' || i.hanzi === '圈風')).toBe(false);
      expect(res.fan).toBe(9);
    });

    it('scores Seven Pairs (七對子, 4 Fan) and stacks with Half Flush / Self-Draw', () => {
      // Plain mixed Seven Pairs on discard = 4 Fan
      const plain = scoreHand([0, 0, 2, 2, 10, 10, 14, 14, 19, 19, 27, 27, 31, 31], [], ctx({ winTileKind: 31 }));
      expect(plain.valid).toBe(true);
      if (plain.valid) {
        expect(plain.items).toEqual([{ name: 'Seven Pairs', hanzi: '七對子', fan: 4 }]);
        expect(plain.fan).toBe(4);
      }

      // Half Flush + Seven Pairs + Self-Draw = 4 + 3 + 1 = 8 Fan
      const flush7 = scoreHand(
        [0, 0, 1, 1, 3, 3, 5, 5, 8, 8, 27, 27, 31, 31],
        [],
        ctx({ selfDraw: true, winTileKind: 8 }),
      );
      expect(flush7.valid).toBe(true);
      if (flush7.valid) {
        expect(flush7.items.map((i) => i.hanzi)).toEqual(expect.arrayContaining(['七對子', '混一色', '自摸']));
        expect(flush7.fan).toBe(8);
      }
    });
  });

  describe('13-Fan Limit hands (滿糊)', () => {
    it('Thirteen Orphans (十三么)', () => {
      const hand = [...ORPHAN_KINDS, 31];
      const res = scoreHand(hand, [], ctx({ winTileKind: 31 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.points).toBe(384);
      expect(res.items[0].hanzi).toBe('十三么');
    });

    it('Nine Gates (九蓮寶燈)', () => {
      // 111 2 3 4 5 6 7 8 999 + extra 5 in Wan (0..8)
      const hand = [0, 0, 0, 1, 2, 3, 4, 4, 5, 6, 7, 8, 8, 8];
      const res = scoreHand(hand, [], ctx({ winTileKind: 4 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items[0].hanzi).toBe('九蓮寶燈');
    });

    it('All Honors (字一色)', () => {
      const melds = [meld('pong', [27, 27, 27]), meld('pong', [28, 28, 28])];
      const concealed = [29, 29, 29, 31, 31, 31, 32, 32];
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 32 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items.some((i) => i.hanzi === '字一色')).toBe(true);
    });

    it('All Terminals (清么九) without also adding Mixed Terminals', () => {
      const melds = [meld('pong', [0, 0, 0]), meld('pong', [8, 8, 8])];
      const concealed = [9, 9, 9, 17, 17, 17, 18, 18];
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 18 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items.map((i) => i.hanzi)).toEqual(['清么九']);
    });

    it('Big Three Dragons (大三元) without adding separate 1-Fan Dragon pongs', () => {
      const melds = [meld('pong', [31, 31, 31]), meld('pong', [32, 32, 32]), meld('pong', [33, 33, 33])];
      const concealed = [0, 1, 2, 13, 13];
      const res = scoreHand(concealed, melds, ctx({ winTileKind: 13 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items.map((i) => i.hanzi)).toEqual(['大三元']);
    });

    it('Big Four Winds (大四喜) without adding Seat/Round Wind Fan', () => {
      const melds = [
        meld('pong', [27, 27, 27]),
        meld('pong', [28, 28, 28]),
        meld('pong', [29, 29, 29]),
        meld('pong', [30, 30, 30]),
      ];
      const concealed = [5, 5];
      const res = scoreHand(concealed, melds, ctx({ seatWind: 0, roundWind: 0, winTileKind: 5 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items.map((i) => i.hanzi)).toEqual(['大四喜']);
    });

    it('Four Concealed Pongs (坎坎糊): Limit on self-draw or pair-wait discard, All Pongs on triplet discard', () => {
      const hand = [1, 1, 1, 4, 4, 4, 12, 12, 12, 22, 22, 22, 8, 8];

      // Self-draw completing triplet -> Limit
      const tsumo = scoreHand(hand, [], ctx({ selfDraw: true, winTileKind: 22 }));
      expect(tsumo.valid && tsumo.fan === 13 && tsumo.items.some((i) => i.hanzi === '坎坎糊')).toBe(true);

      // Discard completing the pair (8) -> Limit (all 4 triplets were concealed!)
      const pairWait = scoreHand(hand, [], ctx({ selfDraw: false, winTileKind: 8 }));
      expect(pairWait.valid && pairWait.fan === 13 && pairWait.items.some((i) => i.hanzi === '坎坎糊')).toBe(true);

      // Discard completing a triplet (22) -> NOT Four Concealed Pongs (All Pongs 3 + Concealed 1 = 4 Fan)
      const tripletDiscard = scoreHand(hand, [], ctx({ selfDraw: false, winTileKind: 22 }));
      expect(tripletDiscard.valid).toBe(true);
      if (tripletDiscard.valid) {
        expect(tripletDiscard.items.some((i) => i.hanzi === '坎坎糊')).toBe(false);
        expect(tripletDiscard.items.some((i) => i.hanzi === '對對糊')).toBe(true);
        expect(tripletDiscard.fan).toBe(4);
      }
    });

    it('Four Kongs (十八羅漢)', () => {
      const melds = [
        meld('kong', [1, 1, 1, 1]),
        meld('kong', [4, 4, 4, 4]),
        meld('kong', [12, 12, 12, 12]),
        meld('ckong', [22, 22, 22, 22]),
      ];
      const res = scoreHand([5, 5], melds, ctx({ winTileKind: 5 }));
      expect(res.valid).toBe(true);
      if (!res.valid) return;
      expect(res.fan).toBe(13);
      expect(res.limit).toBe(true);
      expect(res.items.map((i) => i.hanzi)).toEqual(['十八羅漢']);
    });

    it('Heavenly Hand (天糊) & Earthly Hand (地糊)', () => {
      const hand = [0, 1, 2, 10, 11, 12, 20, 21, 22, 3, 4, 5, 13, 13];
      const heavenly = scoreHand(hand, [], ctx({ selfDraw: true, heavenly: true, winTileKind: 13 }));
      expect(heavenly.valid && heavenly.fan === 13 && heavenly.items[0].hanzi === '天糊').toBe(true);

      const earthly = scoreHand(hand, [], ctx({ selfDraw: false, earthly: true, winTileKind: 13 }));
      expect(earthly.valid && earthly.fan === 13 && earthly.items[0].hanzi === '地糊').toBe(true);
    });
  });

  describe('Tenpai / waitingTiles & tenpaiDiscards', () => {
    it('finds all 9 waits for Nine Gates tenpai and respects minFan gating', () => {
      // 111 2 3 4 5 6 7 8 999 in Wan (13 tiles) -> waits on ALL 9 Wan tiles (0..8), each 13 Fan!
      const nineGates13 = [
        tid(0, 0), tid(0, 1), tid(0, 2),
        tid(1, 0), tid(2, 0), tid(3, 0), tid(4, 0), tid(5, 0), tid(6, 0), tid(7, 0),
        tid(8, 0), tid(8, 1), tid(8, 2),
      ];
      const waits = waitingTiles(nineGates13, [], { seatWind: 0, roundWind: 0, selfDraw: false }, 3);
      expect(waits.map((w) => w.kind)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
      expect(waits.every((w) => w.fan === 13)).toBe(true);
    });

    it('filters waits by minFan and includes Tsumo-only Tenpai when includeSelfDraw is enabled', () => {
      const melds = [meld('chow', [0, 1, 2])]; // exposed 1m 2m 3m
      // 4p-5p-6p, 7s-8s-9s, 2m-2m-2m, single Red Dragon (31) -> 0 Fan on Ron, 1 Fan on Tsumo
      const hand10 = [
        tid(12, 0), tid(13, 0), tid(14, 0),
        tid(24, 0), tid(25, 0), tid(26, 0),
        tid(1, 0), tid(1, 1), tid(1, 2),
        tid(31, 0),
      ];
      expect(waitingTiles(hand10, melds, { seatWind: 1, roundWind: 0, selfDraw: false }, 0)).toEqual([
        { kind: 31, fan: 0 },
      ]);
      // Strict Ron-only excludes 0-Fan wait at minFan=1, while default includes Tsumo-only (1 Fan)
      expect(waitingTiles(hand10, melds, { seatWind: 1, roundWind: 0, selfDraw: false }, 1, 10, false)).toEqual([]);
      expect(waitingTiles(hand10, melds, { seatWind: 1, roundWind: 0, selfDraw: false }, 1)).toEqual([
        { kind: 31, fan: 1 },
      ]);
      expect(waitingTiles(hand10, melds, { seatWind: 1, roundWind: 0, selfDraw: false }, 3)).toEqual([]);

      // Concealed All Chows (Concealed 1 + All Chows 1 = 2 Fan on Ron, 3 Fan on Tsumo) at minFan=3
      // 1m-2m-3m, 4p-5p-6p, 7s-8s-9s, 2m-3m (waits on 1m=0 or 4m=3), pair 5p-5p (kind 13)
      const concealed13 = [
        tid(0, 0), tid(1, 0), tid(2, 0),
        tid(12, 0), tid(13, 0), tid(14, 0),
        tid(24, 0), tid(25, 0), tid(26, 0),
        tid(1, 1), tid(2, 1),
        tid(13, 1), tid(13, 2),
      ];
      expect(waitingTiles(concealed13, [], { seatWind: 1, roundWind: 0, selfDraw: false }, 3, 10, false)).toEqual([]);
      expect(waitingTiles(concealed13, [], { seatWind: 1, roundWind: 0, selfDraw: false }, 3)).toEqual([
        { kind: 0, fan: 3 },
        { kind: 3, fan: 3 },
      ]);

      // tenpaiDiscards finds the discard into that 2-Fan concealed Tsumo-only Tenpai at minFan=3
      const concealed14 = [...concealed13, tid(30, 0)]; // extra North Wind (kind 30)
      const map = tenpaiDiscards(concealed14, [], { seatWind: 1, roundWind: 0, selfDraw: false }, 3);
      expect(map[30]).toEqual([0, 3]);
    });

    it('finds Thirteen Orphans 13-way wait', () => {
      const orphan13 = ORPHAN_KINDS.map((k) => tid(k, 0));
      const waits = waitingTiles(orphan13, [], { seatWind: 0, roundWind: 0, selfDraw: false }, 3);
      expect(waits.map((w) => w.kind)).toEqual([...ORPHAN_KINDS]);
      expect(waits.every((w) => w.fan === 13)).toBe(true);
    });

    it('computes tenpaiDiscards map for a 14-tile hand', () => {
      // 1s-2s-3s, 4s-5s-6s, 7s-8s, 9s-9s, Red Dragon pong, plus extra 2m (kind 1)
      const melds = [meld('pong', [31, 31, 31])];
      const hand11 = [
        tid(18, 0), tid(19, 0), tid(20, 0),
        tid(21, 0), tid(22, 0), tid(23, 0),
        tid(24, 0), tid(25, 0),
        tid(26, 0), tid(26, 1),
        tid(1, 0),
      ];
      const map = tenpaiDiscards(hand11, melds, { seatWind: 0, roundWind: 0, selfDraw: false }, 3);
      // Discarding 2m (1) leaves 1-2-3-4-5-6-7-8-9-9 Bamboo + Red Dragon pong:
      // classic 3-sided Half Flush + Red Dragon (4 Fan) wait on 3s (20), 6s (23), and 9s (26)!
      expect(map[1]).toEqual([20, 23, 26]);
    });
  });
});
