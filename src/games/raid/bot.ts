import type { BotLevel } from '../../lib/room/botLevel.svelte';
import type { Brain, Look, Plan } from '../../lib/room/bots';
import type { ToHost } from './protocol';
import type { PhoneView } from './view';

/**
 * Pure decision helper for Raid Night bots (easy vs hard):
 * - Hard bots react promptly to SHIELD NOW (95%), prioritize reviving downed allies & healing when low,
 *   and unleash 2-hit bursts during Weak Spot & Stunned windows.
 * - Easy bots react slower, miss ~55% of SHIELD NOW windows, heal only in emergencies, and tap single strikes.
 */
export function decideRaidAction(
  v: PhoneView,
  level: BotLevel,
  rand: () => number,
  mem: Record<string, unknown>,
): Plan | null {
  if (v.phase !== 'battle' || v.paused || v.spectator || !v.you || !v.callout) return null;
  const me = v.you;
  const hard = level === 'hard';
  const call = v.callout;

  // 1. Downed: call for rescue!
  if (me.downed) {
    const wait = Math.max(me.cheerCd, hard ? 400 + Math.round(rand() * 400) : 1100 + Math.round(rand() * 900));
    return {
      key: `cheer:${me.cheers}`,
      wait,
      act: () => [{ t: 'act', act: 'cheer', at: v.at } satisfies ToHost],
    };
  }

  // 2. Charge attack: SHIELD NOW!
  if (call.kind === 'charge' && !me.shielded) {
    const decisionKey = `charge:${call.id}`;
    if (mem[decisionKey] === undefined) {
      // Hard bots almost always shield (95%), Easy bots often miss (~45% chance to shield).
      mem[decisionKey] = hard ? rand() < 0.95 : rand() < 0.45;
    }
    if (mem[decisionKey] === true) {
      const reaction = hard ? 350 + Math.round(rand() * 550) : 1100 + Math.round(rand() * 1400);
      const wait = Math.max(me.shieldCd, Math.min(reaction, Math.max(200, call.left - 400)));
      return {
        key: `shield:${call.id}`,
        wait,
        act: () => [{ t: 'act', act: 'shield', at: v.at } satisfies ToHost],
      };
    }
  }

  // 3. Revive downed allies or Heal injured party!
  const lowestRatio = v.players.reduce((min, p) => (p.downed ? 0 : Math.min(min, p.hp / Math.max(1, p.maxHp))), 1);
  const needsRevive = v.anyDowned;
  const healThreshold = me.role === 'medic' ? (hard ? 0.78 : 0.55) : hard ? 0.55 : 0.35;
  const shouldHeal = needsRevive || lowestRatio < healThreshold || (call.kind === 'recover' && v.anyInjured && (hard || me.role === 'medic'));

  if (shouldHeal && me.healCd <= 800) {
    const react = hard
      ? needsRevive
        ? 300 + Math.round(rand() * 350)
        : 450 + Math.round(rand() * 450)
      : 1000 + Math.round(rand() * 1000);
    return {
      key: `heal:${me.heals}:${needsRevive ? 'r' : 'h'}`,
      wait: Math.max(me.healCd, react),
      act: () => [{ t: 'act', act: 'heal', at: v.at } satisfies ToHost],
    };
  }

  // 4. Strike! Faster & batched burst during Weak Spot / Stunned windows.
  const exposed = call.kind === 'weakspot' || call.kind === 'stunned';
  const count = hard && exposed ? (me.role === 'striker' ? 3 : 2) : 1;
  const baseWait = hard
    ? exposed
      ? 220 + Math.round(rand() * 220)
      : 450 + Math.round(rand() * 350)
    : exposed
      ? 700 + Math.round(rand() * 500)
      : 1000 + Math.round(rand() * 700);

  return {
    key: `strike:${me.strikes}`,
    wait: Math.max(me.strikeCd, baseWait),
    act: () => [{ t: 'act', act: 'strike', count, at: v.at } satisfies ToHost],
  };
}

export function raidBrain(): Brain<PhoneView> {
  return {
    decide(look: Look<PhoneView>): Plan | null {
      return decideRaidAction(look.view, look.level ?? 'hard', look.rand, look.mem);
    },
  };
}
