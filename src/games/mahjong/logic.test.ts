import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import * as L from './logic';
import { readToHost } from './protocol';
import { validGame } from './store';
import { TOTAL_TILES, kindOf, sortTiles, type TileId, type TileKind } from './tiles';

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
    expect(validGame({ ...g, settings: { ...g.settings, hands: 99 } })).toBeNull();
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
});
