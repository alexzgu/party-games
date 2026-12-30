export type BossId = 'wyrm' | 'kraken' | 'titan';
export type BossPick = BossId | 'random';
export type Difficulty = 'normal' | 'heroic';
export type Role = 'striker' | 'tank' | 'medic';
export type GamePhase = 'lobby' | 'battle' | 'over';
export type BossPhase = 1 | 2 | 3;
export type Outcome = 'victory' | 'defeat';

export type CalloutKind = 'skirmish' | 'charge' | 'stunned' | 'weakspot' | 'blast' | 'recover';

export type ActionKind = 'strike' | 'shield' | 'heal' | 'cheer';

export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 10;
export const MAX_SPECTATORS = 16;
export const NAME_MAX = 18;

/** Player action cooldowns (ms). */
export const STRIKE_CD_MS = 600;
export const SHIELD_CD_MS = 2500;
export const SHIELD_DURATION_MS = 4600;
export const HEAL_CD_MS = 3000;
export const CHEER_CD_MS = 1500;
export const CHEER_REVIVE_BOOST = 15;
export const MAX_BATCH_STRIKES = 4;

/** Phase HP ratio thresholds: Phase 1 (100–65%), Phase 2 (65–30%), Phase 3 (30–0% Enraged). */
export const PHASE_2_RATIO = 0.65;
export const PHASE_3_RATIO = 0.3;

/** Base durations for boss callout windows (ms) in Phase 1 Normal. */
export const SKIRMISH_MS = 2600;
export const CHARGE_MS = 4500;
export const STUNNED_MS = 5000;
export const WEAKSPOT_MS = 5000;
export const BLAST_MS = 2400;
export const RECOVER_MS = 3800;

/** Boss hit-flash visual duration (ms). */
export const HIT_FLASH_MS = 260;

export interface Settings {
  boss: BossPick;
  difficulty: Difficulty;
}

export const DEFAULT_SETTINGS: Settings = {
  boss: 'random',
  difficulty: 'normal',
};

export interface Player {
  pid: string;
  name: string;
  color: number;
  role: Role;
  hp: number;
  maxHp: number;
  /** 0..100 rescue progress when downed (hp === 0). */
  revive: number;
  /** Timestamp when each action is ready again. */
  strikeReadyAt: number;
  shieldReadyAt: number;
  shieldUntil: number;
  healReadyAt: number;
  cheerReadyAt: number;
  /** Per-battle stats for MVP awards & bot action keys. */
  damageDealt: number;
  damageBlocked: number;
  healingDone: number;
  parries: number;
  revives: number;
  strikes: number;
  heals: number;
  cheers: number;
}

export interface Callout {
  id: number;
  kind: CalloutKind;
  label: string;
  detail: string;
  startedAt: number;
  endsAt: number;
  /** Index in the repeating boss attack pattern. */
  cycleIndex: number;
}

export interface BossState {
  id: BossId;
  hp: number;
  maxHp: number;
  phase: BossPhase;
  lastHitAt: number;
  /** Total strikes landed on the boss (for subtle hit animations). */
  hitCount: number;
}

export interface CombatEvent {
  id: number;
  at: number;
  tone: 'good' | 'warn' | 'bad' | 'info';
  text: string;
}

export interface MvpAward {
  id: 'damage' | 'wall' | 'lifesaver';
  title: string;
  emoji: string;
  pid: string;
  name: string;
  detail: string;
}

export interface Game {
  id: string;
  code: string;
  phase: GamePhase;
  /** Monotonic state-change counter for stale-message checks. */
  at: number;
  settings: Settings;
  players: Player[];
  kicked: string[];
  left: string[];
  boss: BossState | null;
  callout: Callout | null;
  /** Timestamp when battle started (or 0 in lobby). */
  startedAt: number;
  /** Timestamp when battle finished (or 0). */
  endedAt: number;
  /** Total paused ms accumulated during the battle, for accurate elapsed duration. */
  pausedMs: number;
  /** Timestamp when paused, or null when running. */
  paused: number | null;
  outcome: Outcome | null;
  feed: CombatEvent[];
  nextEventId: number;
  recorded?: boolean;
}
