import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { audioContext } from '../../lib/sound';
import * as L from './logic';
import { readToHost } from './protocol';
import { loadSettings, validGame } from './store';
import { TOTAL_TILES, kindOf, sortTiles, type TileId, type TileKind } from './tiles';
import { view } from './view';

const tid = (kind: TileKind, copy = 0): TileId => kind * 4 + copy;

function collectAllTiles(g: L.Game): TileId[] {
  const all: TileId[] = [...g.wall, ...g.deadWall];
  for (const s of g.seats) {
    all.push(...s.hand, ...s.discards);
    for (const m of s.melds) all.push(...m.tiles);
  }
  if (g.pending) all.push(g.pending.tile);
  return all;
}

function assertTileConservation(g: L.Game): void {
  const all = collectAllTiles(g);
  expect(all).toHaveLength(TOTAL_TILES);
  expect(new Set(all).size).toBe(TOTAL_TILES);
}

function makeStartedGame(settings: Partial<L.Settings> = {}, seed = 42): L.Game {
  let g = L.newGame('g1', 'BCDF', { ...L.DEFAULT_SETTINGS, ...settings });
  const online = new Set(['p1', 'p2', 'p3', 'p4']);
  for (const [pid, name] of [
    ['p1', 'Mei'],
    ['p2', 'Kenji'],
    ['p3', 'Sora'],
    ['p4', 'Lin'],
  ] as const) {
    const res = L.join(g, pid, name, online);
    if (res.error !== undefined) throw new Error(res.error);
    g = res.game;
  }
  return L.start(g, 1000, seeded(seed));
}

describe('Hong Kong Mahjong logic engine', () => {
  it('supports 1–4 players in lobby, auto-pads bots on 1-player start, and deals 136 conserved tiles', () => {
    let g = L.newGame('g1', 'ABCD', L.DEFAULT_SETTINGS);
    expect(L.canStart(g)).toBe(false);

    const j = L.join(g, 'p1', 'Mei', new Set(['p1']));
    expect(j.error).toBeUndefined();
    if (j.error !== undefined) throw new Error(j.error);
    g = j.game;
    expect(L.canStart(g)).toBe(true);

    g = L.start(g, 1000, seeded(7));
    expect(g.phase).toBe('discard');
    expect(g.players).toHaveLength(4);
    expect(g.seats).toHaveLength(4);
    expect(g.seats[0].hand).toHaveLength(14);
    expect(g.seats[1].hand).toHaveLength(13);
    expect(g.seats[2].hand).toHaveLength(13);
    expect(g.seats[3].hand).toHaveLength(13);
    expect(g.wall).toHaveLength(69);
    expect(g.deadWall).toHaveLength(L.DEAD_WALL);
    expect(g.seats.slice(1).every((s) => L.isSeatBot(s.pid))).toBe(true);
    assertTileConservation(g);
  });

  it('skips claim phase completely (0ms) when no other seat can legally claim the discard', () => {
    const base = makeStartedGame();
    // Craft a clean state where seat 0 discards West Wind (29) and nobody else holds any West Wind
    const used = new Set<TileId>();
    const take = (k: TileKind, copy = 0) => {
      const t = tid(k, copy);
      used.add(t);
      return t;
    };
    const h0 = sortTiles([
      take(0, 0), take(1, 0), take(2, 0), take(3, 0), take(4, 0), take(5, 0), take(6, 0),
      take(9, 0), take(10, 0), take(11, 0), take(18, 0), take(19, 0), take(20, 0), take(29, 0),
    ]);
    const h1 = sortTiles([
      take(0, 1), take(1, 1), take(2, 1), take(3, 1), take(4, 1), take(5, 1), take(6, 1),
      take(9, 1), take(10, 1), take(11, 1), take(18, 1), take(19, 1), take(20, 1),
    ]);
    const h2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(3, 2), take(4, 2), take(5, 2), take(6, 2),
      take(9, 2), take(10, 2), take(11, 2), take(18, 2), take(19, 2), take(20, 2),
    ]);
    const h3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(3, 3), take(4, 3), take(5, 3), take(6, 3),
      take(9, 3), take(10, 3), take(11, 3), take(18, 3), take(19, 3), take(20, 3),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const g: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: [], drawn: tid(29, 0) },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: rest.slice(0, rest.length - 14),
      deadWall: rest.slice(rest.length - 14),
    };
    assertTileConservation(g);

    const res = L.discard(g, 'p1', g.at, tid(29, 0), 2000);
    expect(res.refused).toBe(false);
    expect(res.game.phase).toBe('discard'); // jumped straight past 'claim'!
    expect(res.game.turn).toBe(1);
    expect(res.game.seats[0].discards).toEqual([tid(29, 0)]);
    expect(res.game.seats[1].hand).toHaveLength(14);
    assertTileConservation(res.game);
  });

  it('enforces claim priority (closest Win > Pong/Kong > Chow) and instant resolution on lock-in', () => {
    const base = makeStartedGame({ minFan: 0 });
    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };

    // Seat 0 discards 5m (kind 4)
    const discardTile = take(4, 0);
    // Seat 1 (next): can Chow 3m-4m + 5m
    const h1 = sortTiles([
      take(2, 0), take(3, 0),
      take(9, 0), take(10, 0), take(11, 0),
      take(18, 0), take(19, 0), take(20, 0),
      take(27, 0), take(28, 0), take(29, 0), take(30, 0), take(31, 0),
    ]);
    // Seat 2: can Pong 5m (holds two 5m)
    const h2 = sortTiles([
      take(4, 1), take(4, 2),
      take(9, 1), take(10, 1), take(11, 1),
      take(18, 1), take(19, 1), take(20, 1),
      take(27, 1), take(28, 1), take(29, 1), take(30, 1), take(32, 0),
    ]);
    // Seat 3: can Win on 5m! (1m-2m-3m, 6m-7m-8m, 1p-2p-3p, 4s-5s-6s, single 5m pair wait!)
    const h3 = sortTiles([
      take(0, 0), take(1, 0), take(2, 1),
      take(5, 0), take(6, 0), take(7, 0),
      take(9, 2), take(10, 2), take(11, 2),
      take(21, 0), take(22, 0), take(23, 0),
      take(4, 3),
    ]);
    const h0 = sortTiles([
      discardTile,
      take(0, 1), take(1, 1), take(2, 2),
      take(12, 0), take(13, 0), take(14, 0),
      take(15, 0), take(16, 0), take(17, 0),
      take(24, 0), take(25, 0), take(26, 0),
      take(33, 0),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const g0: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: [], drawn: discardTile },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: rest.slice(0, rest.length - 14),
      deadWall: rest.slice(rest.length - 14),
    };
    assertTileConservation(g0);

    const d = L.discard(g0, 'p1', g0.at, discardTile, 2000);
    expect(d.game.phase).toBe('claim');
    expect(d.game.pending?.options.p2?.chows.length).toBe(1);
    expect(d.game.pending?.options.p3?.pong).toBe(true);
    expect(d.game.pending?.options.p4?.win).toBe(true);

    // Case A: p4 calls 'win' immediately -> resolves INSTANTLY without waiting for p2 or p3!
    const winRes = L.claim(d.game, 'p4', d.game.at, 'win', 2500);
    expect(winRes.refused).toBe(false);
    expect(winRes.game.phase).toBe('handOver');
    expect(winRes.game.lastOutcome?.kind).toBe('win');
    expect(winRes.game.lastOutcome?.winnerPid).toBe('p4');
    expect(winRes.game.players.reduce((s, p) => s + p.score, 0)).toBe(4 * L.START_SCORE);
    assertTileConservation(winRes.game);

    // Case B: p4 passes, then p3 calls 'pong' -> resolves INSTANTLY beating p2's Chow!
    const pass4 = L.claim(d.game, 'p4', d.game.at, 'pass', 2500);
    expect(pass4.game.phase).toBe('claim'); // still waiting for p2/p3
    const pong3 = L.claim(pass4.game, 'p3', pass4.game.at, 'pong', 2600);
    expect(pong3.refused).toBe(false);
    expect(pong3.game.phase).toBe('discard');
    expect(pong3.game.turn).toBe(2); // seat 2 (p3)
    expect(pong3.game.seats[2].melds).toHaveLength(1);
    expect(pong3.game.seats[2].melds[0].kind).toBe('pong');
    assertTileConservation(pong3.game);

    // Case C: p4 and p3 pass, p2 calls 'chow' -> resolves cleanly
    const pass3 = L.claim(pass4.game, 'p3', pass4.game.at, 'pass', 2600);
    const chowPair = d.game.pending!.options.p2.chows[0];
    const chow2 = L.claim(pass3.game, 'p2', pass3.game.at, { t: 'chow', pair: chowPair }, 2700);
    expect(chow2.refused).toBe(false);
    expect(chow2.game.phase).toBe('discard');
    expect(chow2.game.turn).toBe(1);
    expect(chow2.game.seats[1].melds[0].kind).toBe('chow');
    assertTileConservation(chow2.game);
  });

  it('handles Concealed Kong, Add-to-Pong Kong, and Robbing the Kong (搶槓)', () => {
    const base = makeStartedGame({ minFan: 0 });
    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };

    // Seat 0 holds 4 Red Dragons (31) for concealed kong + 4th 5m for added kong on existing 5m pong
    const pong5m = { kind: 'pong' as const, tiles: [take(4, 0), take(4, 1), take(4, 2)], from: 2 };
    const h0 = sortTiles([
      take(31, 0), take(31, 1), take(31, 2), take(31, 3),
      take(4, 3),
      take(0, 0), take(1, 0), take(2, 0),
      take(9, 0), take(10, 0), take(11, 0),
    ]);
    // Seat 1 is waiting on 5m (4) to win! (1s-2s-3s, 4s-5s-6s, 7s-8s-9s, 2p-3p-4p, wait 5m pair? wait 4 copies of 5m used!
    // Use 3m-4m waiting on 5m!)
    const h1 = sortTiles([
      take(2, 1), take(3, 1),
      take(18, 0), take(19, 0), take(20, 0),
      take(21, 0), take(22, 0), take(23, 0),
      take(24, 0), take(25, 0), take(26, 0),
      take(12, 0), take(12, 1),
    ]);
    const h2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(5, 0), take(6, 0), take(7, 0),
      take(13, 0), take(14, 0), take(15, 0), take(27, 0), take(28, 0), take(29, 0), take(30, 0),
    ]);
    const h3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(5, 1), take(6, 1), take(7, 1),
      take(13, 1), take(14, 1), take(15, 1), take(27, 1), take(28, 1), take(29, 1), take(30, 1),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const g0: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [pong5m], discards: [], drawn: tid(4, 3) },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: rest.slice(0, rest.length - 14),
      deadWall: rest.slice(rest.length - 14),
    };
    assertTileConservation(g0);
    expect(L.legalSelfKongs(g0, 0)).toEqual([4, 31]);

    // 1. Concealed Kong of Red Dragon (31) -> immediate deadWall draw, afterKong = true
    const ck = L.selfKong(g0, 'p1', g0.at, 31, 2000);
    expect(ck.refused).toBe(false);
    expect(ck.game.phase).toBe('discard');
    expect(ck.game.afterKong).toBe(true);
    expect(ck.game.deadWall).toHaveLength(13);
    expect(ck.game.seats[0].melds.some((m) => m.kind === 'ckong')).toBe(true);
    assertTileConservation(ck.game);

    // 2. Added Kong of 5m (4) -> triggers Robbing the Kong claim for p2!
    const ak = L.selfKong(g0, 'p1', g0.at, 4, 2000);
    expect(ak.refused).toBe(false);
    expect(ak.game.phase).toBe('claim');
    expect(ak.game.pending?.robKong).toBe(true);
    expect(ak.game.pending?.options.p2?.win).toBe(true);
    assertTileConservation(ak.game);

    // 2a. p2 robs the kong -> wins with Robbing the Kong (搶槓)!
    const robbed = L.claim(ak.game, 'p2', ak.game.at, 'win', 2500);
    expect(robbed.game.phase).toBe('handOver');
    expect(robbed.game.lastOutcome?.robKong).toBe(true);
    expect(robbed.game.lastOutcome?.score?.items.some((i) => i.hanzi === '搶槓')).toBe(true);
    assertTileConservation(robbed.game);

    // 2b. p2 passes -> added kong completes and p1 draws replacement from deadWall!
    const passed = L.claim(ak.game, 'p2', ak.game.at, 'pass', 2500);
    expect(passed.game.phase).toBe('discard');
    expect(passed.game.turn).toBe(0);
    expect(passed.game.afterKong).toBe(true);
    expect(passed.game.deadWall).toHaveLength(13);
    expect(passed.game.seats[0].melds[0].kind).toBe('kong');
    expect(passed.game.seats[0].melds[0].tiles).toHaveLength(4);
    assertTileConservation(passed.game);
  });

  it('rotates dealer and round winds across 8 hands, supports pause/resume/timeout/rematch', () => {
    let g = makeStartedGame({ hands: 8, turnMs: 25_000 }, 99);
    expect(g.handIndex).toBe(0);
    expect(g.dealer).toBe(0);
    expect(g.roundWind).toBe(0);

    // Pause & resume preserves remaining time
    const paused = L.pause(g, 6000);
    expect(paused.paused).toBe(20_000);
    expect(paused.deadline).toBeNull();
    const resumed = L.resume(paused, 10_000);
    expect(resumed.paused).toBeNull();
    expect(resumed.deadline).toBe(30_000);

    // Timeout auto-discards active seat's tile
    const afterTimeout = L.tick(resumed, 30_000);
    expect(afterTimeout.at).toBeGreaterThan(resumed.at);
    assertTileConservation(afterTimeout);

    // Walk through all 8 hands via forced draws (empty wall)
    let cur = g;
    for (let h = 0; h < 8; h++) {
      expect(cur.handIndex).toBe(h);
      expect(cur.dealer).toBe(h % 4);
      expect(cur.roundWind).toBe(h < 4 ? 0 : 1);
      expect(L.seatWindOf(cur.dealer, cur.dealer)).toBe(0); // Dealer is always East

      // Force exhaustive draw on next discard
      cur = { ...cur, wall: [] };
      const active = cur.seats[cur.turn];
      cur = L.discard(cur, active.pid, cur.at, active.hand[0], 50_000 + h * 1000).game;
      if (cur.phase === 'claim') {
        cur = L.step(cur, 50_500 + h * 1000);
      }
      expect(cur.phase).toBe('handOver');
      expect(cur.lastOutcome?.kind).toBe('draw');
      cur = L.nextHand(cur, 65_000 + h * 1000, seeded(100 + h));
    }

    expect(cur.phase).toBe('over');
    expect(cur.history).toHaveLength(8);

    const rm = L.rematch(cur, 'g2', cur.settings);
    expect(rm.phase).toBe('lobby');
    expect(rm.players.every((p) => p.score === L.START_SCORE)).toBe(true);
  });

  it('validates wire messages in readToHost and saved games in store.validGame', () => {
    expect(readToHost({ t: 'discard', at: 5, tile: 12 })).toEqual({ t: 'discard', at: 5, tile: 12 });
    expect(readToHost({ t: 'discard', at: 5, tile: 200 })).toBeNull();
    expect(readToHost({ t: 'claim', at: 5, choice: 'pong' })).toEqual({ t: 'claim', at: 5, choice: 'pong' });
    expect(readToHost({ t: 'claim', at: 5, choice: { t: 'chow', pair: [4, 8] } })).toEqual({
      t: 'claim',
      at: 5,
      choice: { t: 'chow', pair: [4, 8] },
    });
    expect(readToHost({ t: 'claim', at: 5, choice: { t: 'chow', pair: [4, 4] } })).toBeNull();
    expect(readToHost({ t: 'selfWin', at: 3 })).toEqual({ t: 'selfWin', at: 3 });
    expect(readToHost({ t: 'selfKong', at: 3, kind: 31 })).toEqual({ t: 'selfKong', at: 3, kind: 31 });
    expect(readToHost({ t: 'selfKong', at: 3, kind: 34 })).toBeNull();
    expect(readToHost({ t: 'host', cmd: 'skip', at: 2 })).toEqual({ t: 'host', cmd: 'skip', at: 2 });
    expect(readToHost({ t: 'host', cmd: 'resume', at: 2 })).toEqual({ t: 'host', cmd: 'resume', at: 2 });
    expect(readToHost({ t: 'host', cmd: 'evil', at: 2 })).toBeNull();

    const g = makeStartedGame();
    expect(validGame(g)).not.toBeNull();
    expect(validGame(L.newGame('g0', 'BCDF', L.DEFAULT_SETTINGS))).not.toBeNull();
    expect(validGame({ ...g, code: 'bad' })).toBeNull();
    expect(validGame(null)).toBeNull();
    // Corrupt/partial saves must be rejected cleanly
    expect(validGame({ ...g, phase: 'claim', pending: null })).toBeNull();
    expect(validGame({ ...g, at: Number.NaN })).toBeNull();
    expect(validGame({ ...g, turn: Number.NaN })).toBeNull();
    expect(validGame({ ...g, paused: Number.NaN })).toBeNull();
    expect(validGame({ ...g, deadline: Number.POSITIVE_INFINITY })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, hands: 0 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, hands: 100 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, hands: 3.5 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, turnMs: 4_000 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, turnMs: 25_500 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, turnMs: 301_000 } })).toBeNull();
    expect(validGame({ ...g, settings: { ...g.settings, turnMs: -1_000 } })).toBeNull();
    for (const hands of [1, 3, 12, 99]) {
      expect(validGame({ ...g, settings: { ...g.settings, hands } })).not.toBeNull();
    }
    for (const turnMs of [0, 5_000, 15_000, 17_000, 45_000, 300_000]) {
      expect(validGame({ ...g, settings: { ...g.settings, turnMs } })).not.toBeNull();
    }
    expect(validGame({ ...g, players: g.players.map((p, i) => (i === 0 ? { ...p, score: Number.NaN } : p)) })).toBeNull();
    expect(validGame({ ...g, seats: g.seats.slice(0, 3) })).toBeNull();
    // Duplicate tile ID breaks exact 136-tile conservation
    const dupHand = [...g.seats[0].hand];
    dupHand[0] = g.seats[1].hand[0];
    expect(validGame({ ...g, seats: g.seats.map((s, i) => (i === 0 ? { ...s, hand: dupHand } : s)) })).toBeNull();
  });

  it('disallows Pong/Kong/Chow at wall.length === 0 (only Win allowed) and enforces max 4 Kongs per hand', () => {
    const base = makeStartedGame({ minFan: 0 });
    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };

    const discardTile = take(4, 0); // 5m
    // Seat 0 also holds 4 Red Dragons (31) for a potential self-kong
    const h0 = sortTiles([
      discardTile,
      take(31, 0), take(31, 1), take(31, 2), take(31, 3),
      take(0, 1), take(1, 1), take(2, 2),
      take(12, 0), take(13, 0), take(14, 0),
      take(24, 0), take(25, 0), take(26, 0),
    ]);
    // Seat 1 can Chow 3m-4m + 5m
    const h1 = sortTiles([
      take(2, 0), take(3, 0),
      take(9, 0), take(10, 0), take(11, 0),
      take(18, 0), take(19, 0), take(20, 0),
      take(27, 0), take(28, 0), take(29, 0), take(30, 0), take(32, 0),
    ]);
    // Seat 2 holds three 5m (can Pong AND Kong when wall > 0)
    const h2 = sortTiles([
      take(4, 1), take(4, 2), take(4, 3),
      take(9, 1), take(10, 1), take(11, 1),
      take(18, 1), take(19, 1), take(20, 1),
      take(27, 1), take(28, 1), take(29, 1), take(30, 1),
    ]);
    // Seat 3 can Win on 5m! (1m-2m-3m, 6m-7m-8m, 1p-2p-3p, 4s-5s-6s + wait on 5m? Use 3m-4m wait on 5m!)
    const h3 = sortTiles([
      take(2, 1), take(3, 1),
      take(5, 0), take(6, 0), take(7, 0),
      take(9, 2), take(10, 2), take(11, 2),
      take(21, 0), take(22, 0), take(23, 0),
      take(33, 0), take(33, 1),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const dead14 = rest.slice(rest.length - L.DEAD_WALL);
    const liveRest = rest.slice(0, rest.length - L.DEAD_WALL);

    // 1. At wall.length === 0: selfKong disallowed, and on discard ONLY Win is offered (no Chow/Pong/Kong)
    const lastWallGame: L.Game = {
      ...base,
      turn: 0,
      turnCount: 20,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: liveRest, drawn: discardTile },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: [],
      deadWall: dead14,
    };
    assertTileConservation(lastWallGame);
    expect(L.legalSelfKongs(lastWallGame, 0)).toEqual([]);
    expect(L.selfKong(lastWallGame, 'p1', lastWallGame.at, 31, 2000).refused).toBe(true);

    const lastDiscard = L.discard(lastWallGame, 'p1', lastWallGame.at, discardTile, 2000);
    expect(lastDiscard.refused).toBe(false);
    expect(lastDiscard.game.phase).toBe('claim');
    expect(lastDiscard.game.pending?.options.p2).toBeUndefined(); // Chow disallowed
    expect(lastDiscard.game.pending?.options.p3).toBeUndefined(); // Pong & Kong disallowed
    expect(lastDiscard.game.pending?.options.p4).toEqual({
      win: true,
      winFan: 2, // Concealed Hand + Last Tile Win
      kong: false,
      pong: false,
      chows: [],
    });

    // 2. Max 4 Kongs per hand (deadWall.length === DEAD_WALL - 4): 5th selfKong & claimed Kong disallowed, Pong still allowed
    const fourKongsDone: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: dead14.slice(0, 4), drawn: discardTile },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: liveRest,
      deadWall: dead14.slice(4), // 10 tiles left -> 4 kongs already drawn
    };
    assertTileConservation(fourKongsDone);
    expect(fourKongsDone.deadWall).toHaveLength(L.DEAD_WALL - 4);
    expect(L.legalSelfKongs(fourKongsDone, 0)).toEqual([]);
    expect(L.selfKong(fourKongsDone, 'p1', fourKongsDone.at, 31, 2000).refused).toBe(true);

    const afterFourKongsDiscard = L.discard(fourKongsDone, 'p1', fourKongsDone.at, discardTile, 2000);
    expect(afterFourKongsDiscard.game.phase).toBe('claim');
    expect(afterFourKongsDiscard.game.pending?.options.p3?.pong).toBe(true);
    expect(afterFourKongsDiscard.game.pending?.options.p3?.kong).toBe(false);
  });

  it('awards Earthly Hand (地糊) symmetrically to South, West, and North on uninterrupted first draw', () => {
    const base = makeStartedGame({ minFan: 0 });
    const winHand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(9, 0), tid(10, 0), tid(11, 0),
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(3, 0), tid(4, 0), tid(5, 0),
      tid(13, 0), tid(13, 1),
    ]);

    for (const seatIdx of [1, 2, 3]) {
      const g: L.Game = {
        ...base,
        dealer: 0,
        turn: seatIdx,
        turnCount: seatIdx, // 1=South, 2=West, 3=North on uninterrupted first draw
        seats: base.seats.map((s, i) =>
          i === seatIdx ? { ...s, hand: winHand, melds: [], discards: [], drawn: tid(13, 1) } : { ...s, melds: [] },
        ),
      };
      const score = L.checkSelfWin(g, seatIdx);
      expect(score.valid).toBe(true);
      if (score.valid) {
        expect(score.fan).toBe(13);
        expect(score.items.some((it) => it.hanzi === '地糊')).toBe(true);
      }

      // Once that seat has discarded, Earthly Hand no longer applies
      const afterDiscard: L.Game = {
        ...g,
        seats: g.seats.map((s, i) => (i === seatIdx ? { ...s, discards: [tid(30, 0)] } : s)),
      };
      const notEarthly = L.checkSelfWin(afterDiscard, seatIdx);
      expect(notEarthly.valid).toBe(true);
      if (notEarthly.valid) {
        expect(notEarthly.items.some((it) => it.hanzi === '地糊')).toBe(false);
      }
    }

    // Dealer on turnCount 4 is NOT Earthly Hand
    const dealerTurn4: L.Game = {
      ...base,
      dealer: 0,
      turn: 0,
      turnCount: 4,
      seats: base.seats.map((s, i) =>
        i === 0 ? { ...s, hand: winHand, melds: [], discards: [], drawn: tid(13, 1) } : { ...s, melds: [] },
      ),
    };
    const dealerScore = L.checkSelfWin(dealerTurn4, 0);
    expect(dealerScore.valid && dealerScore.items.some((it) => it.hanzi === '地糊')).toBe(false);
  });

  it('allows offline active player name rejoin mid-game while rejecting brand-new names', () => {
    const g = makeStartedGame();
    // p2 ('Kenji') goes offline and rejoins over plain HTTP with a new pid
    const online = new Set(['p1', 'p3', 'p4']);
    const reclaim = L.join(g, 'fresh-pid', 'kenji', online);
    expect(reclaim.error).toBeUndefined();
    if (reclaim.error === undefined) {
      expect(reclaim.pid).toBe('p2');
    }

    // Active online player's name cannot be reclaimed
    const taken = L.join(g, 'fresh-pid', 'Mei', online);
    expect(taken.error).toBe('That name is already in use.');

    // Brand-new player is rejected mid-game (even if a player was kicked leaving < 4 active)
    expect(L.join(g, 'stranger', 'Alex', online).error).toBe('Game already started.');
    const kicked = L.kick(g, 'p4', 2000);
    expect(L.join(kicked, 'stranger', 'Alex', new Set(['p1', 'p3'])).error).toBe('Game already started.');
  });

  it('checks kindOf/sortTiles consistency on dealt hands', () => {
    const g = makeStartedGame();
    for (const s of g.seats) {
      for (let i = 1; i < s.hand.length; i++) {
        expect(kindOf(s.hand[i])).toBeGreaterThanOrEqual(kindOf(s.hand[i - 1]));
      }
    }
  });

  it('returns null safely from audioContext() in Node without throwing', () => {
    expect(() => audioContext()).not.toThrow();
    expect(audioContext()).toBeNull();
  });

  it('emits chow, pong, kong, ckong (no tile), akong, robKong, win, tsumo, and draw events with monotonic IDs', () => {
    const base = makeStartedGame({ minFan: 0 });
    expect(base.events).toEqual([]);
    expect(base.nextEventId).toBe(1);

    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };

    // 1. Discard that nobody claims does NOT emit 'discard' into events (hand is NOT tenpai)
    const d0 = take(29, 0);
    const quietH0 = sortTiles([
      take(0, 0), take(2, 0), take(4, 0), take(6, 0), take(8, 0),
      take(9, 0), take(11, 0), take(13, 0), take(15, 0),
      take(18, 0), take(20, 0), take(22, 0), take(27, 0), d0,
    ]);
    const quietH1 = sortTiles([
      take(0, 1), take(2, 1), take(4, 1), take(6, 1), take(8, 1),
      take(9, 1), take(11, 1), take(13, 1), take(15, 1),
      take(18, 1), take(20, 1), take(22, 1), take(27, 1),
    ]);
    const quietH2 = sortTiles([
      take(0, 2), take(2, 2), take(4, 2), take(6, 2), take(8, 2),
      take(9, 2), take(11, 2), take(13, 2), take(15, 2),
      take(18, 2), take(20, 2), take(22, 2), take(27, 2),
    ]);
    const quietH3 = sortTiles([
      take(0, 3), take(2, 3), take(4, 3), take(6, 3), take(8, 3),
      take(9, 3), take(11, 3), take(13, 3), take(15, 3),
      take(18, 3), take(20, 3), take(22, 3), take(27, 3),
    ]);
    const quietRest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const quietGame: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: quietH0, melds: [], discards: [], drawn: d0, tenpai: false },
        { pid: 'p2', hand: quietH1, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p3', hand: quietH2, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p4', hand: quietH3, melds: [], discards: [], drawn: null, tenpai: false },
      ],
      wall: quietRest.slice(0, quietRest.length - 14),
      deadWall: quietRest.slice(quietRest.length - 14),
    };
    const afterQuiet = L.discard(quietGame, 'p1', quietGame.at, d0, 2000).game;
    expect(afterQuiet.events).toEqual([]);
    expect(afterQuiet.lastAction?.kind).toBe('discard');

    // 2. Claim setup for chow, pong, kong, win (back-to-back with tenpai)
    used.clear();
    const discardTile = take(4, 0); // 5m
    const h0 = sortTiles([
      discardTile,
      take(0, 0), take(1, 0), take(2, 0),
      take(9, 0), take(10, 0), take(11, 0),
      take(18, 0), take(19, 0), take(20, 0),
      take(27, 0), take(28, 0), take(29, 0), take(30, 0),
    ]);
    // p2 can chow (3m-4m + 5m)
    const h1 = sortTiles([
      take(2, 1), take(3, 1),
      take(9, 1), take(10, 1), take(11, 1),
      take(18, 1), take(19, 1), take(20, 1),
      take(27, 1), take(28, 1), take(29, 1), take(30, 1), take(32, 0),
    ]);
    // p3 can pong AND kong (three 5m)
    const h2 = sortTiles([
      take(4, 1), take(4, 2), take(4, 3),
      take(9, 2), take(10, 2), take(11, 2),
      take(18, 2), take(19, 2), take(20, 2),
      take(27, 2), take(28, 2), take(29, 2), take(30, 2),
    ]);
    // p4 can win on 5m
    const h3 = sortTiles([
      take(2, 2), take(3, 2),
      take(5, 0), take(6, 0), take(7, 0),
      take(9, 3), take(10, 3), take(11, 3),
      take(21, 0), take(22, 0), take(23, 0),
      take(33, 0), take(33, 1),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const claimBase: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: [], drawn: discardTile, tenpai: false },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null, tenpai: false },
      ],
      wall: rest.slice(0, rest.length - 14),
      deadWall: rest.slice(rest.length - 14),
    };
    const claimWin = L.discard(claimBase, 'p1', claimBase.at, discardTile, 2000).game;

    const afterWin = L.claim(claimWin, 'p4', claimWin.at, 'win', 2100).game;
    expect(afterWin.events).toEqual([{ id: 1, kind: 'win', seat: 3, tile: discardTile }]);

    const pass4 = L.claim(claimWin, 'p4', claimWin.at, 'pass', 2100).game;
    const afterKong = L.claim(pass4, 'p3', pass4.at, 'kong', 2200).game;
    expect(afterKong.events).toEqual([{ id: 1, kind: 'kong', seat: 2, tile: discardTile }]);

    const afterPong = L.claim(pass4, 'p3', pass4.at, 'pong', 2200).game;
    expect(afterPong.events).toEqual([{ id: 1, kind: 'pong', seat: 2, tile: discardTile }]);

    const pass3 = L.claim(pass4, 'p3', pass4.at, 'pass', 2200).game;
    const afterChow = L.claim(pass3, 'p2', pass3.at, { t: 'chow', pair: claimWin.pending!.options.p2.chows[0] }, 2300).game;
    expect(afterChow.events).toEqual([{ id: 1, kind: 'chow', seat: 1, tile: discardTile }]);

    // 3. Concealed Kong (no tile), Added Kong (direct & after robKong pass), Robbing the Kong
    used.clear();
    const pong5m = { kind: 'pong' as const, tiles: [take(4, 0), take(4, 1), take(4, 2)], from: 2 };
    const kH0 = sortTiles([
      take(31, 0), take(31, 1), take(31, 2), take(31, 3),
      take(4, 3),
      take(0, 0), take(1, 0), take(2, 0),
      take(9, 0), take(10, 0), take(11, 0),
    ]);
    const kH1 = sortTiles([
      take(2, 1), take(3, 1),
      take(18, 0), take(19, 0), take(20, 0),
      take(21, 0), take(22, 0), take(23, 0),
      take(24, 0), take(25, 0), take(26, 0),
      take(12, 0), take(12, 1),
    ]);
    const kH2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(5, 0), take(6, 0), take(7, 0),
      take(13, 0), take(14, 0), take(15, 0), take(27, 0), take(28, 0), take(29, 0), take(30, 0),
    ]);
    const kH3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(5, 1), take(6, 1), take(7, 1),
      take(13, 1), take(14, 1), take(15, 1), take(27, 1), take(28, 1), take(29, 1), take(30, 1),
    ]);
    const kRest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const kongGame: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: kH0, melds: [pong5m], discards: [], drawn: tid(4, 3), tenpai: false },
        { pid: 'p2', hand: kH1, melds: [], discards: [], drawn: null, tenpai: true },
        { pid: 'p3', hand: kH2, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p4', hand: kH3, melds: [], discards: [], drawn: null, tenpai: false },
      ],
      wall: kRest.slice(0, kRest.length - 14),
      deadWall: kRest.slice(kRest.length - 14),
    };

    const ck = L.selfKong(kongGame, 'p1', kongGame.at, 31, 2000).game;
    expect(ck.events).toEqual([{ id: 1, kind: 'ckong', seat: 0 }]);
    expect('tile' in ck.events![0]).toBe(false);

    // Privacy: even if a ckong event somehow carries a tile in state, view() strips it
    const leakyState: L.Game = {
      ...ck,
      events: [{ id: 9, kind: 'ckong', seat: 0, tile: tid(31, 0) }],
    };
    const otherView = view(leakyState, 2000, 'p2');
    expect(otherView.events).toEqual([{ id: 9, kind: 'ckong', seat: 0 }]);
    expect('tile' in otherView.events![0]).toBe(false);
    const specView = view(leakyState, 2000, undefined, { spectator: true });
    expect(specView.events).toEqual([{ id: 9, kind: 'ckong', seat: 0 }]);
    expect('tile' in specView.events![0]).toBe(false);
    // And own view strips it too
    expect(view(leakyState, 2000, 'p1').events).toEqual([{ id: 9, kind: 'ckong', seat: 0 }]);

    // Added kong with robKong window -> robbed emits 'robKong'
    const akRob = L.selfKong(kongGame, 'p1', kongGame.at, 4, 2000).game;
    expect(akRob.events).toEqual([]); // not emitted until claim resolves
    const robbed = L.claim(akRob, 'p2', akRob.at, 'win', 2100).game;
    expect(robbed.events).toEqual([{ id: 1, kind: 'robKong', seat: 1, tile: tid(4, 3) }]);

    // Added kong with robKong window -> passed emits 'akong', keeps lastAction.kind === 'kong'
    const passed = L.claim(akRob, 'p2', akRob.at, 'pass', 2100).game;
    expect(passed.events).toEqual([{ id: 1, kind: 'akong', seat: 0, tile: tid(4, 3) }]);
    expect(passed.lastAction?.kind).toBe('kong');

    // Direct added kong (nobody can rob) emits 'akong'
    const noRobGame: L.Game = {
      ...kongGame,
      seats: kongGame.seats.map((s, i) => (i === 1 ? { ...s, hand: kH2.map((t) => t + 0), tenpai: false } : s)),
    };
    // Swap kH1's winning wait away using unique unused tiles
    const altH1 = kRest.slice(0, 13);
    const directAkGame: L.Game = {
      ...noRobGame,
      seats: kongGame.seats.map((s, i) => (i === 1 ? { ...s, hand: sortTiles(altH1), tenpai: false } : s)),
      wall: kRest.slice(13, kRest.length - 14),
    };
    const directAk = L.selfKong(directAkGame, 'p1', directAkGame.at, 4, 2000).game;
    expect(directAk.events).toEqual([{ id: 1, kind: 'akong', seat: 0, tile: tid(4, 3) }]);
    expect(directAk.lastAction?.kind).toBe('kong');

    // 4. Self-draw win emits 'tsumo'
    const tsumoHand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(3, 0), tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0), tid(11, 0),
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(13, 0), tid(13, 1),
    ]);
    const tsumoGame: L.Game = {
      ...base,
      turn: 0,
      seats: base.seats.map((s, i) =>
        i === 0 ? { ...s, hand: tsumoHand, melds: [], drawn: tid(13, 1) } : s,
      ),
    };
    const tsumoRes = L.selfWin(tsumoGame, 'p1', tsumoGame.at, 3000).game;
    expect(tsumoRes.events).toEqual([{ id: 1, kind: 'tsumo', seat: 0, tile: tid(13, 1) }]);

    // 5. Exhaustive draw emits 'draw'
    const drawGame: L.Game = { ...quietGame, wall: [] };
    const drawRes = L.discard(drawGame, 'p1', drawGame.at, d0, 4000).game;
    expect(drawRes.phase).toBe('handOver');
    expect(drawRes.events).toEqual([{ id: 1, kind: 'draw', seat: 0 }]);
  });

  it('tracks public SeatView.tenpai transitions, preserves back-to-back events, and caps ring buffer at MAX_EVENTS', () => {
    const base = makeStartedGame({ minFan: 0 });
    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };

    // Seat 0 holds a 13-tile tenpai hand (waiting on 5m via 3m-4m) + a spare West Wind (29) to discard
    const spareTile = take(29, 0);
    const keepForBreak = take(2, 0); // discarding 2m breaks the wait
    const h0 = sortTiles([
      spareTile,
      keepForBreak, take(3, 0),
      take(5, 0), take(6, 0), take(7, 0),
      take(9, 0), take(10, 0), take(11, 0),
      take(21, 0), take(22, 0), take(23, 0),
      take(33, 0), take(33, 1),
    ]);
    // Seat 1 holds two West Winds (29) so p1's discard triggers a claim window!
    const h1 = sortTiles([
      take(29, 1), take(29, 2),
      take(9, 1), take(10, 1), take(11, 1),
      take(18, 1), take(19, 1), take(20, 1),
      take(27, 1), take(28, 1), take(30, 1), take(31, 1), take(32, 1),
    ]);
    const h2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(5, 2), take(6, 2), take(7, 2),
      take(13, 2), take(14, 2), take(15, 2), take(27, 2), take(28, 2), take(30, 2), take(31, 2),
    ]);
    const h3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(5, 3), take(6, 3), take(7, 3),
      take(13, 3), take(14, 3), take(15, 3), take(27, 3), take(28, 3), take(30, 3), take(31, 3),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const g0: L.Game = {
      ...base,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: [], drawn: spareTile, tenpai: false },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null, tenpai: false },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null, tenpai: false },
      ],
      wall: rest.slice(0, rest.length - 14),
      deadWall: rest.slice(rest.length - 14),
    };

    // 1. Discarding spareTile puts p1 into tenpai AND opens p2's pong claim window
    const afterEnterTenpai = L.discard(g0, 'p1', g0.at, spareTile, 2000).game;
    expect(afterEnterTenpai.seats[0].tenpai).toBe(true);
    expect(afterEnterTenpai.events).toEqual([{ id: 1, kind: 'tenpai', seat: 0 }]);

    // Opponent & spectator views publicly expose SeatView.tenpai
    expect(view(afterEnterTenpai, 2000, 'p2').seats[0].tenpai).toBe(true);
    expect(view(afterEnterTenpai, 2000, undefined, { spectator: true }).seats[0].tenpai).toBe(true);

    // 2. p2 calls pong -> BOTH 'tenpai' and 'pong' are preserved back-to-back in view().events!
    const afterPong = L.claim(afterEnterTenpai, 'p2', afterEnterTenpai.at, 'pong', 2100).game;
    expect(view(afterPong, 2100, 'p3').events).toEqual([
      { id: 1, kind: 'tenpai', seat: 0 },
      { id: 2, kind: 'pong', seat: 1, tile: spareTile },
    ]);

    // 3. Staying tenpai does NOT emit a duplicate 'tenpai' event
    const redrawn = take(32, 0);
    const stayTenpaiGame: L.Game = {
      ...afterEnterTenpai,
      phase: 'discard',
      turn: 0,
      pending: null,
      seats: afterEnterTenpai.seats.map((s, i) =>
        i === 0 ? { ...s, hand: sortTiles([...s.hand, redrawn]), drawn: redrawn } : s,
      ),
      wall: afterEnterTenpai.wall.filter((t) => t !== redrawn),
    };
    const stillTenpai = L.discard(stayTenpaiGame, 'p1', stayTenpaiGame.at, redrawn, 2200).game;
    expect(stillTenpai.seats[0].tenpai).toBe(true);
    expect(stillTenpai.events).toEqual([{ id: 1, kind: 'tenpai', seat: 0 }]);

    // 4. Leaving tenpai clears SeatState.tenpai / SeatView.tenpai
    const breakGame: L.Game = {
      ...stayTenpaiGame,
      seats: stayTenpaiGame.seats.map((s, i) => (i === 0 ? { ...s, tenpai: true } : s)),
    };
    const leftTenpai = L.discard(breakGame, 'p1', breakGame.at, keepForBreak, 2300).game;
    expect(leftTenpai.seats[0].tenpai).toBe(false);
    expect(view(leftTenpai, 2300, 'p2').seats[0].tenpai).toBe(false);

    // 5. Ring buffer caps at MAX_EVENTS (6) with strictly monotonic IDs
    let cur: L.Game = {
      ...g0,
      events: [
        { id: 1, kind: 'pong', seat: 1, tile: tid(0, 0) },
        { id: 2, kind: 'chow', seat: 2, tile: tid(1, 0) },
        { id: 3, kind: 'kong', seat: 3, tile: tid(2, 0) },
        { id: 4, kind: 'ckong', seat: 0 },
        { id: 5, kind: 'akong', seat: 1, tile: tid(3, 0) },
      ],
      nextEventId: 6,
    };
    cur = L.discard(cur, 'p1', cur.at, spareTile, 3000).game; // id 6: tenpai
    expect(cur.events).toHaveLength(L.MAX_EVENTS);
    expect(cur.events?.map((e) => e.id)).toEqual([1, 2, 3, 4, 5, 6]);
    cur = L.claim(cur, 'p2', cur.at, 'pong', 3100).game; // id 7: pong -> drops id 1
    expect(cur.events).toHaveLength(L.MAX_EVENTS);
    expect(cur.events?.map((e) => e.id)).toEqual([2, 3, 4, 5, 6, 7]);
    expect(cur.nextEventId).toBe(8);
  });

  it('keeps V99 saved games without events, nextEventId, or seat.tenpai valid and playable', () => {
    const modern = makeStartedGame();
    const { events: _e, nextEventId: _n, ...rest } = modern;
    const legacy: L.Game = {
      ...rest,
      seats: modern.seats.map(({ tenpai: _t, ...seatRest }) => seatRest),
    };

    expect(validGame(legacy)).not.toBeNull();
    const v = view(legacy, 2000, 'p2');
    expect(v.events).toEqual([]);
    expect(v.seats.every((s) => s.tenpai === false)).toBe(true);

    const active = legacy.seats[legacy.turn];
    const next = L.discard(legacy, active.pid, legacy.at, active.hand[0], 2500);
    expect(next.refused).toBe(false);
    expect(view(next.game, 2500, 'p1').events).toBeDefined();
  });

  it('tracks pace, claimMsFor(), view().total, lastDiscard/discardSeq across 0-claim, claim, exhaustive draw, and nextHand', () => {
    expect(L.PACES).toEqual(['normal', 'fast']);
    expect(L.DEFAULT_SETTINGS.pace).toBe('normal');
    expect(L.claimMsFor({ pace: 'normal' })).toBe(10_000);
    expect(L.claimMsFor({ pace: 'fast' })).toBe(7_000);
    expect(L.claimMsFor({})).toBe(10_000);

    // newGame initializes discardSeq/lastDiscard and defaults pace
    const lobbyNoPace = L.newGame('g0', 'BCDF', {
      hands: 4,
      minFan: 0,
      turnMs: 25_000,
      labels: true,
      hints: true,
    });
    expect(lobbyNoPace.settings.pace).toBe('normal');
    expect(lobbyNoPace.discardSeq).toBe(0);
    expect(lobbyNoPace.lastDiscard).toBeNull();

    // Build deterministic 4-player game with a 0-claim discard (29) and a claimable discard (4)
    const used = new Set<TileId>();
    const take = (k: TileKind, c = 0) => {
      const t = tid(k, c);
      used.add(t);
      return t;
    };
    const d0 = take(29, 0); // nobody else holds 29 -> 0-claim
    const dClaim = take(4, 0); // p2 holds 4,1 & 4,2 -> claimable pong
    const h0 = sortTiles([
      take(0, 0), take(1, 0), take(2, 0), take(3, 0), dClaim, take(5, 0), take(6, 0),
      take(9, 0), take(10, 0), take(11, 0), take(18, 0), take(19, 0), take(20, 0), d0,
    ]);
    const h1 = sortTiles([
      take(4, 1), take(4, 2), take(2, 1), take(3, 1), take(5, 1), take(6, 1),
      take(9, 1), take(10, 1), take(11, 1), take(18, 1), take(19, 1), take(20, 1), take(27, 0),
    ]);
    const h2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(3, 2), take(5, 2), take(6, 2),
      take(9, 2), take(10, 2), take(11, 2), take(18, 2), take(19, 2), take(20, 2), take(27, 1),
    ]);
    const h3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(3, 3), take(5, 3), take(6, 3),
      take(9, 3), take(10, 3), take(11, 3), take(18, 3), take(19, 3), take(20, 3), take(27, 2),
    ]);
    const rest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));

    const baseNormal = makeStartedGame({ pace: 'normal', minFan: 0 });
    const gNormal: L.Game = {
      ...baseNormal,
      turn: 0,
      seats: [
        { pid: 'p1', hand: h0, melds: [], discards: [], drawn: d0 },
        { pid: 'p2', hand: h1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: h2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: h3, melds: [], discards: [], drawn: null },
      ],
      wall: rest.slice(0, rest.length - L.DEAD_WALL),
      deadWall: rest.slice(rest.length - L.DEAD_WALL),
    };
    expect(gNormal.discardSeq).toBe(0);
    expect(gNormal.lastDiscard).toBeNull();
    expect(view(gNormal, 1000, 'p1').lastDiscard).toBeNull();

    // 1. 0-claim discard updates discardSeq and lastDiscard
    const afterQuiet = L.discard(gNormal, 'p1', gNormal.at, d0, 2000).game;
    expect(afterQuiet.phase).toBe('discard');
    expect(afterQuiet.discardSeq).toBe(1);
    expect(afterQuiet.lastDiscard).toEqual({ seq: 1, seat: 0, tile: d0 });
    expect(view(afterQuiet, 2000, 'p2').lastDiscard).toEqual({ seq: 1, seat: 0, tile: d0 });

    // 2. Claim discard uses claimMsFor('normal') = 10_000 and sets lastDiscard
    const claimNormal = L.discard({ ...gNormal, discardSeq: 1 }, 'p1', gNormal.at, dClaim, 3000).game;
    expect(claimNormal.phase).toBe('claim');
    expect(claimNormal.pending?.deadline).toBe(13_000);
    expect(view(claimNormal, 3000, 'p2').total).toBe(10_000);
    expect(claimNormal.discardSeq).toBe(2);
    expect(claimNormal.lastDiscard).toEqual({ seq: 2, seat: 0, tile: dClaim });

    // 3. Fast pace uses claimMsFor('fast') = 7_000
    const gFast: L.Game = { ...gNormal, settings: { ...gNormal.settings, pace: 'fast' } };
    const claimFast = L.discard(gFast, 'p1', gFast.at, dClaim, 3000).game;
    expect(claimFast.phase).toBe('claim');
    expect(claimFast.pending?.deadline).toBe(10_000);
    expect(view(claimFast, 3000, 'p2').total).toBe(7_000);

    // 4. Exhaustive draw overwrites lastAction to 'draw' while lastDiscard survives!
    const drawGame: L.Game = { ...gNormal, wall: [] };
    const afterDraw = L.discard(drawGame, 'p1', drawGame.at, d0, 4000).game;
    expect(afterDraw.phase).toBe('handOver');
    expect(afterDraw.lastAction?.kind).toBe('draw');
    expect(afterDraw.discardSeq).toBe(1);
    expect(afterDraw.lastDiscard).toEqual({ seq: 1, seat: 0, tile: d0 });
    expect(view(afterDraw, 4000, 'p1').lastDiscard).toEqual({ seq: 1, seat: 0, tile: d0 });

    // 5. nextHand resets discardSeq and lastDiscard to 0 / null
    const afterNext = L.nextHand(afterDraw, 16_000, seeded(55));
    expect(afterNext.phase).toBe('discard');
    expect(afterNext.discardSeq).toBe(0);
    expect(afterNext.lastDiscard).toBeNull();
    expect(view(afterNext, 16_000, 'p1').lastDiscard).toBeNull();

    // 6. Rob-the-Kong claim window respects pace
    used.clear();
    const pong5m = { kind: 'pong' as const, tiles: [take(4, 0), take(4, 1), take(4, 2)], from: 2 };
    const rkH0 = sortTiles([
      take(4, 3), take(0, 0), take(1, 0), take(2, 0), take(9, 0), take(10, 0), take(11, 0),
      take(27, 0), take(28, 0), take(29, 0), take(30, 0),
    ]);
    const rkH1 = sortTiles([
      take(2, 1), take(3, 1), take(18, 0), take(19, 0), take(20, 0), take(21, 0), take(22, 0),
      take(23, 0), take(24, 0), take(25, 0), take(26, 0), take(12, 0), take(12, 1),
    ]);
    const rkH2 = sortTiles([
      take(0, 2), take(1, 2), take(2, 2), take(5, 0), take(6, 0), take(7, 0),
      take(13, 0), take(14, 0), take(15, 0), take(27, 1), take(28, 1), take(29, 1), take(30, 1),
    ]);
    const rkH3 = sortTiles([
      take(0, 3), take(1, 3), take(2, 3), take(5, 1), take(6, 1), take(7, 1),
      take(13, 1), take(14, 1), take(15, 1), take(27, 2), take(28, 2), take(29, 2), take(30, 2),
    ]);
    const rkRest = Array.from({ length: 136 }, (_, i) => i).filter((t) => !used.has(t));
    const rkBase: L.Game = {
      ...baseNormal,
      turn: 0,
      seats: [
        { pid: 'p1', hand: rkH0, melds: [pong5m], discards: [], drawn: tid(4, 3) },
        { pid: 'p2', hand: rkH1, melds: [], discards: [], drawn: null },
        { pid: 'p3', hand: rkH2, melds: [], discards: [], drawn: null },
        { pid: 'p4', hand: rkH3, melds: [], discards: [], drawn: null },
      ],
      wall: rkRest.slice(0, rkRest.length - L.DEAD_WALL),
      deadWall: rkRest.slice(rkRest.length - L.DEAD_WALL),
    };
    const rkNormal = L.selfKong(rkBase, 'p1', rkBase.at, 4, 5000).game;
    expect(rkNormal.pending?.deadline).toBe(15_000);
    const rkFast = L.selfKong({ ...rkBase, settings: { ...rkBase.settings, pace: 'fast' } }, 'p1', rkBase.at, 4, 5000).game;
    expect(rkFast.pending?.deadline).toBe(12_000);
  });

  it('defaults missing pace on V100 saved games and rejects invalid pace, discardSeq, and lastDiscard', () => {
    const modern = makeStartedGame({ pace: 'fast' });
    const { pace: _p, ...legacySettings } = modern.settings;
    const { discardSeq: _ds, lastDiscard: _ld, ...legacyRest } = modern;
    const legacyActive = { ...legacyRest, settings: legacySettings };

    const loadedActive = validGame(legacyActive);
    expect(loadedActive).not.toBeNull();
    expect(loadedActive?.settings.pace).toBe('normal');

    const lobby = L.newGame('g0', 'BCDF', L.DEFAULT_SETTINGS);
    const { pace: _lp, ...legacyLobbySettings } = lobby.settings;
    const loadedLobby = validGame({ ...lobby, settings: legacyLobbySettings });
    expect(loadedLobby).not.toBeNull();
    expect(loadedLobby?.settings.pace).toBe('normal');

    // Valid discardSeq & lastDiscard preserved
    const withDiscard = { ...modern, discardSeq: 3, lastDiscard: { seq: 3, seat: 1, tile: 12 } };
    const loadedWithDiscard = validGame(withDiscard);
    expect(loadedWithDiscard?.discardSeq).toBe(3);
    expect(loadedWithDiscard?.lastDiscard).toEqual({ seq: 3, seat: 1, tile: 12 });
    expect(loadedWithDiscard?.settings.pace).toBe('fast');

    // Invalid values rejected
    expect(validGame({ ...modern, settings: { ...modern.settings, pace: 'turbo' } })).toBeNull();
    expect(validGame({ ...modern, discardSeq: -1 })).toBeNull();
    expect(validGame({ ...modern, discardSeq: 1.5 })).toBeNull();
    expect(validGame({ ...modern, lastDiscard: { seq: -1, seat: 0, tile: 0 } })).toBeNull();
    expect(validGame({ ...modern, lastDiscard: { seq: 1, seat: 4, tile: 0 } })).toBeNull();
    expect(validGame({ ...modern, lastDiscard: { seq: 1, seat: 0, tile: 136 } })).toBeNull();
    expect(validGame({ ...modern, lastDiscard: [] })).toBeNull();
  });

  it('clamps arbitrary hands and turn timers with clampHands and clampTurnSec', () => {
    expect(L.DEFAULT_SETTINGS.hands).toBe(4);
    expect(L.DEFAULT_SETTINGS.turnMs).toBe(30_000);

    expect(L.clampHands(1)).toBe(1);
    expect(L.clampHands(12)).toBe(12);
    expect(L.clampHands(99)).toBe(99);
    expect(L.clampHands(0)).toBe(1);
    expect(L.clampHands(-5)).toBe(1);
    expect(L.clampHands(250)).toBe(99);
    expect(L.clampHands(3.4)).toBe(3);
    expect(L.clampHands(3.6)).toBe(4);
    expect(L.clampHands(Number.NaN)).toBe(L.DEFAULT_SETTINGS.hands);
    expect(L.clampHands(Number.POSITIVE_INFINITY)).toBe(L.DEFAULT_SETTINGS.hands);
    expect(L.clampHands(Number.NEGATIVE_INFINITY)).toBe(L.DEFAULT_SETTINGS.hands);

    expect(L.clampTurnSec(0)).toBe(0);
    expect(L.clampTurnSec(-10)).toBe(0);
    expect(L.clampTurnSec(1)).toBe(5);
    expect(L.clampTurnSec(4)).toBe(5);
    expect(L.clampTurnSec(5)).toBe(5);
    expect(L.clampTurnSec(17)).toBe(17);
    expect(L.clampTurnSec(45)).toBe(45);
    expect(L.clampTurnSec(300)).toBe(300);
    expect(L.clampTurnSec(301)).toBe(300);
    expect(L.clampTurnSec(999)).toBe(300);
    expect(L.clampTurnSec(16.6)).toBe(17);
    expect(L.clampTurnSec(0.4)).toBe(0);
    expect(L.clampTurnSec(0.5)).toBe(5);
    expect(L.clampTurnSec(Number.NaN)).toBe(30);
    expect(L.clampTurnSec(Number.POSITIVE_INFINITY)).toBe(30);
  });

  it('plays arbitrary round counts and cycles roundWind and dealer cleanly past 16 rounds', () => {
    const playDraws = (hands: number, onHand?: (cur: L.Game, h: number) => void): L.Game => {
      let cur = makeStartedGame({ hands, turnMs: 30_000 }, 202 + hands);
      for (let h = 0; h < hands; h++) {
        onHand?.(cur, h);
        cur = { ...cur, wall: [] };
        const active = cur.seats[cur.turn];
        cur = L.discard(cur, active.pid, cur.at, active.hand[0], 50_000 + h * 1000).game;
        if (cur.phase === 'claim' && cur.pending) {
          for (const pid of Object.keys(cur.pending.options)) {
            if (cur.phase !== 'claim') break;
            cur = L.claim(cur, pid, cur.at, 'pass', 50_100 + h * 1000).game;
          }
        }
        expect(cur.phase).toBe('handOver');
        expect(cur.lastOutcome?.kind).toBe('draw');
        cur = L.nextHand(cur, 65_000 + h * 1000, seeded(300 + h));
      }
      return cur;
    };

    const g3 = playDraws(3);
    expect(g3.phase).toBe('over');
    expect(g3.history).toHaveLength(3);

    const winds: number[] = [];
    const dealers: number[] = [];
    const g18 = playDraws(18, (cur, h) => {
      expect(cur.handIndex).toBe(h);
      winds.push(cur.roundWind);
      dealers.push(cur.dealer);
    });
    expect(g18.phase).toBe('over');
    expect(g18.history).toHaveLength(18);
    expect(winds).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 0, 0]);
    expect(dealers).toEqual(Array.from({ length: 18 }, (_, h) => h % 4));
  });

  it('applies arbitrary turnMs deadlines (0 -> null, positive -> now + turnMs)', () => {
    const startNow = 1000;
    const g0 = makeStartedGame({ turnMs: 0 }, 77);
    expect(g0.deadline).toBeNull();

    for (const turnMs of [15_000, 17_000, 45_000]) {
      const g = makeStartedGame({ turnMs }, 77);
      expect(g.deadline).toBe(startNow + turnMs);
    }
  });

  it('clamps persisted settings cleanly in loadSettings()', () => {
    const store = new Map<string, string>();
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
      },
    });
    try {
      const readWith = (raw: Record<string, unknown>) => {
        store.set('hr:mahjong:settings', JSON.stringify(raw));
        return loadSettings();
      };

      expect(readWith({ hands: 12, turnMs: 17_000 }).hands).toBe(12);
      expect(readWith({ hands: 250 }).hands).toBe(99);
      expect(readWith({ hands: 0 }).hands).toBe(1);
      expect(readWith({ turnMs: 0 }).turnMs).toBe(0);
      expect(readWith({ turnMs: 3_000 }).turnMs).toBe(5_000);
      expect(readWith({ turnMs: 17_000 }).turnMs).toBe(17_000);
      expect(readWith({ turnMs: 45_000 }).turnMs).toBe(45_000);
      expect(readWith({ turnMs: 999_000 }).turnMs).toBe(300_000);
      expect(readWith({ turnMs: -5_000 }).turnMs).toBe(0);
      expect(readWith({ hands: 'bad', turnMs: 'bad' })).toEqual(L.DEFAULT_SETTINGS);
    } finally {
      if (prev) {
        Object.defineProperty(globalThis, 'localStorage', prev);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});
