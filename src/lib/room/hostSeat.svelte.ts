// The seat of whoever opened the room, on that same device: the game's own player screen, linked
// straight to the room instead of over the network (phone-link.svelte.ts `sit`). They play like
// everyone else, or give the seat up and watch. Remembered with its id, so a reload, or coming
// back after watching a while, finds the same seat and points.
import { load, remove, save } from '../storage';
import { joinName } from '../username';
import { newPid } from './code';
import { isSpectatorJoin } from './roles';
import type { HostLink } from './host-link.svelte';

/** What the player screen's link offers here; every PhoneLink has it. */
export interface Sitter {
  readonly seated: string;
  sit(room: HostLink, pid: string, name: string, code: string): string | null;
  recode(code: string): void;
  leave(): void;
}

interface Kept { pid: string; name: string; on: boolean }

export class HostSeat {
  private readonly key: string;
  constructor(game: string, private link: HostLink, private phone: Sitter, private nameMax: number,
    /** The room open now: its code and everyone who has a row in it. */
    private room: () => { code: string; players: readonly { pid: string }[] } | null) {
    this.key = `${game}:here`;
  }

  /** This device's player id while it plays, else ''. */
  get pid(): string { return this.phone.seated; }

  /** The room is open: a new one seats this device, a reopened one only if it was playing. */
  open(fresh: boolean): void {
    const was = this.kept();
    if (fresh) { remove(this.key); this.join(); }
    else if (was?.on) this.sit(was.pid, was.name);
  }

  /** Takes a seat, the one this device had if the room still knows it; why not, if refused. */
  join(name = joinName(this.nameMax)): string | null {
    if (!this.room() || this.pid) return null;
    if (isSpectatorJoin(name)) return 'Choose a player name to join.';
    const was = this.kept();
    if (was && this.sit(was.pid, was.name) === null) return null;
    return this.sit(newPid(), name);
  }

  /** Gives the seat up: this device watches, and may come back to it. */
  leave(): void {
    const was = this.kept();
    if (was) save(this.key, { ...was, on: false });
    this.phone.leave();
  }

  /** The room moved to another code. */
  recode(code: string): void { if (this.pid) this.phone.recode(code); }

  forget(): void { remove(this.key); }

  private sit(pid: string, name: string): string | null {
    const room = this.room();
    if (!room) return 'This room is closed.';
    const why = this.phone.sit(this.link, pid, name, room.code);
    if (why === null) save(this.key, { pid, name, on: true } satisfies Kept);
    return why;
  }

  private kept(): Kept | null {
    const k = load<Partial<Kept> | null>(this.key, null);
    return k && typeof k.pid === 'string' && typeof k.name === 'string' && this.room()?.players.some((p) => p.pid === k.pid)
      ? { pid: k.pid, name: k.name, on: k.on === true } : null;
  }
}
