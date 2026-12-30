import type { BossId, BossPick, Role } from './state';

export interface BossDef {
  id: BossId;
  name: string;
  emoji: string;
  title: string;
  blurb: string;
  /** CSS colour token or hex for the boss aura (works on dark & light). */
  tint: string;
  chargeName: string;
  weakSpotName: string;
  blastName: string;
}

export const BOSSES: readonly BossDef[] = [
  {
    id: 'wyrm',
    name: 'Ember Wyrm',
    emoji: '🐉',
    title: 'Fire Dragon',
    blurb: 'Sweeping Flame, Molten Scales & Magma Surge',
    tint: 'var(--c-forehead)',
    chargeName: 'Sweeping Flame',
    weakSpotName: 'Molten Scales',
    blastName: 'Magma Surge',
  },
  {
    id: 'kraken',
    name: 'Glitch Kraken',
    emoji: '🐙',
    title: 'Cyber Kraken',
    blurb: 'Tentacle Slam, Static Shield & Ink Fog',
    tint: 'var(--c-gibberish)',
    chargeName: 'Tentacle Slam',
    weakSpotName: 'Static Shield',
    blastName: 'Ink Fog',
  },
  {
    id: 'titan',
    name: 'Clockwork Titan',
    emoji: '🤖',
    title: 'Iron Giant',
    blurb: 'Overclock Beam, Iron Barrier & Quake Stomp',
    tint: 'var(--c-quiz)',
    chargeName: 'Overclock Beam',
    weakSpotName: 'Iron Barrier',
    blastName: 'Quake Stomp',
  },
] as const;

export const BOSS_IDS: readonly BossId[] = BOSSES.map((b) => b.id);

export const bossById = (id: BossId): BossDef => BOSSES.find((b) => b.id === id) ?? BOSSES[0];

export function pickBoss(pick: BossPick, rand: () => number = Math.random): BossId {
  if (pick !== 'random') return pick;
  return BOSS_IDS[Math.floor(rand() * BOSS_IDS.length) % BOSS_IDS.length];
}

export interface RoleDef {
  id: Role;
  name: string;
  emoji: string;
  short: string;
  tip: string;
  maxHp: number;
  strikeDmg: number;
  weakSpotMult: number;
  shieldMitigation: number;
  parryWeight: number;
  partyHeal: number;
  bonusHeal: number;
  revivePower: number;
  reviveHpPct: number;
}

export const ROLES: readonly RoleDef[] = [
  {
    id: 'striker',
    name: 'Striker',
    emoji: '⚔️',
    short: 'Heavy Strike & 2.5× Weak Spot burst',
    tip: 'High Strike damage and huge 2.5× Charged Burst during Weak Spot & Stun windows',
    maxHp: 100,
    strikeDmg: 22,
    weakSpotMult: 2.5,
    shieldMitigation: 0.6,
    parryWeight: 1,
    partyHeal: 16,
    bonusHeal: 6,
    revivePower: 50,
    reviveHpPct: 0.45,
  },
  {
    id: 'tank',
    name: 'Tank',
    emoji: '🛡️',
    short: 'Big Shield & 2× Parry power',
    tip: 'Extra HP, 80% Shield block, and counts 2× toward Parrying & Stunning the boss',
    maxHp: 135,
    strikeDmg: 14,
    weakSpotMult: 2.0,
    shieldMitigation: 0.8,
    parryWeight: 2,
    partyHeal: 14,
    bonusHeal: 6,
    revivePower: 50,
    reviveHpPct: 0.45,
  },
  {
    id: 'medic',
    name: 'Medic',
    emoji: '💚',
    short: 'Big Party Heal & 2× faster Revive',
    tip: 'Stronger Party Heal and revives downed teammates in one tap (2× faster)',
    maxHp: 105,
    strikeDmg: 12,
    weakSpotMult: 2.0,
    shieldMitigation: 0.6,
    parryWeight: 1,
    partyHeal: 34,
    bonusHeal: 14,
    revivePower: 100,
    reviveHpPct: 0.6,
  },
] as const;

export const ROLE_IDS: readonly Role[] = ['striker', 'tank', 'medic'];

export const roleById = (role: Role): RoleDef => ROLES.find((r) => r.id === role) ?? ROLES[0];
