import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { chooseClaim, chooseDiscard, chooseSelfKong, mahjongBrain, visibleTileCounts, type BotContext } from './bot';
import * as L from './logic';
import { kindOf, sortTiles, type TileId, type TileKind } from './tiles';
import { view } from './view';

const tid = (kind: TileKind, copy = 0): TileId => kind * 4 + copy;

describe('Hong Kong Mahjong bots (Easy & Hard)', () => {
  it('always claims win on discard for both Easy and Hard bots', () => {
    const ctx: BotContext = {
      hand: [tid(0), tid(1), tid(2), tid(9), tid(10), tid(11), tid(18), tid(19), tid(20), tid(4), tid(5), tid(6), tid(31)],
      melds: [],
      seatWind: 0,
      roundWind: 0,
      minFan: 0,
    };
    const opts: L.ClaimOptions = { win: true, winFan: 2, kong: false, pong: true, chows: [] };
    expect(chooseClaim(ctx, tid(31, 1), opts, 'easy', seeded(1))).toBe('win');
    expect(chooseClaim(ctx, tid(31, 1), opts, 'hard', seeded(1))).toBe('win');
  });

  it('always preserves Tenpai when choosing a discard (Easy & Hard)', () => {
    // 1s-2s-3s, 4s-5s-6s, 7s-8s, 9s-9s + exposed Red Dragon pong + isolated 2m -> MUST discard 2m (kind 1) for Tenpai!
    const hand = sortTiles([
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(21, 0), tid(22, 0), tid(23, 0),
      tid(24, 0), tid(25, 0),
      tid(26, 0), tid(26, 1),
      tid(1, 0),
    ]);
    const ctx: BotContext = {
      hand,
      melds: [{ kind: 'pong', tiles: [tid(31, 0), tid(31, 1), tid(31, 2)], from: 1 }],
      seatWind: 0,
      roundWind: 0,
      minFan: 3,
    };

    expect(kindOf(chooseDiscard(ctx, 'easy', seeded(2)))).toBe(1);
    expect(kindOf(chooseDiscard(ctx, 'hard', seeded(2)))).toBe(1);
  });

  it('Hard bot steers toward Half Flush when minFan=3 and drops off-suit tiles', () => {
    // 11 Bamboo + 2 Red Dragons + 1 isolated 5 Wan (kind 4) -> Hard bot should drop 5 Wan!
    const hand = sortTiles([
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(21, 0), tid(22, 0),
      tid(23, 0), tid(24, 0),
      tid(25, 0), tid(26, 0),
      tid(26, 1), tid(26, 2),
      tid(31, 0), tid(31, 1),
      tid(4, 0), // off-suit 5m
    ]);
    const ctx: BotContext = {
      hand,
      melds: [],
      seatWind: 0,
      roundWind: 0,
      minFan: 3,
    };
    const pick = chooseDiscard(ctx, 'hard', seeded(3));
    expect(kindOf(pick)).toBe(4);
  });

  it('Hard bot calls Pong on valuable honors (Dragon / Seat Wind / Round Wind)', () => {
    const ctx: BotContext = {
      hand: sortTiles([
        tid(0, 0), tid(1, 0), tid(2, 0),
        tid(4, 0), tid(5, 0),
        tid(9, 0), tid(10, 0),
        tid(18, 0), tid(20, 0),
        tid(22, 0), tid(24, 0),
        tid(31, 0), tid(31, 1),
      ]),
      melds: [],
      seatWind: 0,
      roundWind: 0,
      minFan: 1,
    };
    const opts: L.ClaimOptions = { win: false, kong: false, pong: true, chows: [] };
    expect(chooseClaim(ctx, tid(31, 2), opts, 'hard', seeded(4))).toBe('pong');
  });

  it('decides selfWin, selfKong, discard, and claim plans cleanly through mahjongBrain()', () => {
    const brain = mahjongBrain();
    let g = L.newGame('g1', 'ABCD', { ...L.DEFAULT_SETTINGS, minFan: 0 });
    const joined = L.join(g, 'bot-1', '🤖 Ada', new Set(['bot-1']));
    if (joined.error !== undefined) throw new Error(joined.error);
    g = L.start(joined.game, 1000, seeded(5));

    // Normal discard turn -> brain returns valid discard or selfWin/selfKong plan
    const v0 = view(g, 1000, g.seats[0].pid, { online: new Set(g.seats.map((s) => s.pid)) });
    const plan = brain.decide({
      view: v0,
      me: g.seats[0].pid,
      left: v0.left,
      rand: seeded(11),
      mem: {},
      level: 'hard',
    });
    expect(plan).not.toBeNull();
    const msgs = plan!.act() as { t: string; tile?: TileId }[];
    expect(msgs).toHaveLength(1);
    expect(['discard', 'selfWin', 'selfKong']).toContain(msgs[0].t);
    if (msgs[0].t === 'discard') {
      expect(v0.myHand).toContain(msgs[0].tile);
    }

    // Paused view -> brain returns null
    const pausedView = view(L.pause(g, 1500), 1500, g.seats[0].pid);
    expect(
      brain.decide({
        view: pausedView,
        me: g.seats[0].pid,
        left: pausedView.left,
        rand: seeded(11),
        mem: {},
        level: 'hard',
      }),
    ).toBeNull();

    // chooseSelfKong returns null when empty, and picks valuable honor kong on Hard
    const kongCtx: BotContext = {
      hand: [tid(31, 0), tid(31, 1), tid(31, 2), tid(31, 3), tid(0), tid(2), tid(5), tid(9), tid(12), tid(15), tid(18), tid(21), tid(24), tid(29)],
      melds: [],
      seatWind: 0,
      roundWind: 0,
      minFan: 0,
    };
    expect(chooseSelfKong(kongCtx, [], 'hard', seeded(9))).toBeNull();
    expect(chooseSelfKong(kongCtx, [31], 'hard', seeded(9))).toBe(31);
  });

  it('returns a stable plan.key across repeated Easy-bot decide() calls when a Self-Kong is available', () => {
    const brain = mahjongBrain();
    let g = L.newGame('g1', 'ABCD', { ...L.DEFAULT_SETTINGS, minFan: 0 });
    const joined = L.join(g, 'bot-1', '🤖 Ada', new Set(['bot-1']));
    if (joined.error !== undefined) throw new Error(joined.error);
    g = L.start(joined.game, 1000, seeded(5));

    // Give seat 0 four Red Dragons (31) so selfKongKinds = [31]
    const handWithKong = sortTiles([
      tid(31, 0), tid(31, 1), tid(31, 2), tid(31, 3),
      tid(0, 0), tid(2, 0), tid(5, 0), tid(8, 0),
      tid(9, 0), tid(12, 0), tid(15, 0), tid(18, 0), tid(21, 0), tid(29, 0),
    ]);
    const gKong: L.Game = {
      ...g,
      seats: g.seats.map((s, i) => (i === 0 ? { ...s, hand: handWithKong, drawn: tid(31, 3) } : s)),
    };
    const v = view(gKong, 1000, gKong.seats[0].pid, { online: new Set(gKong.seats.map((s) => s.pid)) });
    expect(v.selfKongKinds).toEqual([31]);

    const rand = seeded(123);
    const keys = new Set<string>();
    const actionTypes = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const plan = brain.decide({
        view: v,
        me: gKong.seats[0].pid,
        left: v.left,
        rand,
        mem: {},
        level: 'easy',
      });
      expect(plan).not.toBeNull();
      keys.add(plan!.key);
      actionTypes.add((plan!.act()[0] as { t: string }).t);
    }
    expect(keys).toEqual(new Set([`turn:${v.at}:${v.me}`]));
    // Confirms rand actually varied between selfKong and discard while key stayed identical
    expect(actionTypes.has('selfKong') && actionTypes.has('discard')).toBe(true);
  });

  it('Hard bot preserves concealed Tsumo-only Tenpai at minFan=3 in discard and claim', () => {
    // Concealed All Chows (2 Fan on Ron, 3 Fan on Tsumo) waiting on 1m/4m + extra North Wind (30)
    const tenpai13 = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(12, 0), tid(13, 0), tid(14, 0),
      tid(24, 0), tid(25, 0), tid(26, 0),
      tid(1, 1), tid(2, 1),
      tid(13, 1), tid(13, 2),
    ]);
    // 1. On discard: MUST discard North Wind (30) to enter Tsumo-only Tenpai
    const discPick = chooseDiscard(
      { hand: sortTiles([...tenpai13, tid(30, 0)]), melds: [], seatWind: 1, roundWind: 0, minFan: 3 },
      'hard',
      seeded(7),
    );
    expect(kindOf(discPick)).toBe(30);

    // 2. On claim: MUST pass Pong of 5p (13) instead of destroying concealed Tsumo-only Tenpai!
    const claimPick = chooseClaim(
      { hand: tenpai13, melds: [], seatWind: 1, roundWind: 0, minFan: 3 },
      tid(13, 3),
      { win: false, kong: false, pong: true, chows: [] },
      'hard',
      seeded(7),
    );
    expect(claimPick).toBe('pass');
  });

  it('Hard bot evaluates true best post-Pong and post-Chow discard in chooseClaim', () => {
    // Pong test: last sorted tiles are a valuable Red Dragon pair (31, 31), while 1m (0) is an isolated terminal.
    // Ponging 5p (13) and dropping isolated 1m improves the hand (slicing the last tile would have broken the Red Dragon pair).
    const pongHand = sortTiles([
      tid(0, 0), // isolated 1m (best discard after pong!)
      tid(4, 0), tid(5, 0), // 5m-6m ryanmen
      tid(13, 0), tid(13, 1), // 5p pair to pong
      tid(18, 0), tid(19, 0), tid(20, 0), // 1s-2s-3s
      tid(22, 0), tid(23, 0), tid(24, 0), // 5s-6s-7s
      tid(31, 0), tid(31, 1), // valuable Red Dragon pair at end of sorted hand
    ]);
    const pongChoice = chooseClaim(
      { hand: pongHand, melds: [], seatWind: 1, roundWind: 0, minFan: 0 },
      tid(13, 2),
      { win: false, kong: false, pong: true, chows: [] },
      'hard',
      seeded(19),
    );
    expect(pongChoice).toBe('pong');

    // Chow test: compact hand with NO isolated junk (3 complete sets + 2 pairs/waits) should NOT chow
    // when discarding after the chow forces breaking another good shape!
    const compactHand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0), // 1m-2m-3m
      tid(4, 0), tid(5, 0), tid(6, 0), // 5m-6m-7m
      tid(10, 0), tid(11, 0), // 2p-3p ryanmen (could chow 4p)
      tid(19, 0), tid(20, 0), // 2s-3s ryanmen
      tid(31, 0), tid(31, 1), tid(31, 2), // Red Dragon triplet
    ]);
    const chowChoice = chooseClaim(
      { hand: compactHand, melds: [], seatWind: 1, roundWind: 0, minFan: 0 },
      tid(12, 0), // 4p
      { win: false, kong: false, pong: false, chows: [[tid(10, 0), tid(11, 0)]] },
      'hard',
      seeded(21),
    );
    expect(chowChoice).toBe('pass');
  });

  it('exports visibleTileCounts(v) counting hand, discards, exposed melds, and pending while ignoring hidden tiles', () => {
    let g = L.newGame('g1', 'ABCD', { ...L.DEFAULT_SETTINGS, minFan: 0 });
    const joined = L.join(g, 'bot-1', '🤖 Ada', new Set(['bot-1']));
    if (joined.error !== undefined) throw new Error(joined.error);
    g = L.start(joined.game, 1000, seeded(8));

    const v0 = view(g, 1000, g.seats[0].pid);
    const baseCounts = visibleTileCounts(v0);
    expect(baseCounts).toHaveLength(34);
    expect(baseCounts.reduce((a, b) => a + b, 0)).toBe(v0.myHand.length);

    // Add discard, exposed pong, concealed ckong with -1s, and pending tile
    const customView = {
      ...v0,
      seats: v0.seats.map((s, i) =>
        i === 1
          ? {
              ...s,
              discards: [tid(0, 0)],
              melds: [
                { kind: 'pong' as const, tiles: [tid(1, 0), tid(1, 1), tid(1, 2)] },
                { kind: 'ckong' as const, tiles: [-1, -1, -1, -1] },
              ],
            }
          : s,
      ),
      pending: { tile: tid(2, 0), from: 1 },
    };
    const counts = visibleTileCounts(customView);
    expect(counts[0]).toBe(baseCounts[0] + 1);
    expect(counts[1]).toBe(baseCounts[1] + 3);
    expect(counts[2]).toBe(baseCounts[2] + 1);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(v0.myHand.length + 5);
  });

  it('applies Normal vs Fast pacing waits, post-meld/kong beat, and safe clamping inside left', () => {
    const brain = mahjongBrain();
    let g = L.newGame('g1', 'ABCD', { ...L.DEFAULT_SETTINGS, minFan: 0, pace: 'normal' });
    const joined = L.join(g, 'bot-1', '🤖 Ada', new Set(['bot-1']));
    if (joined.error !== undefined) throw new Error(joined.error);
    g = L.start(joined.game, 1000, seeded(10));

    const vNormal = view(g, 1000, g.seats[0].pid);
    const vFast = { ...vNormal, settings: { ...vNormal.settings, pace: 'fast' as const } };
    const clean = { canSelfWin: false, selfKongKinds: [] as number[], lastAction: null };

    // Think waits (easy & hard)
    const easyNormMin = brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'easy' })!.wait;
    const easyNormMax = brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: null, rand: () => 1, mem: {}, level: 'easy' })!.wait;
    expect(easyNormMin).toBe(1250);
    expect(easyNormMax).toBe(1750);

    const hardNormMin = brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait;
    const hardNormMax = brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait;
    expect(hardNormMin).toBe(1100);
    expect(hardNormMax).toBe(1550);

    const easyFastMin = brain.decide({ view: { ...vFast, ...clean }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'easy' })!.wait;
    const easyFastMax = brain.decide({ view: { ...vFast, ...clean }, me: vFast.me!, left: null, rand: () => 1, mem: {}, level: 'easy' })!.wait;
    expect(easyFastMin).toBe(450);
    expect(easyFastMax).toBe(800);

    const hardFastMin = brain.decide({ view: { ...vFast, ...clean }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait;
    const hardFastMax = brain.decide({ view: { ...vFast, ...clean }, me: vFast.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait;
    expect(hardFastMin).toBe(400);
    expect(hardFastMax).toBe(700);

    // Post-meld/kong beat (+900ms normal, +350ms fast) on all 5 meld kinds for own seat, +0 for other seat
    for (const kind of ['chow', 'pong', 'kong', 'ckong', 'akong'] as const) {
      const ownMeld = { ...clean, lastAction: { id: 1, kind, seat: 0, name: 'Ada' } };
      expect(brain.decide({ view: { ...vNormal, ...ownMeld }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(2000);
      expect(brain.decide({ view: { ...vFast, ...ownMeld }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(750);

      const otherMeld = { ...clean, lastAction: { id: 1, kind, seat: 1, name: 'Other' } };
      expect(brain.decide({ view: { ...vNormal, ...otherMeld }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(1100);
      expect(brain.decide({ view: { ...vFast, ...otherMeld }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(400);
    }

    // Self-win waits
    const winNormMin = brain.decide({ view: { ...vNormal, canSelfWin: true }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait;
    const winNormMax = brain.decide({ view: { ...vNormal, canSelfWin: true }, me: vNormal.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait;
    expect(winNormMin).toBe(700);
    expect(winNormMax).toBe(1000);

    const winFastMin = brain.decide({ view: { ...vFast, canSelfWin: true }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait;
    const winFastMax = brain.decide({ view: { ...vFast, canSelfWin: true }, me: vFast.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait;
    expect(winFastMin).toBe(250);
    expect(winFastMax).toBe(450);

    // Claim reaction waits (non-win vs win)
    const claimBase = {
      phase: 'claim' as const,
      pending: { tile: tid(31, 0), from: 1 },
      claimOptions: { win: false, kong: false, pong: true, chows: [] as [TileId, TileId][] },
      myClaim: null,
    };
    expect(brain.decide({ view: { ...vNormal, ...claimBase }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(850);
    expect(brain.decide({ view: { ...vNormal, ...claimBase }, me: vNormal.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait).toBe(1250);
    expect(brain.decide({ view: { ...vFast, ...claimBase }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(350);
    expect(brain.decide({ view: { ...vFast, ...claimBase }, me: vFast.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait).toBe(650);

    const claimWin = {
      ...claimBase,
      claimOptions: { win: true, winFan: 2, kong: false, pong: false, chows: [] as [TileId, TileId][] },
    };
    expect(brain.decide({ view: { ...vNormal, ...claimWin }, me: vNormal.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(700);
    expect(brain.decide({ view: { ...vNormal, ...claimWin }, me: vNormal.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait).toBe(1000);
    expect(brain.decide({ view: { ...vFast, ...claimWin }, me: vFast.me!, left: null, rand: () => 0, mem: {}, level: 'hard' })!.wait).toBe(250);
    expect(brain.decide({ view: { ...vFast, ...claimWin }, me: vFast.me!, left: null, rand: () => 1, mem: {}, level: 'hard' })!.wait).toBe(450);

    // Safe clamping inside tight `left`
    expect(brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: 1000, rand: () => 1, mem: {}, level: 'easy' })!.wait).toBe(600);
    expect(brain.decide({ view: { ...vNormal, ...clean }, me: vNormal.me!, left: 500, rand: () => 1, mem: {}, level: 'easy' })!.wait).toBe(200);
  });
});
