import { MAX_BATCH_STRIKES, type ActionKind, type GamePhase, type Role } from './state';

export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';

export type ToHost =
  | { t: 'role'; role: Role }
  | { t: 'act'; act: ActionKind; count?: number; at?: number }
  | { t: 'host'; cmd: HostCmd; id?: string; phase?: GamePhase; at?: number; calloutId?: number };

const isRole = (x: unknown): x is Role => x === 'striker' || x === 'tank' || x === 'medic';
const isAct = (x: unknown): x is ActionKind => x === 'strike' || x === 'shield' || x === 'heal' || x === 'cheer';
const isHostCmd = (x: unknown): x is HostCmd => x === 'start' || x === 'pause' || x === 'skip' || x === 'rematch';
const isPhase = (x: unknown): x is GamePhase => x === 'lobby' || x === 'battle' || x === 'over';

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'role' && isRole(m.role)) {
    return { t: 'role', role: m.role };
  }
  if (m.t === 'host' && isHostCmd(m.cmd)) {
    const id = typeof m.id === 'string' && m.id.length > 0 && m.id.length <= 64 ? m.id : undefined;
    const phase = isPhase(m.phase) ? m.phase : undefined;
    const at = typeof m.at === 'number' && Number.isSafeInteger(m.at) && m.at >= 0 ? m.at : undefined;
    const calloutId =
      typeof m.calloutId === 'number' && Number.isSafeInteger(m.calloutId) && m.calloutId >= 0
        ? m.calloutId
        : undefined;
    return {
      t: 'host',
      cmd: m.cmd,
      ...(id !== undefined ? { id } : {}),
      ...(phase !== undefined ? { phase } : {}),
      ...(at !== undefined ? { at } : {}),
      ...(calloutId !== undefined ? { calloutId } : {}),
    };
  }
  if (m.t === 'act' && isAct(m.act)) {
    let count: number | undefined;
    if (m.count !== undefined) {
      if (typeof m.count !== 'number' || !Number.isSafeInteger(m.count) || m.count < 1) return null;
      count = Math.min(MAX_BATCH_STRIKES, m.count);
    }
    const at = typeof m.at === 'number' && Number.isSafeInteger(m.at) && m.at >= 0 ? m.at : undefined;
    return { t: 'act', act: m.act, ...(count !== undefined ? { count } : {}), ...(at !== undefined ? { at } : {}) };
  }
  return null;
}
