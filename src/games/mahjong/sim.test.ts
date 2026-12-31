import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import type { BotLevel } from '../../lib/room/botLevel.svelte';
import { mahjongBrain } from './bot';
import * as L from './logic';
import { readToHost } from './protocol';
import { validGame } from './store';
import { TOTAL_TILES, type TileId } from './tiles';
import { view } from './view';

function assertInvariants(g: L.Game, now: number): void {
  // 0. Every live game state must pass store.validGame
  expect(validGame(g)).not.toBeNull();

  // 1. Exact 136 unique tile IDs conserved (0..135)
  const all: TileId[] = [...g.wall, ...g.deadWall];
  for (const s of g.seats) {
    all.push(...s.hand, ...s.discards);
    for (const m of s.melds) all.push(...m.tiles);
  }
  if (g.pending) all.push(g.pending.tile);

  expect(all).toHaveLength(TOTAL_TILES);
  const uniq = new Set(all);
  expect(uniq.size).toBe(TOTAL_TILES);
  for (const t of uniq) {
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(TOTAL_TILES);
  }

  // 2. Hand + meld effective tile count invariants
  if (g.phase === 'discard') {
    for (let i = 0; i < L.SEAT_COUNT; i++) {
      const s = g.seats[i];
      const eff = s.hand.length + s.melds.length * 3;
      expect(eff).toBe(i === g.turn ? 14 : 13);
    }
  } else if (g.phase === 'claim') {
    for (let i = 0; i < L.SEAT_COUNT; i++) {
      const s = g.seats[i];
      const eff = s.hand.length + s.melds.length * 3;
      expect(eff).toBe(13);
    }
  }

  // 3. Zero-sum score conservation
  const totalScore = g.players.reduce((sum, p) => sum + p.score, 0);
  expect(totalScore).toBe(L.SEAT_COUNT * L.START_SCORE);

  // 4. Privacy invariant during active play
  if (g.phase === 'discard' || g.phase === 'claim') {
    const online = new Set(g.seats.map((s) => s.pid));
    for (let i = 0; i < L.SEAT_COUNT; i++) {
      const viewerPid = g.seats[i].pid;
      const v = view(g, now, viewerPid, { online });
      expect(v.myHand).toEqual(g.seats[i].hand);
      if (v.pending) expect('answered' in v.pending).toBe(false);
      for (let j = 0; j < L.SEAT_COUNT; j++) {
        expect(v.seats[j].revealedHand).toBeUndefined();
        if (j !== i) {
          for (const m of v.seats[j].melds) {
            if (m.kind === 'ckong') {
              expect(m.tiles).toEqual([-1, -1, -1, -1]);
            }
          }
          // Ensure none of seat j's concealed tiles leaked into viewer's myHand
          const otherConcealed = new Set(g.seats[j].hand);
          for (const t of v.myHand) expect(otherConcealed.has(t)).toBe(false);
        }
      }
    }

    // Spectator view leaks zero concealed tiles
    const sv = view(g, now, undefined, { spectator: true, spectators: 1, online });
    expect(sv.myHand).toEqual([]);
    expect(sv.claimOptions).toBeNull();
    expect(sv.tenpaiMap).toBeNull();
    expect(sv.waiting).toEqual([]);
    for (const s of sv.seats) {
      expect(s.revealedHand).toBeUndefined();
      for (const m of s.melds) {
        if (m.kind === 'ckong') expect(m.tiles).toEqual([-1, -1, -1, -1]);
      }
    }
  }
}

function runSimulatedHand(seed: number, minFan: L.MinFan, level: BotLevel): L.Game {
  const rng = seeded(seed);
  let g = L.newGame(`sim-${seed}`, 'SMJK', {
    ...L.DEFAULT_SETTINGS,
    hands: 1,
    minFan,
  });
  const online = new Set(['bot-a', 'bot-b', 'bot-c', 'bot-d']);
  for (const [pid, name] of [
    ['bot-a', '🤖 Ada'],
    ['bot-b', '🤖 Bix'],
    ['bot-c', '🤖 Cog'],
    ['bot-d', '🤖 Dot'],
  ] as const) {
    const j = L.join(g, pid, name, online);
    if (j.error !== undefined) throw new Error(j.error);
    g = j.game;
  }
  let now = 10_000;
  g = L.start(g, now, rng);

  const brains = g.seats.map((s, idx) => ({
    pid: s.pid,
    brain: mahjongBrain(),
    rand: seeded(seed * 97 + idx + 1),
    mem: {} as Record<string, unknown>,
  }));

  assertInvariants(g, now);

  let steps = 0;
  const MAX_STEPS = 400;

  while ((g.phase === 'discard' || g.phase === 'claim') && steps < MAX_STEPS) {
    steps++;
    now += 500;
    const prevAt = g.at;

    if (g.phase === 'discard') {
      const b = brains[g.turn];
      const v = view(g, now, b.pid, { online });
      const plan = b.brain.decide({ view: v, me: b.pid, left: v.left, rand: b.rand, mem: b.mem, level });
      expect(plan, `seed=${seed} step=${steps} discard plan`).not.toBeNull();
      const raw = plan!.act()[0];
      const msg = readToHost(raw);
      expect(msg, `seed=${seed} valid wire msg`).not.toBeNull();
      if (msg!.t === 'discard') {
        const res = L.discard(g, b.pid, msg!.at, msg!.tile, now);
        expect(res.refused).toBe(false);
        g = res.game;
      } else if (msg!.t === 'selfWin') {
        const res = L.selfWin(g, b.pid, msg!.at, now);
        expect(res.refused).toBe(false);
        g = res.game;
      } else if (msg!.t === 'selfKong') {
        const res = L.selfKong(g, b.pid, msg!.at, msg!.kind, now);
        expect(res.refused).toBe(false);
        g = res.game;
      }
    } else if (g.phase === 'claim' && g.pending) {
      const eligible = Object.keys(g.pending.options).filter((pid) => g.pending!.choices[pid] === undefined);
      expect(eligible.length).toBeGreaterThan(0);
      for (const pid of eligible) {
        if (g.phase !== 'claim' || !g.pending || g.pending.choices[pid] !== undefined) break;
        const b = brains.find((x) => x.pid === pid)!;
        const v = view(g, now, pid, { online });
        const plan = b.brain.decide({ view: v, me: pid, left: v.left, rand: b.rand, mem: b.mem, level });
        expect(plan, `seed=${seed} step=${steps} claim plan`).not.toBeNull();
        const msg = readToHost(plan!.act()[0]);
        expect(msg?.t).toBe('claim');
        if (msg?.t === 'claim') {
          const res = L.claim(g, pid, msg.at, msg.choice, now);
          expect(res.refused).toBe(false);
          g = res.game;
        }
      }
    }

    expect(g.at, `seed=${seed} progress`).toBeGreaterThan(prevAt);
    assertInvariants(g, now);
  }

  expect(steps).toBeLessThan(MAX_STEPS);
  expect(g.phase).toBe('handOver');
  expect(g.lastOutcome).not.toBeNull();
  if (g.lastOutcome?.kind === 'win') {
    expect(g.lastOutcome.score?.valid).toBe(true);
    expect(g.lastOutcome.score!.fan).toBeGreaterThanOrEqual(minFan);
  }

  // Advance to match over cleanly
  const over = L.nextHand(g, now + 1000, rng);
  expect(over.phase).toBe('over');
  return over;
}

describe('Hong Kong Mahjong 4-bot chaos simulation', () => {
  it('completes 12 seeded hands with minFan=0 (Hard bots) conserving all 136 tiles, scores & privacy', () => {
    let wins = 0;
    for (let i = 1; i <= 12; i++) {
      const end = runSimulatedHand(1000 + i, 0, 'hard');
      if (end.lastOutcome?.kind === 'win') wins++;
    }
    expect(wins).toBeGreaterThan(0);
  }, 15_000);

  it('completes 12 seeded hands with minFan=0 (Easy bots) conserving all 136 tiles, scores & privacy', () => {
    let wins = 0;
    for (let i = 1; i <= 12; i++) {
      const end = runSimulatedHand(2000 + i, 0, 'easy');
      if (end.lastOutcome?.kind === 'win') wins++;
    }
    expect(wins).toBeGreaterThan(0);
  }, 15_000);

  it('completes 12 seeded hands with minFan=3 (Hard bots) conserving all 136 tiles, scores & privacy', () => {
    for (let i = 1; i <= 12; i++) {
      runSimulatedHand(3000 + i, 3, 'hard');
    }
  }, 15_000);
});
