// A phone's link to the host screen of an own-phones room. It keeps trying until it is told to
// stop: a locked phone, a reload, a dropped Wi-Fi or a reloading host screen all end in a quiet
// reconnect with the same player id and proof of its seat's key (seats.ts), so the host
// recognises the phone and its score is kept.
// The game supplies what its views look like and which queued messages a view makes stale.
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { BROKER_TROUBLE, LINK_TIMEOUT, PING_MS, backoff, classify, makePeer } from './net';
import { awaitTurnServers, patchPeerIce, peerOptions, shouldWaitForTurn, warmTurnServers } from './broker';
import { hostPeerId, isCode, newPid } from './code';
import { saveAutoJoin } from './directory';
import { Assembler, toWire } from './parts';
import { ASK_HOST, KeyRing, ends, isKey, proofOf, signAt, type Sign } from './seats';
import { NEXT_MS, QUIET_MS, SILENT_MS, readSpare, settleIn, type Spare } from './handover';
import { isSpectatorJoin, SPECTATOR_JOIN_NAME } from './roles';
import { hasGame } from '../registry';
import { load, remove, save } from '../storage';
import { deviceKind } from '../device';
import { ownFace, showRoomFaces } from '../faces.svelte';
import { ROOM_PROTO, VERSION_MISMATCH, type LocalSeat } from './host-link.svelte';

/** A room open on this same device (host-link.svelte.ts), to sit in without the network. */
export interface RoomHere {
  seat(pid: string, name: string, seat: LocalSeat): { pid: string } | { error: string };
  act(pid: string, msg: object): void;
}

/** idle: not in a room. joining/live/lost: trying, connected, reconnecting. stopped: told to stop (see `stopped`). */
export type Link = 'idle' | 'joining' | 'live' | 'lost' | 'stopped';

/** A phone's player: its id (for the room `of`, kept after leaving it), the name it joined with and the room it is in. */
export interface Me { pid: string; name: string; code: string; of?: string; /** The host has welcomed this phone into that room. */ joined?: boolean }

/** Every view carries the time left on its timer (ms, or null) and whether the game is paused. */
export interface BaseView { left: number | null; paused: boolean }

export interface PhoneHooks<Out, V> {
  /** Whether a view from the other end has what this game's phone reads (beyond `BaseView`) in the right shape. */
  valid?(view: Record<string, unknown>): boolean;
  /** Whether a queued message still needs (re)sending, given the host's newest view. */
  keep(msg: Out, view: V): boolean;
  /** A message from the host that is not part of the handshake (e.g. a drawing). */
  other?(msg: { t: string }): void;
}

const DIAL_TIMEOUT = 10000;
/** Shown when another tab proved this seat's key; the room is kept for `here`. */
export const ELSEWHERE = 'This game is open in another tab.';
/** Shown when the host gave this seat to another phone. */
export const MOVED = 'This seat moved to another phone.';
/** "No such room" answers since the last welcome. Other failures do not spend this allowance. */
const GIVE_UP_AFTER = 15;
/** After the phone wakes or its internet comes back, a link this quiet is given up on, rather than LINK_TIMEOUT: the host pings every PING_MS. */
const WAKE_WAIT = 3000;
/** Asleep this long, the phone's line to the online service is likely dead without having said so: a new one is quicker than waiting on it. */
const STALE_SLEEP = 20000;
/** How long a leaving phone keeps its link open, so its goodbye reaches the host. */
const LEAVE_GRACE = 400;

export const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
/** A view this phone can read: what every view has, then what the game checks. */
const viewOf = <V>(x: unknown, valid?: (v: Record<string, unknown>) => boolean): V | null =>
  isRecord(x) && (x.left === null || Number.isFinite(x.left)) && typeof x.paused === 'boolean' && (!valid || valid(x)) ? (x as V) : null;

export function loadMe(game: string): Me | null {
  const m = load<Partial<Me> | null>(`${game}:me`, null);
  return m && typeof m.pid === 'string' && typeof m.name === 'string' && typeof m.code === 'string' ? (m as Me) : null;
}

/** What a phone has just played, picked, voted or drawn: the phase (the view's `at`) it was in, and anything the game shows of it. */
export interface Sent { at: number }

export class PhoneLink<Out extends { t: string }, V extends BaseView, S extends Sent = Sent> {
  view = $state.raw<V | null>(null);
  /**
   * This seat's last action, shown at once and not sent twice while the host answers. Phase counters
   * start again in every room, so it goes with the seat: left, removed, room closed, seat moved or
   * another room joined. A dropped link that reconnects keeps it.
   */
  sent = $state.raw<S | null>(null);
  /** When the view arrived (ms), for counting its timer down. */
  viewAt = $state(0);
  link = $state<Link>('idle');
  /** Why the phone stopped trying (shown as is), or a problem while still trying. */
  stopped = $state('');
  trouble = $state('');
  /** The host is asked about this phone now: it shows this sign full screen (SeatWait) until the answer, or the link goes. */
  sign = $state.raw<Sign | null>(null);
  /** Another tab took this seat: this one stopped, and `here` takes it back. */
  elsewhere = $state(false);
  me = $state.raw<Me | null>(null);
  /** The room the phone is in or last tried; kept after a refusal or the end, so the reason stays with that room's code. */
  room = $state('');

  /** The host is gone and this phone is next: it opens the room itself (SeatWait does). */
  takeOver = $state(false);
  /** The room as its host last sent it, in case this phone has to take it over. */
  private spare: Omit<Spare, 'art'> | null = null;
  private spareArt: Record<string, unknown> = {};
  /** When the link was lost (ms), 0 while it is up. */
  private lostAt = 0;
  /** The host that took this room over, as it says when it welcomes this phone. */
  private by = '';

  /** This device's player id in a room it runs itself (`sit`), else ''. */
  seated = $state('');
  /** How a message gets to that room. */
  private local: ((msg: object) => void) | null = null;

  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private parts = new Assembler();
  private heard = 0;
  private attempts = 0;
  private missing = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  /** Messages not yet confirmed by the host; sent again after a reconnect. */
  private outbox: Out[] = [];
  /** Reconnected: re-send the outbox once the host's fresh view has pruned it. */
  private replay = false;
  /** When the page went to the background (ms), 0 while it shows. */
  private hiddenAt = 0;
  private probe: ReturnType<typeof setTimeout> | null = null;
  private keys: KeyRing;
  /** This connection has been given a key: one each, whatever the other end asks. */
  private enrolled = false;
  /**
   * Sent with the sign, to this phone alone: a redial after a drop says it holds one and proves it as
   * a key is proved, never sending it, so the host knows the phone asking is the same one (seats.ts,
   * `HOLD_MS`). In memory only; gone once seated or stopped (Cancel included).
   */
  private ticket = '';
  /** When auto-joining after a host game switch, retry `no-host` until this timestamp while the new host opens. */
  private waitHostUntil = 0;
  private startSeq = 0;
  private waitingTurn = false;

  constructor(readonly game: string, private hooks: PhoneHooks<Out, V>) {
    this.keys = new KeyRing(game);
    this.me = loadMe(game);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        // Asleep, this phone heard nothing: what it knows of the host counts from now.
        if (this.lostAt) { this.lostAt = Date.now(); this.missing = 0; }
        this.check();
        if (document.visibilityState !== 'visible') { this.hiddenAt = Date.now(); return; }
        const slept = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
        this.hiddenAt = 0;
        this.awake(slept);
      });
    }
    if (typeof window !== 'undefined') window.addEventListener?.('online', () => this.awake(0));
  }

  /**
   * Plays in a room this same device runs: everything goes straight to it and back, and nothing is
   * saved as a room to rejoin (hostSeat.svelte.ts keeps that). Why not, when the room refuses.
   */
  sit(room: RoomHere, pid: string, name: string, code: string): string | null {
    this.stand();
    const act = (msg: object) => room.act(pid, msg);
    this.halt('');
    this.stopped = '';
    this.outbox = [];
    this.view = null;
    this.local = act;
    this.seated = pid;
    this.me = { pid, name, code, of: code, joined: true };
    this.room = code;
    const res = room.seat(pid, name, { deliver: (msg) => { if (this.local === act) this.receive(msg); } });
    if (!('error' in res)) return null;
    this.stand();
    return res.error;
  }

  /** The room run here has a new code. */
  recode(code: string): void {
    if (!this.local || !this.me) return;
    this.me = { ...this.me, code, of: code };
    this.room = code;
  }

  /** Out of the room run here; back to being a phone that may join another. */
  private stand(): void {
    if (!this.local) return;
    this.halt(''); // while still seated: the room's faces are the room's to clear
    this.local = null;
    this.seated = '';
    this.link = 'idle';
    this.view = null;
    this.room = '';
    this.me = loadMe(this.game);
  }

  /** Joins a room by code and name (a new attempt: an unknown code is reported, not retried unless `waitHost`). */
  join(code: string, name: string, opts?: { waitHost?: boolean }): void {
    if (this.local) this.leave();
    // An id belongs to one room: nobody who met it in another can sit on it here.
    const pid = this.me && (this.me.code || this.me.of) === code ? this.me.pid : newPid();
    this.halt(''); // a fresh peer, on the broker chosen now
    this.waitHostUntil = opts?.waitHost ? Date.now() + 12_000 : 0;
    this.setMe({ pid, name, code, of: code, joined: false });
    this.room = code;
    this.view = null;
    this.start();
  }

  /** Back into the room this phone was in (after a reload). */
  rejoin(): void {
    if (this.me?.code && this.link === 'idle') {
      this.room = this.me.code;
      this.start();
    }
  }

  /** Takes the seat back from the tab that has it (which then stops in turn). */
  here(): void {
    if (this.elsewhere && this.me?.code) this.start();
  }

  /** Tells the host this player left (so they stop getting turns), stops trying and forgets the room (keeps the id and name for next time). */
  leave(): void {
    if (this.local) {
      this.write({ t: 'leave' });
      return this.stand();
    }
    if (this.conn?.open) this.write({ t: 'leave' });
    this.halt('', LEAVE_GRACE);
    this.link = 'idle';
    this.view = null;
    this.room = '';
    if (this.me) this.setMe({ ...this.me, of: this.me.code || this.me.of, code: '', joined: false });
  }

  /** Saves the room this phone was next in line for as its own, and stops being its guest. False: it cannot, and keeps looking for the host. */
  async inherit(): Promise<boolean> {
    const { spare, me } = this;
    this.takeOver = false;
    if (!spare || !me || this.local || !(await settleIn(this.game, me.pid, { ...spare, art: this.spareArt }))) {
      this.spare = null; // the next in line gets it
      return false;
    }
    const ack = !!this.conn?.open;
    if (ack) this.write({ t: 'took' });
    this.halt('', ack ? LEAVE_GRACE : 0);
    this.link = 'idle';
    this.view = null;
    this.room = '';
    this.setMe({ ...me, of: me.code || me.of, code: '', joined: false });
    return true;
  }

  /** Whether the room has been silent long enough for this phone to take it over: only while it is itself online and awake. */
  private succeed(): void {
    if (this.link !== 'lost' || !this.lostAt || !this.spare || !this.peer?.open) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (Date.now() - this.lostAt >= (this.missing ? QUIET_MS : SILENT_MS) + this.spare.rank * NEXT_MS) this.takeOver = true;
  }

  /** Sends a game message; kept and re-sent after a reconnect until a view shows it arrived. */
  send(msg: Out): void {
    this.outbox.push(msg);
    this.write(msg);
  }

  /** Sends a message that need not survive a dropped link (e.g. asking for a drawing). */
  ask(msg: Out): void { this.write(msg); }

  /** Time left on the current timer, counted down locally from what the host last sent. */
  left(now: number): number | null {
    const v = this.view;
    if (!v || v.left === null) return null;
    return v.paused ? v.left : Math.max(0, v.left - (now - this.viewAt));
  }

  private start(): void {
    this.elsewhere = false;
    this.stopped = '';
    this.trouble = '';
    this.attempts = 0;
    this.missing = 0;
    this.outbox = [];
    this.link = 'joining';
    this.watchdog ??= setInterval(() => this.check(), 2000);
    const seq = ++this.startSeq;
    if (shouldWaitForTurn()) {
      this.waitingTurn = true;
      void awaitTurnServers().then(() => {
        if (this.startSeq !== seq || this.link === 'stopped' || this.link === 'idle') return;
        this.waitingTurn = false;
        this.connect();
        warmTurnServers(() => patchPeerIce(this.peer));
      });
    } else {
      this.waitingTurn = false;
      this.connect();
      warmTurnServers(() => patchPeerIce(this.peer));
    }
  }

  /** Stops trying; the old link and peer close now, or after `grace` ms so a last message gets out. */
  private halt(why: string, grace = 0): void {
    this.startSeq++;
    this.waitingTurn = false;
    this.stopped = why;
    this.trouble = '';
    this.sign = null;
    this.ticket = '';
    this.waitHostUntil = 0;
    this.sent = null;
    this.spare = null;
    this.spareArt = {};
    this.lostAt = 0;
    this.takeOver = false;
    if (this.link !== 'idle' && !this.seated) showRoomFaces(null);
    this.link = 'stopped';
    if (this.retry) clearTimeout(this.retry);
    if (this.watchdog) clearInterval(this.watchdog);
    if (this.probe) clearTimeout(this.probe);
    this.probe = null;
    this.retry = null;
    this.watchdog = null;
    const conn = this.conn;
    const peer = this.peer;
    this.conn = null;
    this.peer = null;
    const shut = () => { conn?.close(); peer?.destroy(); };
    if (grace && conn) setTimeout(shut, grace);
    else shut();
  }

  private setMe(m: Me): void {
    this.me = m;
    save(`${this.game}:me`, m);
  }

  private forget(): void {
    if (this.me) this.setMe({ ...this.me, of: this.me.code || this.me.of, code: '', joined: false });
    else remove(`${this.game}:me`);
  }

  private write(msg: object): void {
    if (this.local) return this.local(msg);
    try {
      if (this.conn?.open) for (const m of toWire(msg, newPid)) void this.conn.send(m);
    } catch { /* the watchdog reconnects */ }
  }

  // --- connecting ---

  private connect(): void {
    if (!this.me?.code) return;
    if (this.peer && !this.peer.destroyed) {
      if (this.peer.open) this.dial();
      else if (this.peer.disconnected) { try { this.peer.reconnect(); } catch { this.fresh(); } }
      return;
    }
    this.fresh();
  }

  private fresh(): void {
    this.peer?.destroy();
    if (!this.trouble) this.trouble = 'Connecting to the online service…';
    const peer = makePeer(null, peerOptions());
    this.peer = peer;
    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.trouble = '';
      this.dial();
    });
    peer.on('disconnected', () => {
      if (this.peer !== peer || this.link === 'live') return;
      this.trouble = BROKER_TROUBLE;
      this.later();
    });
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const kind = classify(err);
      if (kind === 'no-host' && !this.me?.joined) {
        if (Date.now() < this.waitHostUntil) {
          this.trouble = 'Waiting for the host to open the new game…';
          this.later();
          return;
        }
        this.halt(`No game with code ${this.me?.code}. Check the game and the code with the host.`);
        return;
      }
      if (kind === 'broker') this.trouble = BROKER_TROUBLE;
      else if (kind === 'no-host') {
        // The host screen is gone for good (closed while this phone was away): stop, but keep
        // the room so the start screen can still offer to rejoin.
        if (++this.missing >= GIVE_UP_AFTER) {
          this.halt("Can't find the host any more. The game may have ended.");
          return;
        }
        this.trouble = 'Waiting for the host to come back online…';
      }
      this.later();
    });
  }

  private dial(): void {
    if (!this.peer || !this.me) return;
    const old = this.conn;
    this.conn = null;
    old?.close();
    const conn = this.peer.connect(hostPeerId(this.game, this.me.code), { reliable: true, serialization: 'json' });
    this.conn = conn;
    this.parts = new Assembler();
    this.enrolled = false;
    this.sign = null;
    const timeout = setTimeout(() => {
      if (this.conn === conn && !conn.open) this.lose(conn, 'Connection to the host timed out. Retrying…');
    }, DIAL_TIMEOUT);
    conn.on('open', () => {
      clearTimeout(timeout);
      if (this.conn !== conn || !this.me) return;
      this.heard = Date.now();
      this.trouble = '';
      this.write({ t: 'hello', proto: ROOM_PROTO, pid: this.me.pid, name: this.me.name, keys: 1, tickets: 1, device: deviceKind, ...(ownFace() ? { face: ownFace() } : {}), ...(this.ticket ? { held: 1 } : {}) });
    });
    conn.on('data', (raw) => {
      if (this.conn !== conn) return;
      const msg = this.parts.take(raw);
      if (msg && typeof msg === 'object' && typeof (msg as { t?: unknown }).t === 'string') this.receive(msg as { t: string });
    });
    conn.on('close', () => this.lose(conn));
    conn.on('error', () => this.lose(conn));
  }

  private lose(conn: DataConnection, reason?: string): void {
    if (this.conn !== conn) return;
    this.trouble = reason || this.trouble || 'Connection to the host dropped. Retrying…';
    this.conn = null;
    this.sign = null;
    conn.close();
    this.later();
  }

  /** Tries again after a growing pause (1, 2, 4, then every 8 s). */
  private later(): void {
    if (this.link === 'stopped' || this.link === 'idle' || this.retry) return;
    if (this.link === 'live') { this.link = 'lost'; this.lostAt = Date.now(); }
    this.retry = setTimeout(() => { this.retry = null; this.connect(); }, backoff(this.attempts++));
  }

  /** The phone is back, `slept` ms after it went to the background: a dropped link is redialled at once, and one that seems up has to show it soon. */
  private awake(slept: number): void {
    if (this.waitingTurn) return;
    if ((this.link === 'lost' || this.link === 'joining') && !this.conn?.open) {
      if (slept > STALE_SLEEP) { this.peer?.destroy(); this.peer = null; }
      this.now();
      return;
    }
    const conn = this.conn;
    if (this.link !== 'live' || !conn || Date.now() - this.heard <= PING_MS) return;
    const heard = this.heard;
    if (this.probe) clearTimeout(this.probe);
    this.probe = setTimeout(() => {
      this.probe = null;
      if (this.conn !== conn || this.heard !== heard) return;
      this.lose(conn, 'Reconnecting…');
      if (slept > STALE_SLEEP) { this.peer?.destroy(); this.peer = null; }
      this.now();
    }, WAKE_WAIT);
  }

  /** Right now, e.g. when the phone is unlocked. */
  private now(): void {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.attempts = 0;
    this.connect();
  }

  /**
   * A link that went quiet (phone slept, Wi-Fi changed) is dropped and redialled, a sign with it. So
   * is a handshake the host never finished: open (`heard` set then), but no welcome or sign since.
   * Before `open` the dial's own DIAL_TIMEOUT watches it.
   */
  private check(): void {
    if (this.waitingTurn) return;
    this.succeed();
    const conn = this.conn;
    if (!conn) return;
    const handshake = (this.link === 'joining' || this.link === 'lost') && conn.open;
    if ((this.link === 'live' || this.sign || handshake) && Date.now() - this.heard > LINK_TIMEOUT) {
      this.lose(conn, 'The host stopped responding. Retrying…');
    }
  }

  /**
   * Shows the host that this phone has its seat's key, without sending it: one proof for each key it
   * may be; `held`: of the ticket it was sent with its sign instead.
   */
  private async prove(room: unknown, nonce: unknown, held: boolean): Promise<void> {
    const conn = this.conn;
    if (!isKey(room) || !isKey(nonce)) return;
    const { here, there } = ends(conn?.peerConnection);
    const secrets = held ? [this.ticket].filter(isKey) : this.keys.get(room);
    const macs = await Promise.all(secrets.map((key) => proofOf(key, { room, nonce, host: there, phone: here })));
    if (conn && this.conn === conn) this.write({ t: 'proof', macs });
  }

  /** A new seat: makes its key and sends it, this once. */
  private enrol(room: unknown): void {
    if (this.enrolled || !isKey(room)) return;
    this.enrolled = true;
    this.write({ t: 'key', key: this.keys.make(room) });
  }

  private receive(msg: { t: string; proto?: unknown; pid?: unknown; v?: unknown; why?: unknown; ask?: unknown; room?: unknown; nonce?: unknown; moved?: unknown; faces?: unknown; i?: unknown; ticket?: unknown; held?: unknown; id?: unknown; d?: unknown; by?: unknown; game?: unknown; code?: unknown }): void {
    this.heard = Date.now();
    switch (msg.t) {
      case 'ping': this.write({ t: 'pong' }); break;
      case 'prove': void this.prove(msg.room, msg.nonce, msg.held === 1); break;
      case 'enrol': this.enrol(msg.room); break;
      case 'sign':
        if (!signAt(msg.i)) break;
        this.sign = signAt(msg.i);
        this.ticket = isKey(msg.ticket) ? msg.ticket : '';
        break;
      case 'welcome':
        if (msg.proto !== undefined && msg.proto !== ROOM_PROTO) {
          this.halt(VERSION_MISMATCH);
          this.forget();
          break;
        }
        if (!this.local && this.me && typeof msg.pid === 'string') this.setMe({ ...this.me, pid: msg.pid, joined: true });
        if (this.link !== 'lost' && !this.local) showRoomFaces([]); // the host says who picked what right after, if anyone did
        // Another host may have missed the very last thing this phone sent: its view says what counts.
        if (typeof msg.by === 'string' && msg.by !== this.by) { this.by = msg.by; this.sent = null; }
        this.link = 'live';
        this.lostAt = 0;
        this.waitHostUntil = 0;
        this.sign = null;
        this.ticket = '';
        this.trouble = '';
        this.attempts = 0;
        this.missing = 0;
        this.replay = true; // the host sends a view right after: replay what still applies then
        break;
      case 'view': {
        const v = viewOf<V>(msg.v, this.hooks.valid);
        if (!v) break;
        this.view = v;
        this.viewAt = Date.now();
        this.outbox = this.outbox.filter((m) => this.hooks.keep(m, v));
        if (this.replay) {
          this.replay = false;
          for (const m of this.outbox) this.write(m);
        }
        break;
      }
      case 'spare': {
        if (this.local || !this.me) break;
        const spare = readSpare(msg as Record<string, unknown>);
        if (spare && spare.game.code === this.me.code) this.spare = spare;
        break;
      }
      case 'spareArt': if (!this.local && typeof msg.id === 'string') this.spareArt[msg.id] = msg.d; break;
      case 'yours': if (this.spare) this.takeOver = true; break;
      case 'faces': showRoomFaces(msg.faces); break;
      case 'replaced': // said on the connection this page uses now; an old one it redialled from is not heard
        // Moved: stops, saving nothing (another tab of this browser may be the new phone, sharing the saved player).
        this.halt(msg.moved === 1 ? MOVED : ELSEWHERE);
        this.elsewhere = msg.moved !== 1;
        break;
      case 'reject':
        if (this.local) return this.stand();
        this.halt(msg.ask === 1 ? ASK_HOST : typeof msg.why === 'string' ? msg.why : '');
        this.forget();
        break;
      case 'ended':
        if (this.local) return this.stand();
        this.halt('The host ended the game. Thanks for playing!');
        this.forget();
        break;
      case 'switch': {
        if (this.local) break;
        const nextGame = typeof msg.game === 'string' && hasGame(msg.game) ? msg.game : null;
        const nextCode = typeof msg.code === 'string' && isCode(msg.code) ? msg.code : null;
        if (!nextGame || !nextCode) break;
        const myName = this.me?.name ?? '';
        const spectator = isSpectatorJoin(myName);
        saveAutoJoin({
          game: nextGame,
          code: nextCode,
          name: spectator ? SPECTATOR_JOIN_NAME : myName,
          spectator,
          at: Date.now(),
        });
        this.leave();
        if (typeof location !== 'undefined' && typeof history !== 'undefined') {
          void import('../router.svelte').then(({ go }) => go(`/${nextGame}/join?code=${nextCode}`));
        }
        break;
      }
      default: this.hooks.other?.(msg);
    }
  }
}
