// Player phone link for Hong Kong Mahjong.
import { PhoneLink, isRecord } from '../../lib/room/phone-link.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import type { ClaimChoice } from './logic';
import type { HostCmd, ToHost } from './protocol';
import type { TileId, TileKind } from './tiles';
import type { View } from './view';

export type { Link } from '../../lib/room/phone-link.svelte';

let latest: ToHost | null = null;

const valid = (v: Record<string, unknown>): boolean =>
  typeof v.code === 'string' && typeof v.phase === 'string' && Array.isArray(v.seats);

const keep = (m: ToHost, v: View): boolean => {
  if (v.spectator || m !== latest || m.t === 'host' || m.at !== v.at) return false;
  if (m.t === 'claim') return v.phase === 'claim' && v.claimOptions !== null && v.myClaim === null;
  return v.phase === 'discard' && v.myTurn;
};

/** Counts host refusals so the phone UI can shake/notify when a stale or illegal move is rejected. */
class Refusals {
  count = $state(0);
}
export const refusals = new Refusals();

class MahjongPhone extends PhoneLink<ToHost, View> {
  watch(code: string): void {
    this.join(code, SPECTATOR_JOIN_NAME);
  }
}

const make = () =>
  new MahjongPhone('mahjong', {
    valid: (v) => isRecord(v) && valid(v),
    keep,
    other: (m) => {
      if (m.t === 'refused') refusals.count++;
    },
  });

const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as {
  mahjongPhone?: MahjongPhone;
} | null;
export const phone: MahjongPhone = devWindow ? (devWindow.mahjongPhone ??= make()) : make();

/** Discards `tile` on turn `at`. */
export function discard(at: number, tile: TileId): void {
  if (phone.view?.spectator) return;
  latest = { t: 'discard', at, tile };
  phone.send(latest);
}

/** Submits a claim decision (`'win' | 'kong' | 'pong' | { t: 'chow', pair } | 'pass'`) on claim `at`. */
export function claim(at: number, choice: ClaimChoice): void {
  if (phone.view?.spectator) return;
  latest = { t: 'claim', at, choice };
  phone.send(latest);
}

/** Calls Mahjong on self-draw (Tsumo) on turn `at`. */
export function selfWin(at: number): void {
  if (phone.view?.spectator) return;
  latest = { t: 'selfWin', at };
  phone.send(latest);
}

/** Declares a Concealed Kong or Add-to-Pong Kong for `kind` on turn `at`. */
export function selfKong(at: number, kind: TileKind): void {
  if (phone.view?.spectator) return;
  latest = { t: 'selfKong', at, kind };
  phone.send(latest);
}

/** Leader controls are live-only, never queued across reconnects. */
export function hostCmd(cmd: HostCmd): void {
  const v = phone.view;
  if (phone.link === 'live' && v && !v.spectator && v.hostPid === phone.me?.pid) {
    phone.ask({ t: 'host', cmd, at: v.at });
  }
}
