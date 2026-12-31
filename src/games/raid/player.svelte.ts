import { PhoneLink, isRecord } from '../../lib/room/phone-link.svelte';
import { SPECTATOR_JOIN_NAME } from '../../lib/room/roles';
import type { HostCmd, ToHost } from './protocol';
import { MAX_BATCH_STRIKES, type Role } from './state';
import type { PhoneView } from './view';

export type { Link } from '../../lib/room/phone-link.svelte';

export const STRIKE_BATCH_MS = 200;

const valid = (v: Record<string, unknown>): boolean =>
  typeof v.code === 'string' && typeof v.phase === 'string' && Array.isArray(v.players);

/** Coalesces rapid Strike taps into a single WebRTC packet every ~200ms (count up to 4). */
export class StrikeBatcher {
  private queued = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private flushFn: (count: number) => void, private delayMs = STRIKE_BATCH_MS) {}

  tap(): void {
    this.queued = Math.min(MAX_BATCH_STRIKES, this.queued + 1);
    if (this.queued >= MAX_BATCH_STRIKES) {
      this.flush();
      return;
    }
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.delayMs);
    }
  }

  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.queued <= 0) return;
    const count = this.queued;
    this.queued = 0;
    this.flushFn(count);
  }

  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.queued = 0;
  }

  get pending(): number {
    return this.queued;
  }
}

class RaidPhone extends PhoneLink<ToHost, PhoneView> {
  readonly batcher = new StrikeBatcher((count) => {
    const v = this.view;
    if (!v || v.phase !== 'battle' || v.paused || v.spectator) return;
    this.send({ t: 'act', act: 'strike', count, at: v.at });
  });

  watch(code: string): void {
    this.join(code, SPECTATOR_JOIN_NAME);
  }

  override leave(): void {
    this.batcher.clear();
    super.leave();
  }
}

const make = () =>
  new RaidPhone('raid', {
    valid: (v) => isRecord(v) && valid(v),
    // Real-time combat actions should never replay stale queued strikes after reconnect.
    keep: (m, v) => m.t === 'role' && v.phase === 'lobby',
  });

const devWindow = (import.meta.env.DEV && typeof window !== 'undefined' ? window : null) as unknown as {
  raidPhone?: ReturnType<typeof make>;
} | null;
export const phone: RaidPhone = devWindow ? (devWindow.raidPhone ??= make()) : make();

export function sendStrike(): void {
  phone.batcher.tap();
}

export function sendShield(): void {
  phone.batcher.flush();
  const v = phone.view;
  if (!v || v.phase !== 'battle' || v.paused || v.spectator) return;
  phone.send({ t: 'act', act: 'shield', at: v.at });
}

export function sendHeal(): void {
  phone.batcher.flush();
  const v = phone.view;
  if (!v || v.phase !== 'battle' || v.paused || v.spectator) return;
  phone.send({ t: 'act', act: 'heal', at: v.at });
}

export function sendCheer(): void {
  const v = phone.view;
  if (!v || v.phase !== 'battle' || v.paused || v.spectator) return;
  phone.send({ t: 'act', act: 'cheer', at: v.at });
}

export function sendRole(role: Role): void {
  if (phone.view?.phase !== 'lobby' || phone.view.spectator) return;
  phone.send({ t: 'role', role });
}

export function hostCmd(cmd: HostCmd): void {
  const v = phone.view;
  if (!v || v.spectator) return;
  phone.send({
    t: 'host',
    cmd,
    id: v.id,
    phase: v.phase,
    at: v.at,
    ...(v.callout ? { calloutId: v.callout.id } : {}),
  });
}
