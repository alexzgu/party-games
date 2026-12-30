import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { decideRaidAction } from './bot';
import * as L from './logic';
import { readToHost } from './protocol';
import { CHARGE_MS, HEAL_CD_MS, SHIELD_CD_MS, STRIKE_CD_MS, STUNNED_MS } from './state';
import { phoneView } from './view';

const onlineOf = (...pids: string[]) => new Set(pids);

function makeParty(names: string[], boss: 'wyrm' | 'kraken' | 'titan' = 'wyrm', difficulty: 'normal' | 'heroic' = 'normal') {
  let g = L.newGame('g1', 'ABCD', { boss, difficulty });
  const pids: string[] = [];
  for (let i = 0; i < names.length; i++) {
    const pid = `p${i + 1}`;
    const res = L.join(g, pid, names[i], new Set(pids));
    expect(res.error).toBeUndefined();
    g = res.game!;
    pids.push(pid);
  }
  return { g, pids };
}

describe('Raid Night core logic', () => {
  it('scales boss HP cleanly by party size and difficulty', () => {
    const hp1 = L.bossMaxHp(1, 'normal');
    const hp4 = L.bossMaxHp(4, 'normal');
    const hp10 = L.bossMaxHp(10, 'normal');
    const hp4Heroic = L.bossMaxHp(4, 'heroic');

    expect(hp1).toBeGreaterThan(1000);
    expect(hp4).toBeGreaterThan(hp1 * 2.5);
    expect(hp10).toBeGreaterThan(hp4 * 2);
    expect(hp4Heroic).toBe(Math.round(hp4 * 1.25));
  });

  it('auto-balances roles on join and allows changing role in lobby', () => {
    const { g, pids } = makeParty(['Maya', 'Leo', 'Sam', 'Zoe']);
    expect(g.players.map((p) => p.role)).toEqual(['striker', 'tank', 'medic', 'striker']);

    const switched = L.setRole(g, pids[0], 'tank');
    const maya = switched.players.find((p) => p.pid === pids[0])!;
    expect(maya.role).toBe('tank');
    expect(maya.maxHp).toBe(135);
    expect(maya.hp).toBe(135);
  });

  it('transitions through all 3 boss phases at 65% and 30% HP', () => {
    expect(L.bossPhaseFor(1000, 1000)).toBe(1);
    expect(L.bossPhaseFor(660, 1000)).toBe(1);
    expect(L.bossPhaseFor(650, 1000)).toBe(2);
    expect(L.bossPhaseFor(310, 1000)).toBe(2);
    expect(L.bossPhaseFor(300, 1000)).toBe(3);
    expect(L.bossPhaseFor(1, 1000)).toBe(3);

    const { g: lobby, pids } = makeParty(['Maya']);
    let g = L.start(lobby, 1000);
    // Drop boss HP right above 65% threshold and strike across it.
    g = { ...g, boss: { ...g.boss!, hp: Math.floor(g.boss!.maxHp * 0.65) + 5 } };
    const hit2 = L.applyAction(g, pids[0], 'strike', 2000);
    expect(hit2.refused).toBe(false);
    expect(hit2.game.boss!.phase).toBe(2);
    expect(hit2.game.feed[0].text).toContain('Phase 2');

    // Drop across 30% into Phase 3 Enraged.
    const near3 = { ...hit2.game, boss: { ...hit2.game.boss!, hp: Math.floor(hit2.game.boss!.maxHp * 0.3) + 5 } };
    const hit3 = L.applyAction(near3, pids[0], 'strike', 2000 + STRIKE_CD_MS + 10);
    expect(hit3.game.boss!.phase).toBe(3);
    expect(hit3.game.feed[0].text).toContain('ENRAGED');
  });

  it('parries & stuns boss for 5s when >=50% party weight shields (Tank counts 2×)', () => {
    const { g: lobby, pids } = makeParty(['StrikerA', 'TankB', 'MedicC', 'StrikerD']);
    let g = L.start(lobby, 1000);
    // Advance skirmish -> charge
    g = L.tick(g, g.callout!.endsAt);
    expect(g.callout!.kind).toBe('charge');

    // Alive = 4 -> needed = 2. Tank alone counts as 2 -> parry ready!
    const tNow = g.callout!.startedAt + 500;
    const afterTankShield = L.applyAction(g, pids[1], 'shield', tNow);
    expect(afterTankShield.refused).toBe(false);
    const prog = L.parryProgress(afterTankShield.game, tNow + 100);
    expect(prog.power).toBe(2);
    expect(prog.needed).toBe(2);
    expect(prog.ready).toBe(true);

    // Resolve charge attack -> boss takes recoil, 0 party damage, enters 5s Stunned!
    const bossHpBefore = afterTankShield.game.boss!.hp;
    const resolved = L.tick(afterTankShield.game, afterTankShield.game.callout!.endsAt);
    expect(resolved.callout!.kind).toBe('stunned');
    expect(resolved.callout!.endsAt - resolved.callout!.startedAt).toBe(STUNNED_MS);
    expect(resolved.boss!.hp).toBeLessThan(bossHpBefore);
    expect(resolved.players.every((p) => p.hp === p.maxHp)).toBe(true);
    expect(resolved.players[1].parries).toBe(1);
    expect(resolved.feed[0].text).toContain('PARRIED');
  });

  it('deals heavy damage when charge is NOT parried, mitigated by personal shield', () => {
    const { g: lobby, pids } = makeParty(['StrikerA', 'TankB', 'MedicC', 'StrikerD']);
    let g = L.start(lobby, 1000);
    g = L.tick(g, g.callout!.endsAt);
    expect(g.callout!.kind).toBe('charge');

    // Only 1 Striker shields -> weight 1 < needed 2 -> not parried!
    const tNow = g.callout!.startedAt + 500;
    const afterShield = L.applyAction(g, pids[0], 'shield', tNow).game;
    expect(L.parryProgress(afterShield, tNow + 100).ready).toBe(false);

    const resolved = L.tick(afterShield, afterShield.callout!.endsAt);
    expect(resolved.callout!.kind).toBe('skirmish');
    const strikerA = resolved.players[0]; // shielded (60% reduction)
    const strikerD = resolved.players[3]; // unshielded
    expect(strikerA.hp).toBeGreaterThan(strikerD.hp);
    expect(strikerA.damageBlocked).toBeGreaterThan(0);
    expect(strikerD.hp).toBeLessThan(strikerD.maxHp);
  });

  it('applies 2.5× Striker / 2.0× Tank weak-spot multipliers and batched strike combo', () => {
    const { g: lobby, pids } = makeParty(['StrikerA', 'TankB']);
    let g = L.start(lobby, 1000);
    // Force weakspot callout.
    g = { ...g, callout: { ...g.callout!, kind: 'weakspot', label: 'STRIKE NOW!' } };

    const hp0 = g.boss!.hp;
    const s1 = L.applyAction(g, pids[0], 'strike', 2000, 1);
    // Striker: 22 * 2.5 = 55
    expect(hp0 - s1.game.boss!.hp).toBe(55);

    const hp1 = s1.game.boss!.hp;
    const t1 = L.applyAction(s1.game, pids[1], 'strike', 2000, 1);
    // Tank: 14 * 2.0 = 28
    expect(hp1 - t1.game.boss!.hp).toBe(28);

    // Cooldown enforced before STRIKE_CD_MS
    const tooSoon = L.applyAction(t1.game, pids[0], 'strike', 2000 + STRIKE_CD_MS - 10, 1);
    expect(tooSoon.refused).toBe(true);

    // Batched strike count=4 adds combo bonus
    const hp2 = t1.game.boss!.hp;
    const burst = L.applyAction(t1.game, pids[0], 'strike', 2000 + STRIKE_CD_MS + 10, 4);
    expect(burst.refused).toBe(false);
    expect(hp2 - burst.game.boss!.hp).toBeGreaterThan(55);
  });

  it('heals injured allies and lets Medic revive in 1 tap (2× faster than Striker)', () => {
    const { g: lobby, pids } = makeParty(['StrikerA', 'TankB', 'MedicC']);
    let g = L.start(lobby, 1000);

    // Down TankB and injure StrikerA
    g = {
      ...g,
      players: g.players.map((p) =>
        p.pid === pids[1] ? { ...p, hp: 0, revive: 0 } : p.pid === pids[0] ? { ...p, hp: 40 } : p,
      ),
    };

    // Downed TankB can cheer to boost revive bar, but cannot strike
    expect(L.applyAction(g, pids[1], 'strike', 2000).refused).toBe(true);
    const cheered = L.applyAction(g, pids[1], 'cheer', 2000);
    expect(cheered.refused).toBe(false);
    expect(cheered.game.players[1].revive).toBe(15);

    // StrikerA taps Heal/Revive -> +50 revive (now 65%, not yet revived)
    const strikerHelp = L.applyAction(cheered.game, pids[0], 'heal', 2100);
    expect(strikerHelp.game.players[1].hp).toBe(0);
    expect(strikerHelp.game.players[1].revive).toBe(65);

    // Reset TankB to 0% revive and have MedicC tap Heal/Revive -> instant 1-tap revive at 60% HP!
    const resetDown = {
      ...g,
      players: g.players.map((p) => (p.pid === pids[1] ? { ...p, hp: 0, revive: 0 } : p)),
    };
    const medicRevive = L.applyAction(resetDown, pids[2], 'heal', 2200);
    const revivedTank = medicRevive.game.players[1];
    expect(revivedTank.hp).toBe(Math.round(revivedTank.maxHp * 0.6));
    expect(revivedTank.revive).toBe(0);
    expect(medicRevive.game.players[2].revives).toBe(1);
    expect(medicRevive.game.feed[0].text).toContain('revived');

    // Cooldown enforced on Heal
    expect(L.applyAction(medicRevive.game, pids[2], 'heal', 2200 + HEAL_CD_MS - 10).refused).toBe(true);
  });

  it('triggers Victory when boss HP hits 0 and Defeat when all players are downed', () => {
    const { g: lobby, pids } = makeParty(['Maya', 'Leo']);
    let g = L.start(lobby, 1000);

    // Victory check
    const lowBoss = { ...g, boss: { ...g.boss!, hp: 10 } };
    const won = L.applyAction(lowBoss, pids[0], 'strike', 2000).game;
    expect(won.phase).toBe('over');
    expect(won.outcome).toBe('victory');
    expect(L.mvpAwards(won).some((a) => a.id === 'damage' && a.pid === pids[0])).toBe(true);

    // Defeat check: low HP party gets wiped by unparried charge
    let wipe = L.tick(g, g.callout!.endsAt); // skirmish -> charge
    wipe = { ...wipe, players: wipe.players.map((p) => ({ ...p, hp: 5 })) };
    const lost = L.tick(wipe, wipe.callout!.endsAt);
    expect(lost.phase).toBe('over');
    expect(lost.outcome).toBe('defeat');
  });

  it('validates protocol messages strictly', () => {
    expect(readToHost({ t: 'role', role: 'tank' })).toEqual({ t: 'role', role: 'tank' });
    expect(readToHost({ t: 'role', role: 'wizard' })).toBeNull();
    expect(readToHost({ t: 'act', act: 'strike', count: 99 })).toEqual({ t: 'act', act: 'strike', count: 4 });
    expect(readToHost({ t: 'act', act: 'strike', count: 0 })).toBeNull();
    expect(readToHost({ t: 'host', cmd: 'pause', at: 5 })).toEqual({ t: 'host', cmd: 'pause', at: 5 });
    expect(readToHost({ t: 'host', cmd: 'nuke' })).toBeNull();
  });

  it('differentiates Easy and Hard bot AI across callouts', () => {
    const { g: lobby, pids } = makeParty(['BotA', 'BotB', 'BotC']);
    let g = L.start(lobby, 1000);
    g = L.tick(g, g.callout!.endsAt); // charge callout
    expect(g.callout!.kind).toBe('charge');

    // Over 40 independent charge callouts, Hard shields almost always (>=85%), Easy misses often (<65%).
    let hardShields = 0;
    let easyShields = 0;
    for (let i = 0; i < 40; i++) {
      const chargeGame = { ...g, callout: { ...g.callout!, id: 100 + i } };
      const v = phoneView(chargeGame, chargeGame.callout!.startedAt + 100, pids[0], {
        spectator: false,
        spectators: 0,
        online: onlineOf(...pids),
      });
      const hp = decideRaidAction(v, 'hard', seeded(1000 + i), {});
      const ep = decideRaidAction(v, 'easy', seeded(2000 + i), {});
      if (hp?.act()[0] && (hp.act()[0] as { act?: string }).act === 'shield') hardShields++;
      if (ep?.act()[0] && (ep.act()[0] as { act?: string }).act === 'shield') easyShields++;
    }
    expect(hardShields).toBeGreaterThanOrEqual(34);
    expect(easyShields).toBeLessThan(hardShields);

    // During weakspot, Hard Striker uses multi-hit burst and reacts faster than Easy.
    const weakGame = { ...g, callout: { ...g.callout!, kind: 'weakspot' as const, endsAt: 10000 } };
    const weakView = phoneView(weakGame, 5000, pids[0], {
      spectator: false,
      spectators: 0,
      online: onlineOf(...pids),
    });
    const hardBurst = decideRaidAction(weakView, 'hard', seeded(7), {})!;
    const easyTap = decideRaidAction(weakView, 'easy', seeded(7), {})!;
    expect((hardBurst.act()[0] as { count?: number }).count).toBeGreaterThan(1);
    expect((easyTap.act()[0] as { count?: number }).count).toBe(1);
    expect(hardBurst.wait).toBeLessThan(easyTap.wait);

    // When an ally is downed, Hard Medic revives immediately.
    const downGame = {
      ...weakGame,
      players: weakGame.players.map((p, idx) => (idx === 0 ? { ...p, hp: 0, revive: 0 } : p)),
    };
    const medicView = phoneView(downGame, 5000, pids[2], {
      spectator: false,
      spectators: 0,
      online: onlineOf(...pids),
    });
    const revivePlan = decideRaidAction(medicView, 'hard', seeded(9), {})!;
    expect((revivePlan.act()[0] as { act?: string }).act).toBe('heal');

    // When self is downed, bot cheers for rescue.
    const selfDownView = phoneView(downGame, 5000, pids[0], {
      spectator: false,
      spectators: 0,
      online: onlineOf(...pids),
    });
    const cheerPlan = decideRaidAction(selfDownView, 'hard', seeded(9), {})!;
    expect((cheerPlan.act()[0] as { act?: string }).act).toBe('cheer');

    // Shield cooldown stays respected across pause/resume.
    const shielded = L.applyAction(g, pids[1], 'shield', g.callout!.startedAt + 200).game;
    const paused = L.pause(shielded, g.callout!.startedAt + 400);
    const resumed = L.resume(paused, g.callout!.startedAt + 2400);
    expect(resumed.players[1].shieldReadyAt).toBe(g.callout!.startedAt + 200 + SHIELD_CD_MS + 2000);
    expect(resumed.callout!.endsAt).toBe(g.callout!.startedAt + CHARGE_MS + 2000);
  });

  it('afterReload rebases stale callout and shield timestamps so handover/reload never causes an instant 0ms hit', () => {
    const { g: lobby, pids } = makeParty(['Maya', 'Leo']);
    let g = L.start(lobby, 1000, seeded(42));
    // Advance into a Charge Attack, shield p1, then simulate a 15-second host handover.
    const chargeAt = g.callout!.endsAt;
    g = L.tick(g, chargeAt);
    expect(g.callout?.kind).toBe('charge');
    g = L.applyAction(g, pids[0], 'shield', chargeAt + 200).game;

    const reloaded = L.afterReload(g, chargeAt + 15_000);
    expect(reloaded.paused).toBe(chargeAt + 15_000);
    expect(reloaded.callout!.endsAt - reloaded.paused!).toBeGreaterThanOrEqual(2000);
    expect(reloaded.players[0].shieldUntil).toBeGreaterThan(reloaded.paused!);

    // Resuming 1s later and ticking 200ms should NOT immediately detonate the charge attack.
    const resumed = L.resume(reloaded, chargeAt + 16_000);
    const ticked = L.tick(resumed, chargeAt + 16_200);
    expect(ticked.callout?.kind).toBe('charge');
    expect(ticked.players[0].hp).toBe(ticked.players[0].maxHp);
  });
});
