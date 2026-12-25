// Two players, a phone each, in an arcade game: one phone opens the room and plays, the other joins
// it with the room code. The room's link, seats and reconnects are the own-phones games' (HostLink,
// PhoneLink); this pairs them into one thing with a friend at the other end. What the two phones
// tell each other is the game's own business: small messages, checked by the game that reads them.
import { HostLink } from './host-link.svelte';
import { PhoneLink, type BaseView } from './phone-link.svelte';
import { newCode } from './code';
import { joinName } from '../username';
import { isSpectatorJoin } from './roles';

export const DUET_NAME_MAX = 20;
export type Note = { t: string; [k: string]: unknown };

export class Duet {
  role = $state<'host' | 'guest' | null>(null);
  code = $state('');
  /** The other player's name, once they have joined; '' while there is nobody. */
  friend = $state('');
  /** Host: the player who was here has left. */
  gone = $state('');
  /** What the game does with a message from the other phone. */
  hear: ((m: Note) => void) | null = null;

  private guest = $state('');
  readonly host: HostLink;
  readonly phone: PhoneLink<Note, BaseView>;

  constructor(game: string) {
    this.host = new HostLink(game, {
      hello: (pid, typed, online) => {
        const name = typed.trim().slice(0, DUET_NAME_MAX);
        if (!name || isSpectatorJoin(name)) return { error: 'Enter a player name to join.' };
        if (this.guest && this.guest !== pid && online.has(this.guest)) return { error: 'Two are already playing in this room.' };
        return {
          pid, name, fresh: this.guest !== pid,
          then: () => {
            this.guest = pid;
            this.friend = name;
            this.gone = '';
            this.host.send(pid, { t: 'who', name: joinName(DUET_NAME_MAX) });
          },
        };
      },
      message: (pid, raw) => { if (pid === this.guest) this.receive(raw); },
      left: (pid) => {
        if (pid !== this.guest) return;
        this.gone = this.friend;
        this.guest = this.friend = '';
      },
      known: (pid) => pid === this.guest,
      vacant: () => !this.guest,
      move: (code) => { this.code = code; },
    });
    this.phone = new PhoneLink<Note, BaseView>(game, { keep: () => false, other: (m) => this.receive(m) });
  }

  /** Whether the other phone is there now. */
  get live(): boolean {
    return this.role === 'host' ? !!this.guest && this.host.online.has(this.guest) : this.phone.link === 'live' && !!this.friend;
  }

  /** This phone's own name. */
  get me(): string { return this.role === 'guest' ? this.phone.me?.name ?? '' : joinName(DUET_NAME_MAX); }

  /** Opens a room here. */
  async open(): Promise<void> {
    if (this.role) return;
    this.role = 'host';
    this.code = newCode();
    if (!(await this.host.own()) || this.role !== 'host') return; // another tab has a room of this game
    this.host.open(this.code, '');
  }

  /** This phone joins one (JoinRoom does the joining, on `phone`); `code`: the room it was sent to. */
  visit(code: string): void {
    if (this.role) return;
    this.role = 'guest';
    if (code && this.phone.me?.code !== code) this.phone.leave();
    if (this.phone.me?.joined) this.phone.rejoin();
  }

  send(m: Note): void {
    if (this.role === 'host') this.host.send(this.guest, m);
    else if (this.role === 'guest') this.phone.ask(m);
  }

  /** Leaves: the host's room closes with it. */
  close(): void {
    const was = this.role;
    this.role = null;
    if (was === 'host') this.host.close();
    if (was === 'guest') this.phone.leave();
    this.guest = this.friend = this.gone = this.code = '';
  }

  private receive(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || typeof (raw as Note).t !== 'string') return;
    const m = raw as Note;
    if (m.t === 'who') { if (this.role === 'guest' && typeof m.name === 'string') this.friend = m.name.slice(0, DUET_NAME_MAX); }
    else this.hear?.(m);
  }
}
