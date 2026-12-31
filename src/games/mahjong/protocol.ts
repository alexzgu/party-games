// Wire protocol from phones, bots, and local host seat to the Mahjong host.
import type { ClaimChoice } from './logic';
import { validTileId, validTileKind, type TileId, type TileKind } from './tiles';

export type HostCmd = 'start' | 'pause' | 'resume' | 'skip' | 'rematch';

export type ToHost =
  | { t: 'discard'; at: number; tile: TileId }
  | { t: 'claim'; at: number; choice: ClaimChoice }
  | { t: 'selfWin'; at: number }
  | { t: 'selfKong'; at: number; kind: TileKind }
  | { t: 'host'; cmd: HostCmd; at: number };

const nonNegInt = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

function readClaimChoice(raw: unknown): ClaimChoice | null {
  if (raw === 'win' || raw === 'kong' || raw === 'pong' || raw === 'pass') return raw;
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>;
    if (
      r.t === 'chow' &&
      Array.isArray(r.pair) &&
      r.pair.length === 2 &&
      validTileId(r.pair[0]) &&
      validTileId(r.pair[1]) &&
      r.pair[0] !== r.pair[1]
    ) {
      return { t: 'chow', pair: [r.pair[0], r.pair[1]] };
    }
  }
  return null;
}

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (!nonNegInt(m.at)) return null;

  if (m.t === 'host') {
    if (
      m.cmd === 'start' ||
      m.cmd === 'pause' ||
      m.cmd === 'resume' ||
      m.cmd === 'skip' ||
      m.cmd === 'rematch'
    ) {
      return { t: 'host', cmd: m.cmd, at: m.at };
    }
    return null;
  }

  if (m.t === 'discard') {
    return validTileId(m.tile) ? { t: 'discard', at: m.at, tile: m.tile } : null;
  }

  if (m.t === 'claim') {
    const choice = readClaimChoice(m.choice);
    return choice ? { t: 'claim', at: m.at, choice } : null;
  }

  if (m.t === 'selfWin') {
    return { t: 'selfWin', at: m.at };
  }

  if (m.t === 'selfKong') {
    return validTileKind(m.kind) ? { t: 'selfKong', at: m.at, kind: m.kind } : null;
  }

  return null;
}
