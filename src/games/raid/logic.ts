import { nameKey, sameName } from '../../lib/room/names';
import { bossById, pickBoss, ROLE_IDS, roleById } from './bosses';
import {
  BLAST_MS,
  CHARGE_MS,
  CHEER_CD_MS,
  CHEER_REVIVE_BOOST,
  DEFAULT_SETTINGS,
  HEAL_CD_MS,
  MAX_BATCH_STRIKES,
  MAX_PLAYERS,
  MIN_PLAYERS,
  NAME_MAX,
  PHASE_2_RATIO,
  PHASE_3_RATIO,
  RECOVER_MS,
  SHIELD_CD_MS,
  SHIELD_DURATION_MS,
  SKIRMISH_MS,
  STRIKE_CD_MS,
  STUNNED_MS,
  WEAKSPOT_MS,
  type ActionKind,
  type BossPhase,
  type BossState,
  type Callout,
  type CalloutKind,
  type CombatEvent,
  type Difficulty,
  type Game,
  type MvpAward,
  type Player,
  type Role,
  type Settings,
} from './state';

const FEED_LIMIT = 12;

/** Repeating boss pattern: Charge (Parry/Shield) -> Weak Spot -> Blast (Heal/Revive). */
const PATTERN: readonly CalloutKind[] = ['charge', 'weakspot', 'blast'];

export function newGame(id: string, code: string, settings: Settings = DEFAULT_SETTINGS): Game {
  return {
    id,
    code,
    phase: 'lobby',
    at: 0,
    settings: { ...settings },
    players: [],
    kicked: [],
    left: [],
    boss: null,
    callout: null,
    startedAt: 0,
    endedAt: 0,
    pausedMs: 0,
    paused: null,
    outcome: null,
    feed: [],
    nextEventId: 1,
  };
}

/** Active players currently in the room (not kicked, not left). */
export const activePlayers = (g: Game): Player[] =>
  g.players.filter((p) => !g.kicked.includes(p.pid) && !g.left.includes(p.pid));

/** Players that the host may kick (never themselves). */
export const kickablePlayers = (g: Game, selfPid: string): Player[] =>
  activePlayers(g).filter((p) => p.pid !== selfPid);

export const isActive = (g: Game, pid: string): boolean =>
  g.players.some((p) => p.pid === pid) && !g.kicked.includes(pid) && !g.left.includes(pid);

export const canStart = (g: Game): boolean => g.phase === 'lobby' && activePlayers(g).length >= MIN_PLAYERS;

/** Picks the least-represented role so default party composition stays balanced. */
export function balancedRole(players: readonly Player[]): Role {
  const counts: Record<Role, number> = { striker: 0, tank: 0, medic: 0 };
  for (const p of players) counts[p.role]++;
  let best: Role = 'striker';
  for (const r of ROLE_IDS) {
    if (counts[r] < counts[best]) best = r;
  }
  return best;
}

function makePlayer(pid: string, name: string, color: number, role: Role): Player {
  const def = roleById(role);
  return {
    pid,
    name,
    color,
    role,
    hp: def.maxHp,
    maxHp: def.maxHp,
    revive: 0,
    strikeReadyAt: 0,
    shieldReadyAt: 0,
    shieldUntil: 0,
    healReadyAt: 0,
    cheerReadyAt: 0,
    damageDealt: 0,
    damageBlocked: 0,
    healingDone: 0,
    parries: 0,
    revives: 0,
    strikes: 0,
    heals: 0,
    cheers: 0,
  };
}

export type JoinResult = { game: Game; pid: string; error?: undefined } | { game?: undefined; pid?: undefined; error: string };

export function join(g: Game, pid: string, rawName: string, online: ReadonlySet<string>): JoinResult {
  if (g.kicked.includes(pid)) return { error: 'You were removed from this room.' };
  const name = rawName.trim().slice(0, NAME_MAX);
  if (!name) return { error: 'Enter a name to join.' };

  const existing = g.players.find((p) => p.pid === pid);
  if (existing) {
    // Reconnecting player (either still active or previously left).
    if (g.left.includes(pid)) {
      if (g.phase !== 'lobby' && activePlayers(g).length >= MAX_PLAYERS) {
        return { error: 'This room is full.' };
      }
      return {
        game: { ...g, left: g.left.filter((x) => x !== pid), at: g.at + 1 },
        pid,
      };
    }
    return { game: g, pid };
  }

  // Reclaim a disconnected seat by matching name.
  const active = activePlayers(g);
  const byName = sameName(active, name);
  if (byName) {
    if (!online.has(byName.pid)) {
      return { game: g, pid: byName.pid };
    }
    return { error: 'That name is already taken.' };
  }

  // Reclaim a left seat with the same name.
  const leftMatch = sameName(g.players.filter((p) => g.left.includes(p.pid)), name);
  if (leftMatch) {
    if (active.length >= MAX_PLAYERS) return { error: 'This room is full.' };
    return {
      game: { ...g, left: g.left.filter((x) => x !== leftMatch.pid), at: g.at + 1 },
      pid: leftMatch.pid,
    };
  }

  if (g.phase !== 'lobby') return { error: 'This raid is already underway.' };
  if (active.length >= MAX_PLAYERS) return { error: 'This room is full.' };

  // Never allow duplicate normalized name against active players.
  if (active.some((p) => nameKey(p.name) === nameKey(name))) {
    return { error: 'That name is already taken.' };
  }

  const role = balancedRole(active);
  const color = g.players.length;
  const next = makePlayer(pid, name, color, role);
  return {
    game: { ...g, players: [...g.players, next], at: g.at + 1 },
    pid,
  };
}

export function setRole(g: Game, pid: string, role: Role): Game {
  if (g.phase !== 'lobby' || !isActive(g, pid)) return g;
  const cur = g.players.find((p) => p.pid === pid);
  if (!cur || cur.role === role) return g;
  const def = roleById(role);
  return {
    ...g,
    at: g.at + 1,
    players: g.players.map((p) => (p.pid === pid ? { ...p, role, hp: def.maxHp, maxHp: def.maxHp } : p)),
  };
}

export function leave(g: Game, pid: string, now = Date.now()): Game {
  if (!isActive(g, pid)) return g;
  if (g.phase === 'lobby') {
    return { ...g, players: g.players.filter((p) => p.pid !== pid), at: g.at + 1 };
  }
  const next: Game = { ...g, left: [...g.left, pid], at: g.at + 1 };
  return checkOutcome(next, now);
}

export function kick(g: Game, pid: string, now = Date.now()): Game {
  if (!g.players.some((p) => p.pid === pid) || g.kicked.includes(pid)) return g;
  if (g.phase === 'lobby') {
    return { ...g, players: g.players.filter((p) => p.pid !== pid), kicked: [...g.kicked, pid], at: g.at + 1 };
  }
  const next: Game = {
    ...g,
    kicked: [...g.kicked, pid],
    left: g.left.filter((x) => x !== pid),
    at: g.at + 1,
  };
  return checkOutcome(next, now);
}

/** Scales boss HP cleanly by party size (1–10) and difficulty so battles last ~2–3 minutes. */
export function bossMaxHp(partySize: number, difficulty: Difficulty): number {
  const n = Math.max(1, Math.min(MAX_PLAYERS, partySize));
  const base = 400 + n * 1350;
  const mult = difficulty === 'heroic' ? 1.25 : 1;
  return Math.round(base * mult);
}

/** Phase 1: 100–65% HP, Phase 2: 65–30% HP, Phase 3: 30–0% HP Enraged. */
export function bossPhaseFor(hp: number, maxHp: number): BossPhase {
  if (maxHp <= 0) return 3;
  const ratio = hp / maxHp;
  if (ratio > PHASE_2_RATIO) return 1;
  if (ratio > PHASE_3_RATIO) return 2;
  return 3;
}

const phaseSpeed = (phase: BossPhase, difficulty: Difficulty): number => {
  const p = phase === 1 ? 1 : phase === 2 ? 0.88 : 0.78;
  const d = difficulty === 'heroic' ? 0.9 : 1;
  return p * d;
};

const phaseDmgMult = (phase: BossPhase, difficulty: Difficulty): number => {
  const p = phase === 1 ? 1 : phase === 2 ? 1.18 : 1.35;
  const d = difficulty === 'heroic' ? 1.25 : 1;
  return p * d;
};

function makeCallout(
  g: Game,
  boss: BossState,
  kind: CalloutKind,
  now: number,
  cycleIndex: number,
): Callout {
  const def = bossById(boss.id);
  const speed = phaseSpeed(boss.phase, g.settings.difficulty);
  const id = (g.callout?.id ?? 0) + 1;
  if (kind === 'skirmish') {
    const dur = Math.max(1500, Math.round(SKIRMISH_MS * speed));
    return { id, kind, label: 'ATTACK!', detail: `${def.name} circles the party`, startedAt: now, endsAt: now + dur, cycleIndex };
  }
  if (kind === 'charge') {
    const dur = Math.max(2800, Math.round(CHARGE_MS * speed));
    return { id, kind, label: 'SHIELD NOW!', detail: `${def.chargeName} incoming!`, startedAt: now, endsAt: now + dur, cycleIndex };
  }
  if (kind === 'stunned') {
    return { id, kind, label: 'STRIKE NOW!', detail: `${def.name} is STUNNED! 2× damage!`, startedAt: now, endsAt: now + STUNNED_MS, cycleIndex };
  }
  if (kind === 'weakspot') {
    const dur = Math.max(3600, Math.round(WEAKSPOT_MS * (boss.phase === 3 ? 0.88 : 1)));
    return { id, kind, label: 'STRIKE NOW!', detail: `${def.weakSpotName} exposed!`, startedAt: now, endsAt: now + dur, cycleIndex };
  }
  if (kind === 'blast') {
    const dur = Math.max(1600, Math.round(BLAST_MS * speed));
    return { id, kind, label: 'INCOMING BLAST!', detail: `${def.blastName} building!`, startedAt: now, endsAt: now + dur, cycleIndex };
  }
  const dur = Math.max(2600, Math.round(RECOVER_MS * (boss.phase === 3 ? 0.9 : 1)));
  return { id, kind: 'recover', label: 'HEAL & REVIVE!', detail: 'Patch up & rescue fallen allies!', startedAt: now, endsAt: now + dur, cycleIndex };
}

function pushEvent(g: Game, at: number, tone: CombatEvent['tone'], text: string): { feed: CombatEvent[]; nextEventId: number } {
  const ev: CombatEvent = { id: g.nextEventId, at, tone, text };
  return { feed: [ev, ...g.feed].slice(0, FEED_LIMIT), nextEventId: g.nextEventId + 1 };
}

export function start(g: Game, now: number, rand: () => number = Math.random): Game {
  if (!canStart(g)) return g;
  const active = activePlayers(g);
  const bossId = pickBoss(g.settings.boss, rand);
  const maxHp = bossMaxHp(active.length, g.settings.difficulty);
  const boss: BossState = { id: bossId, hp: maxHp, maxHp, phase: 1, lastHitAt: 0, hitCount: 0 };
  const resetPlayers = g.players.map((p) => {
    const def = roleById(p.role);
    return {
      ...p,
      hp: def.maxHp,
      maxHp: def.maxHp,
      revive: 0,
      strikeReadyAt: 0,
      shieldReadyAt: 0,
      shieldUntil: 0,
      healReadyAt: 0,
      cheerReadyAt: 0,
      damageDealt: 0,
      damageBlocked: 0,
      healingDone: 0,
      parries: 0,
      revives: 0,
      strikes: 0,
      heals: 0,
      cheers: 0,
    };
  });
  const callout = makeCallout(g, boss, 'skirmish', now, 0);
  const def = bossById(bossId);
  const ev: CombatEvent = { id: 1, at: now, tone: 'info', text: `${def.emoji} ${def.name} enters the arena!` };
  return {
    ...g,
    phase: 'battle',
    at: g.at + 1,
    players: resetPlayers,
    boss,
    callout,
    startedAt: now,
    endedAt: 0,
    pausedMs: 0,
    paused: null,
    outcome: null,
    feed: [ev],
    nextEventId: 2,
    recorded: false,
  };
}

export interface ParryStatus {
  power: number;
  needed: number;
  ready: boolean;
  shieldedPids: string[];
}

/** Computes how much of the alive party is shielded toward the >=50% Parry threshold (Tanks count 2×). */
export function parryProgress(g: Game, now: number): ParryStatus {
  const alive = activePlayers(g).filter((p) => p.hp > 0);
  const needed = Math.max(1, Math.ceil(alive.length * 0.5));
  let power = 0;
  const shieldedPids: string[] = [];
  for (const p of alive) {
    if (p.shieldUntil > now) {
      power += roleById(p.role).parryWeight;
      shieldedPids.push(p.pid);
    }
  }
  return { power, needed, ready: alive.length > 0 && power >= needed, shieldedPids };
}

/** Applies a player action (strike with optional batch count 1..4, shield, heal/revive, or downed cheer). */
export function applyAction(
  g: Game,
  pid: string,
  action: ActionKind,
  now: number,
  count = 1,
): { game: Game; refused: boolean } {
  if (g.phase !== 'battle' || g.paused !== null || !g.boss || !g.callout) return { game: g, refused: true };
  if (!isActive(g, pid)) return { game: g, refused: true };
  const idx = g.players.findIndex((p) => p.pid === pid);
  if (idx < 0) return { game: g, refused: true };
  const p = g.players[idx];
  const role = roleById(p.role);

  if (action === 'cheer') {
    if (p.hp > 0 || now < p.cheerReadyAt) return { game: g, refused: true };
    const nextRevive = Math.min(95, p.revive + CHEER_REVIVE_BOOST);
    const players = g.players.map((x) =>
      x.pid === pid ? { ...x, revive: nextRevive, cheerReadyAt: now + CHEER_CD_MS, cheers: x.cheers + 1 } : x,
    );
    const log = p.cheers % 2 === 0
      ? pushEvent(g, now, 'warn', `📣 ${p.name} calls for a revive!`)
      : { feed: g.feed, nextEventId: g.nextEventId };
    return { game: { ...g, players, ...log, at: g.at + 1 }, refused: false };
  }

  // Downed players can only cheer.
  if (p.hp <= 0) return { game: g, refused: true };

  if (action === 'strike') {
    if (now < p.strikeReadyAt) return { game: g, refused: true };
    const hits = Math.max(1, Math.min(MAX_BATCH_STRIKES, Math.floor(count)));
    const exposed = g.callout.kind === 'weakspot' || g.callout.kind === 'stunned';
    const mult = exposed ? role.weakSpotMult : 1;
    // Rapid batched taps add a punchy combo bonus without allowing unbounded DPS exploits.
    const comboMult = 1 + (hits - 1) * 0.25;
    const dmg = Math.max(1, Math.round(role.strikeDmg * mult * comboMult));
    const newHp = Math.max(0, g.boss.hp - dmg);
    const nextPhase = bossPhaseFor(newHp, g.boss.maxHp);
    const prevPhase = g.boss.phase;

    const boss: BossState = {
      ...g.boss,
      hp: newHp,
      phase: nextPhase,
      lastHitAt: now,
      hitCount: g.boss.hitCount + 1,
    };
    const players = g.players.map((x) =>
      x.pid === pid
        ? {
            ...x,
            strikeReadyAt: now + STRIKE_CD_MS,
            damageDealt: x.damageDealt + dmg,
            strikes: x.strikes + 1,
          }
        : x,
    );

    let feed = g.feed;
    let nextEventId = g.nextEventId;
    if (newHp > 0 && nextPhase > prevPhase) {
      const msg =
        nextPhase === 2
          ? `⚡ Phase 2! ${bossById(boss.id).name} powers up!`
          : `🔥 ENRAGED! ${bossById(boss.id).name} enters Phase 3!`;
      const res = pushEvent({ ...g, feed, nextEventId }, now, 'warn', msg);
      feed = res.feed;
      nextEventId = res.nextEventId;
    }

    const updated = checkOutcome({ ...g, players, boss, feed, nextEventId, at: g.at + 1 }, now);
    return { game: updated, refused: false };
  }

  if (action === 'shield') {
    if (now < p.shieldReadyAt) return { game: g, refused: true };
    const duration = g.callout.kind === 'charge'
      ? Math.max(SHIELD_DURATION_MS, g.callout.endsAt - now + 400)
      : SHIELD_DURATION_MS;
    const players = g.players.map((x) =>
      x.pid === pid
        ? { ...x, shieldReadyAt: now + SHIELD_CD_MS, shieldUntil: now + duration }
        : x,
    );
    return { game: { ...g, players, at: g.at + 1 }, refused: false };
  }

  if (action === 'heal') {
    if (now < p.healReadyAt) return { game: g, refused: true };
    const active = activePlayers(g);
    const downed = active
      .filter((x) => x.hp <= 0)
      .sort((a, b) => b.revive - a.revive);

    let totalHealed = 0;
    let revivedName = '';
    let revivesGain = 0;
    let helpedName = '';

    const targetDowned = downed[0] ?? null;

    // Also find most injured alive player for bonus heal.
    const alive = active.filter((x) => x.hp > 0);
    const mostInjured = [...alive].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] ?? null;

    const partyAmt = targetDowned ? Math.round(role.partyHeal * 0.5) : role.partyHeal;

    const players = g.players.map((x) => {
      if (g.kicked.includes(x.pid) || g.left.includes(x.pid)) return x;
      let next = x;
      if (targetDowned && x.pid === targetDowned.pid) {
        const nextRev = x.revive + role.revivePower;
        if (nextRev >= 100) {
          const restored = Math.max(1, Math.round(x.maxHp * role.reviveHpPct));
          totalHealed += restored;
          revivedName = x.name;
          revivesGain = 1;
          next = { ...next, hp: restored, revive: 0 };
        } else {
          helpedName = x.name;
          next = { ...next, revive: nextRev };
        }
      } else if (x.hp > 0) {
        const bonus = !targetDowned && mostInjured && x.pid === mostInjured.pid ? role.bonusHeal : 0;
        const gain = Math.min(x.maxHp - x.hp, partyAmt + bonus);
        if (gain > 0) {
          totalHealed += gain;
          next = { ...next, hp: x.hp + gain };
        }
      }
      if (x.pid === pid) {
        next = {
          ...next,
          healReadyAt: now + HEAL_CD_MS,
          heals: next.heals + 1,
        };
      }
      return next;
    }).map((x) =>
      x.pid === pid
        ? { ...x, healingDone: x.healingDone + totalHealed, revives: x.revives + revivesGain }
        : x,
    );

    let feed = g.feed;
    let nextEventId = g.nextEventId;
    if (revivedName) {
      const res = pushEvent(g, now, 'good', `💚 ${p.name} revived ${revivedName}!`);
      feed = res.feed;
      nextEventId = res.nextEventId;
    } else if (helpedName) {
      const res = pushEvent(g, now, 'info', `💚 ${p.name} is reviving ${helpedName}!`);
      feed = res.feed;
      nextEventId = res.nextEventId;
    } else if (totalHealed >= 25) {
      const res = pushEvent(g, now, 'good', `💚 ${p.name} healed the party (+${totalHealed} HP)!`);
      feed = res.feed;
      nextEventId = res.nextEventId;
    }

    return { game: { ...g, players, feed, nextEventId, at: g.at + 1 }, refused: false };
  }

  return { game: g, refused: true };
}

function resolveChargeAttack(g: Game, now: number): Game {
  if (!g.boss || !g.callout) return g;
  const def = bossById(g.boss.id);
  const status = parryProgress(g, now);

  if (status.ready) {
    // PARRIED & STUNNED!
    const recoil = Math.max(10, Math.round(g.boss.maxHp * 0.02));
    const newHp = Math.max(0, g.boss.hp - recoil);
    const boss: BossState = {
      ...g.boss,
      hp: newHp,
      phase: bossPhaseFor(newHp, g.boss.maxHp),
      lastHitAt: now,
      hitCount: g.boss.hitCount + 1,
    };
    const shieldedSet = new Set(status.shieldedPids);
    const rawDamage = Math.round(36 * phaseDmgMult(g.boss.phase, g.settings.difficulty));
    const players = g.players.map((p) => {
      if (!shieldedSet.has(p.pid)) return p;
      return {
        ...p,
        shieldUntil: 0,
        parries: p.parries + 1,
        damageBlocked: p.damageBlocked + rawDamage,
      };
    });
    const nextCallout = makeCallout(g, boss, 'stunned', now, g.callout.cycleIndex);
    const log = pushEvent(g, now, 'good', `🛡️ PARRIED! ${def.name} is stunned for 5s!`);
    return checkOutcome({ ...g, boss, players, callout: nextCallout, ...log, at: g.at + 1 }, now);
  }

  // Boss lands the Charge Attack!
  const rawDamage = Math.round(36 * phaseDmgMult(g.boss.phase, g.settings.difficulty));
  const anyTankShielded = activePlayers(g).some((p) => p.hp > 0 && p.role === 'tank' && p.shieldUntil > now);
  const newlyDowned: string[] = [];

  const players = g.players.map((p) => {
    if (g.kicked.includes(p.pid) || g.left.includes(p.pid) || p.hp <= 0) return p;
    const shielded = p.shieldUntil > now;
    const role = roleById(p.role);
    const guardBonus = !shielded && anyTankShielded ? 0.1 : 0;
    const mitigation = shielded ? role.shieldMitigation : guardBonus;
    const taken = Math.max(1, Math.round(rawDamage * (1 - mitigation)));
    const blocked = Math.max(0, rawDamage - taken);
    const hp = Math.max(0, p.hp - taken);
    if (hp === 0) newlyDowned.push(p.name);
    return {
      ...p,
      hp,
      revive: hp === 0 ? 0 : p.revive,
      shieldUntil: shielded ? 0 : p.shieldUntil,
      damageBlocked: p.damageBlocked + blocked,
    };
  });

  const nextCycle = (g.callout.cycleIndex + 1) % PATTERN.length;
  const nextCallout = makeCallout(g, g.boss, 'skirmish', now, nextCycle);
  const msg = newlyDowned.length
    ? `🔥 ${def.chargeName} downed ${newlyDowned.join(', ')}!`
    : `🔥 ${def.chargeName} struck the party!`;
  const log = pushEvent(g, now, 'bad', msg);
  return checkOutcome({ ...g, players, callout: nextCallout, ...log, at: g.at + 1 }, now);
}

function resolveBlastAttack(g: Game, now: number): Game {
  if (!g.boss || !g.callout) return g;
  const def = bossById(g.boss.id);
  const rawDamage = Math.round(24 * phaseDmgMult(g.boss.phase, g.settings.difficulty));
  const newlyDowned: string[] = [];

  const players = g.players.map((p) => {
    if (g.kicked.includes(p.pid) || g.left.includes(p.pid) || p.hp <= 0) return p;
    const shielded = p.shieldUntil > now;
    const mitigation = shielded ? 0.5 : 0;
    const taken = Math.max(1, Math.round(rawDamage * (1 - mitigation)));
    const blocked = Math.max(0, rawDamage - taken);
    const hp = Math.max(0, p.hp - taken);
    if (hp === 0) newlyDowned.push(p.name);
    return {
      ...p,
      hp,
      revive: hp === 0 ? 0 : p.revive,
      shieldUntil: shielded ? 0 : p.shieldUntil,
      damageBlocked: p.damageBlocked + blocked,
    };
  });

  const nextCycle = (g.callout.cycleIndex + 1) % PATTERN.length;
  const nextCallout = makeCallout(g, g.boss, 'recover', now, nextCycle);
  const msg = newlyDowned.length
    ? `⚡ ${def.blastName} downed ${newlyDowned.join(', ')}! Revive them!`
    : `⚡ ${def.blastName} blasted everyone! Heal up!`;
  const log = pushEvent(g, now, 'bad', msg);
  return checkOutcome({ ...g, players, callout: nextCallout, ...log, at: g.at + 1 }, now);
}

function advanceCallout(g: Game, now: number): Game {
  if (!g.boss || !g.callout) return g;
  const cur = g.callout;
  if (cur.kind === 'charge') return resolveChargeAttack(g, now);
  if (cur.kind === 'blast') return resolveBlastAttack(g, now);

  if (cur.kind === 'skirmish') {
    const nextKind = PATTERN[cur.cycleIndex % PATTERN.length];
    const nextCallout = makeCallout(g, g.boss, nextKind, now, cur.cycleIndex);
    return { ...g, callout: nextCallout, at: g.at + 1 };
  }

  // stunned, weakspot, or recover -> return to skirmish and advance pattern index if needed
  const nextCycle = cur.kind === 'recover' ? cur.cycleIndex : (cur.cycleIndex + 1) % PATTERN.length;
  const nextCallout = makeCallout(g, g.boss, 'skirmish', now, nextCycle);
  return { ...g, callout: nextCallout, at: g.at + 1 };
}

export function checkOutcome(g: Game, now: number): Game {
  if (g.phase !== 'battle' || !g.boss) return g;
  if (g.boss.hp <= 0) {
    const def = bossById(g.boss.id);
    const log = pushEvent(g, now, 'good', `🏆 VICTORY! ${def.name} has been defeated!`);
    return {
      ...g,
      phase: 'over',
      outcome: 'victory',
      endedAt: now,
      paused: null,
      ...log,
      at: g.at + 1,
    };
  }
  const active = activePlayers(g);
  if (active.length === 0 || active.every((p) => p.hp <= 0)) {
    const def = bossById(g.boss.id);
    const log = pushEvent(g, now, 'bad', `💀 Party wiped! ${def.name} stands victorious.`);
    return {
      ...g,
      phase: 'over',
      outcome: 'defeat',
      endedAt: now,
      paused: null,
      ...log,
      at: g.at + 1,
    };
  }
  return g;
}

/** Advances timers and boss callouts on a 200ms host tick. */
export function tick(g: Game, now: number): Game {
  if (g.phase !== 'battle' || g.paused !== null || !g.boss || !g.callout) return g;
  if (now >= g.callout.endsAt) {
    return advanceCallout(g, now);
  }
  return g;
}

/** Host/leader Skip button: resolves or advances the current callout immediately. */
export function step(g: Game, now: number): Game {
  if (g.phase !== 'battle' || g.paused !== null || !g.boss || !g.callout) return g;
  return advanceCallout(g, now);
}

export function pause(g: Game, now: number): Game {
  if (g.phase !== 'battle' || g.paused !== null) return g;
  return { ...g, paused: now, at: g.at + 1 };
}

export function resume(g: Game, now: number): Game {
  if (g.phase !== 'battle' || g.paused === null) return g;
  const shift = Math.max(0, now - g.paused);
  return {
    ...g,
    paused: null,
    pausedMs: g.pausedMs + shift,
    callout: g.callout ? { ...g.callout, startedAt: g.callout.startedAt + shift, endsAt: g.callout.endsAt + shift } : null,
    players: g.players.map((p) => ({
      ...p,
      strikeReadyAt: p.strikeReadyAt ? p.strikeReadyAt + shift : 0,
      shieldReadyAt: p.shieldReadyAt ? p.shieldReadyAt + shift : 0,
      shieldUntil: p.shieldUntil ? p.shieldUntil + shift : 0,
      healReadyAt: p.healReadyAt ? p.healReadyAt + shift : 0,
      cheerReadyAt: p.cheerReadyAt ? p.cheerReadyAt + shift : 0,
    })),
    at: g.at + 1,
  };
}

/**
 * After a page reload or host handover: pause an active battle and rebase stale timestamps onto
 * `now` so an in-progress boss callout never detonates with 0 ms reaction time on Resume, and
 * cross-device clock skew never freezes cooldowns.
 */
export function afterReload(g: Game, now: number): Game {
  if (g.phase !== 'battle') return g;
  if (g.paused !== null) {
    const shift = now - g.paused;
    return {
      ...g,
      startedAt: g.startedAt ? g.startedAt + shift : g.startedAt,
      paused: now,
      callout: g.callout ? { ...g.callout, startedAt: g.callout.startedAt + shift, endsAt: g.callout.endsAt + shift } : null,
      players: g.players.map((p) => ({
        ...p,
        strikeReadyAt: p.strikeReadyAt ? p.strikeReadyAt + shift : 0,
        shieldReadyAt: p.shieldReadyAt ? p.shieldReadyAt + shift : 0,
        shieldUntil: p.shieldUntil ? p.shieldUntil + shift : 0,
        healReadyAt: p.healReadyAt ? p.healReadyAt + shift : 0,
        cheerReadyAt: p.cheerReadyAt ? p.cheerReadyAt + shift : 0,
      })),
      at: g.at + 1,
    };
  }
  const ref = g.callout ? g.callout.startedAt : now;
  const dur = g.callout ? Math.max(2000, g.callout.endsAt - g.callout.startedAt) : 0;
  const shift = now - ref;
  return {
    ...g,
    paused: now,
    pausedMs: g.pausedMs + Math.max(0, shift),
    callout: g.callout ? { ...g.callout, startedAt: now, endsAt: now + dur } : null,
    players: g.players.map((p) => ({
      ...p,
      strikeReadyAt: 0,
      shieldReadyAt: 0,
      shieldUntil: p.shieldUntil > ref ? now + Math.max(0, p.shieldUntil - ref) : 0,
      healReadyAt: 0,
      cheerReadyAt: 0,
    })),
    at: g.at + 1,
  };
}

/** Quietly shifts active battle timestamps after a broker switch if paused or keeps running smoothly. */
export function quiet(g: Game, now: number): Game {
  if (g.phase !== 'battle' || g.paused !== null) return g;
  return pause(g, now);
}

export function rematch(g: Game, nextId: string, settings: Settings): Game {
  const staying = g.players.filter((p) => !g.kicked.includes(p.pid) && !g.left.includes(p.pid));
  const players = staying.map((p, i) => makePlayer(p.pid, p.name, i, p.role));
  return {
    ...newGame(nextId, g.code, settings),
    players,
    at: g.at + 1,
  };
}

export const playerScore = (p: Player): number =>
  p.damageDealt + p.damageBlocked + p.healingDone + p.parries * 80 + p.revives * 150;

export function standings(g: Game): Array<Player & { score: number }> {
  return activePlayers(g)
    .map((p) => ({ ...p, score: playerScore(p) }))
    .sort((a, b) => b.score - a.score || b.damageDealt - a.damageDealt);
}

export function mvpAwards(g: Game): MvpAward[] {
  const list = activePlayers(g);
  if (!list.length) return [];
  const awards: MvpAward[] = [];

  const topDmg = [...list].sort((a, b) => b.damageDealt - a.damageDealt)[0];
  if (topDmg && topDmg.damageDealt > 0) {
    awards.push({
      id: 'damage',
      title: 'Top Damage',
      emoji: '⚔️',
      pid: topDmg.pid,
      name: topDmg.name,
      detail: `${topDmg.damageDealt.toLocaleString()} dmg`,
    });
  }

  const wallScore = (p: Player) => p.damageBlocked + p.parries * 40;
  const topWall = [...list].sort((a, b) => wallScore(b) - wallScore(a))[0];
  if (topWall && wallScore(topWall) > 0) {
    awards.push({
      id: 'wall',
      title: 'Iron Wall',
      emoji: '🛡️',
      pid: topWall.pid,
      name: topWall.name,
      detail: topWall.parries > 0
        ? `${topWall.parries} ${topWall.parries === 1 ? 'parry' : 'parries'} · ${topWall.damageBlocked} blocked`
        : `${topWall.damageBlocked} blocked`,
    });
  }

  const lifeScore = (p: Player) => p.healingDone + p.revives * 120;
  const topLife = [...list].sort((a, b) => lifeScore(b) - lifeScore(a))[0];
  if (topLife && lifeScore(topLife) > 0) {
    awards.push({
      id: 'lifesaver',
      title: 'Lifesaver',
      emoji: '💚',
      pid: topLife.pid,
      name: topLife.name,
      detail: topLife.revives > 0
        ? `${topLife.revives} ${topLife.revives === 1 ? 'revive' : 'revives'} · ${topLife.healingDone} healed`
        : `${topLife.healingDone} healed`,
    });
  }

  return awards;
}

export function battleDurationSecs(g: Game, now: number): number {
  if (!g.startedAt) return 0;
  const end = g.endedAt || (g.paused ?? now);
  return Math.max(0, Math.round((end - g.startedAt - g.pausedMs) / 1000));
}
