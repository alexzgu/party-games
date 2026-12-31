import { leaderHere } from '../../lib/room/roles';
import { bossById } from './bosses';
import { activePlayers, battleDurationSecs, canStart, mvpAwards, parryProgress, playerScore, standings } from './logic';
import {
  HIT_FLASH_MS,
  type BossId,
  type BossPhase,
  type CalloutKind,
  type CombatEvent,
  type Game,
  type GamePhase,
  type MvpAward,
  type Outcome,
  type Role,
  type Settings,
} from './state';

export interface PlayerSummary {
  pid: string;
  name: string;
  color: number;
  role: Role;
  hp: number;
  maxHp: number;
  revive: number;
  shielded: boolean;
  downed: boolean;
  online: boolean;
  score: number;
  damageDealt: number;
  damageBlocked: number;
  healingDone: number;
  parries: number;
  revives: number;
}

export interface CalloutView {
  id: number;
  kind: CalloutKind;
  label: string;
  detail: string;
  left: number;
  total: number;
}

export interface BossView {
  id: BossId;
  name: string;
  emoji: string;
  title: string;
  tint: string;
  hp: number;
  maxHp: number;
  phase: BossPhase;
  hitFlash: boolean;
  hitCount: number;
}

export interface ParryView {
  power: number;
  needed: number;
  ready: boolean;
}

export interface ArenaView {
  id: string;
  code: string;
  phase: GamePhase;
  at: number;
  paused: boolean;
  /** Time left on the current boss callout (ms), or null outside battle. */
  left: number | null;
  total: number;
  settings: Settings;
  players: PlayerSummary[];
  boss: BossView | null;
  callout: CalloutView | null;
  parry: ParryView | null;
  outcome: Outcome | null;
  feed: CombatEvent[];
  awards: MvpAward[];
  durationSecs: number;
  anyDowned: boolean;
  anyInjured: boolean;
  spectators: number;
}

export interface SelfView {
  pid: string;
  name: string;
  color: number;
  role: Role;
  hp: number;
  maxHp: number;
  revive: number;
  shielded: boolean;
  downed: boolean;
  strikeCd: number;
  shieldCd: number;
  shieldLeft: number;
  healCd: number;
  cheerCd: number;
  score: number;
  strikes: number;
  heals: number;
  cheers: number;
}

export interface HostView extends ArenaView {
  canStart: boolean;
}

export interface PhoneView extends ArenaView {
  spectator: boolean;
  hostPid: string | null;
  canStart: boolean;
  you: SelfView | null;
}

export function phoneLeader(g: Game, online: ReadonlySet<string>): string | null {
  return leaderHere(activePlayers(g), online);
}

function buildArena(g: Game, now: number, online: ReadonlySet<string>, spectators: number): ArenaView {
  const refNow = g.paused ?? now;
  const active = activePlayers(g);
  const players: PlayerSummary[] = active.map((p) => ({
    pid: p.pid,
    name: p.name,
    color: p.color,
    role: p.role,
    hp: p.hp,
    maxHp: p.maxHp,
    revive: p.revive,
    shielded: p.hp > 0 && p.shieldUntil > refNow,
    downed: p.hp <= 0,
    online: online.has(p.pid),
    score: playerScore(p),
    damageDealt: p.damageDealt,
    damageBlocked: p.damageBlocked,
    healingDone: p.healingDone,
    parries: p.parries,
    revives: p.revives,
  }));

  let boss: BossView | null = null;
  if (g.boss) {
    const def = bossById(g.boss.id);
    boss = {
      id: g.boss.id,
      name: def.name,
      emoji: def.emoji,
      title: def.title,
      tint: def.tint,
      hp: g.boss.hp,
      maxHp: g.boss.maxHp,
      phase: g.boss.phase,
      hitFlash: g.boss.lastHitAt > 0 && refNow - g.boss.lastHitAt < HIT_FLASH_MS,
      hitCount: g.boss.hitCount,
    };
  }

  let callout: CalloutView | null = null;
  let left: number | null = null;
  let total = 0;
  if (g.phase === 'battle' && g.callout) {
    total = Math.max(1, g.callout.endsAt - g.callout.startedAt);
    left = Math.max(0, g.callout.endsAt - refNow);
    callout = {
      id: g.callout.id,
      kind: g.callout.kind,
      label: g.callout.label,
      detail: g.callout.detail,
      left,
      total,
    };
  }

  const parry = g.phase === 'battle' && g.callout?.kind === 'charge'
    ? (() => {
        const s = parryProgress(g, refNow);
        return { power: s.power, needed: s.needed, ready: s.ready };
      })()
    : null;

  const sortedPlayers = g.phase === 'over'
    ? standings(g).map((s) => players.find((p) => p.pid === s.pid)!).filter(Boolean)
    : players;

  return {
    id: g.id,
    code: g.code,
    phase: g.phase,
    at: g.at,
    paused: g.paused !== null,
    left,
    total,
    settings: g.settings,
    players: sortedPlayers,
    boss,
    callout,
    parry,
    outcome: g.outcome,
    feed: g.feed.slice(0, 4),
    awards: g.phase === 'over' ? mvpAwards(g) : [],
    durationSecs: battleDurationSecs(g, refNow),
    anyDowned: active.some((p) => p.hp <= 0),
    anyInjured: active.some((p) => p.hp > 0 && p.hp < p.maxHp),
    spectators,
  };
}

export function hostView(g: Game, now: number, online: ReadonlySet<string>, spectators = 0): HostView {
  return {
    ...buildArena(g, now, online, spectators),
    canStart: canStart(g),
  };
}

export function phoneView(
  g: Game,
  now: number,
  pid: string | undefined,
  opts: { spectator: boolean; spectators: number; online: ReadonlySet<string> },
): PhoneView {
  const refNow = g.paused ?? now;
  const arena = buildArena(g, now, opts.online, opts.spectators);
  const hostPid = phoneLeader(g, opts.online);
  const p = !opts.spectator && pid ? activePlayers(g).find((x) => x.pid === pid) : undefined;
  const you: SelfView | null = p
    ? {
        pid: p.pid,
        name: p.name,
        color: p.color,
        role: p.role,
        hp: p.hp,
        maxHp: p.maxHp,
        revive: p.revive,
        shielded: p.hp > 0 && p.shieldUntil > refNow,
        downed: p.hp <= 0,
        strikeCd: Math.max(0, p.strikeReadyAt - refNow),
        shieldCd: Math.max(0, p.shieldReadyAt - refNow),
        shieldLeft: Math.max(0, p.shieldUntil - refNow),
        healCd: Math.max(0, p.healReadyAt - refNow),
        cheerCd: Math.max(0, p.cheerReadyAt - refNow),
        score: playerScore(p),
        strikes: p.strikes,
        heals: p.heals,
        cheers: p.cheers,
      }
    : null;

  return {
    ...arena,
    spectator: opts.spectator,
    hostPid,
    canStart: !opts.spectator && !!pid && pid === hostPid && canStart(g),
    you,
  };
}
