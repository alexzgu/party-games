// The host screen's side of an own-phones room: one PeerJS peer under the room's id, a link to
// each phone, pings, and the hello/welcome/reject/ended handshake. The game decides who may join
// and what each message means (`HostHooks`), seats.ts whose seat it is; this only moves messages. Big messages travel as
// parts (parts.ts) both ways. A seat run on this screen (a bot, `seat`) joins, is sent and acts
// exactly as a phone would, through the same hooks; only the wire is skipped.
import type { GameId } from '../../app.config';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { BROKER_TROUBLE, LINK_TIMEOUT, PING_MS, backoff, classify, makePeer } from './net';
import { awaitTurnServers, patchPeerIce, peerOptions, shouldWaitForTurn, warmTurnServers } from './broker';
import { hostPeerId, newCode, newPid } from './code';
import { registerRoom, roomTokenFor, saveSwitchCode, takeSwitchCode, unregisterRoom } from './directory';
import { Assembler, toWire } from './parts';
import { PASS_TIMEOUT_MS, inLine, savedRoom, settled } from './handover';
import { ASK_HOST, Desk, KeyRing, REMOVED, SeatBook, ends, type Hello, type Recovery, type Seat } from './seats';
import { own, release } from './owner';
import { deviceKind, isDeviceKind, type DeviceKind } from '../device';
import { isSpectatorJoin, running } from './roles';
import { showDevices } from './devices.svelte';
import { isFace } from '../faces';
import { ownFace, showRoomFaces, type RoomFaces } from '../faces.svelte';

export type HostStatus = 'connecting' | 'open' | 'trouble';

/** Transport protocol version exchanged in hello/welcome handshakes. */
export const ROOM_PROTO = 1;
/** Shown when a phone and host speak different explicit protocol versions. */
export const VERSION_MISMATCH = 'Different app versions — tap Update on the main menu';

const HELLO_TIMEOUT = 10000;
/** How often the next in line gets the room as it is now. */
const SPARE_MS = 1000;
/** How long whoever holds this room's code gets to say which room it runs. */
const WHO_MS = 6000;
/** A gap between ping ticks longer than this means the host screen slept (timers were frozen). */
export const SLEEP_GAP = PING_MS * 2.5;

/** A message as JSON carries it (what a phone would send or get), or null. */
const wire = (msg: unknown): unknown => { try { return JSON.parse(JSON.stringify(msg)); } catch { return null; } };
const str = (x: unknown, max: number): x is string => typeof x === 'string' && x.length <= max;
/** A player id a phone may use: the games keep their records by it, so never a name every object has. */
const goodPid = (pid: string) => /^[\w-]{1,64}$/.test(pid) && !(pid in {});

/** Marks a seat run on this screen in every list of players; a phone's name may not start with it. */
export const BOT_MARK = '🤖';
/** How the id of a seat run on this screen starts; no phone may use such an id. */
export const BOT_PID = 'bot-';
/** A phone's name without the bot mark (and the emoji variation selector that may follow it). */
export const unmarked = (name: string) => name.replace(/^(?:\s|🤖|\uFE0F)+/u, '');
const MARK_ONLY = 'Pick a name without 🤖 (it marks bots).';
const BAD_PID = 'This phone cannot join. Reload the page and try again.';
const BOT_SEAT = 'That name is already in use. Pick another name.';

/** A pretend phone run by this screen: it gets what a phone would get, as it would read it off the link. */
export interface LocalSeat { deliver(msg: { t: string; [k: string]: unknown }): void }

export interface HostHooks {
  /** A phone says hello: the seat it would get, or why it may not join. Asked more than once; only `then` changes the game. */
  hello(pid: string, name: string, online: ReadonlySet<string>): Seat | { error: string };
  /** Any other message from a welcomed phone, as received; the game checks its shape. */
  message(pid: string, raw: unknown): void;
  /** The player tapped "Leave room" on their phone: they stop getting turns. */
  left(pid: string): void;
  /**
   * Whether the game knows this player id: a row (a lobby drops one who leaves), or removed, or gone
   * and free to come back.
   */
  known(pid: string): boolean;
  /** The code is taken on the broker: whether the room is still an empty lobby that may take another; else this one is retried. */
  vacant(): boolean;
  /** The room has a new code (and is a new room: `room` has changed). */
  move(code: string): void;
  /** The drawings a new host would need, by id (a drawing game). */
  art?(): Readonly<Record<string, unknown>>;
}

export class HostLink {
  status = $state<HostStatus>('connecting');
  trouble = $state('');
  online = $state.raw<ReadonlySet<string>>(new Set());
  /** The seat the host opened for a new phone, and whether one asks for it now; or why it closed. */
  recovery = $state.raw<Recovery | null>(null);
  /** Another tab on this device has this game's room: this one hosts nothing. */
  elsewhere = $state(false);
  /** Who the room goes to if this device leaves it, '' for nobody. */
  heir = $state('');
  /** The room is on another device now (passed on, or taken over while this one was away). */
  passed = $state(false);

  private sparer: ReturnType<typeof setInterval> | null = null;
  /** What each phone in line already has of the room. */
  private spared = new WeakMap<DataConnection, { was: string; art: Map<string, unknown> }>();
  private ring: KeyRing;
  /** The player on this device, if any. */
  private self: { pid: string; name: string } | null = null;
  private asking = false;
  /** The room is being passed on: this device no longer speaks for it. */
  private leaving = false;
  /** The successor pid currently expected to acknowledge a voluntary handover with `{ t: 'took' }`. */
  private passingTo = '';
  private passTimer: ReturnType<typeof setTimeout> | null = null;
  /** Sent with each welcome in a room this device took over, else ''. */
  private by = '';

  private code = '';
  /** Last room code registered in the Worker's ephemeral directory (cleared on close/switch). */
  private registeredCode = '';
  /** True while switching this room to another game so `close()` skips `ended` and `unregisterRoom`. */
  private switching = false;
  private peer: Peer | null = null;
  private links = new Map<string, DataConnection>();
  private pidOf = new Map<DataConnection, string>();
  private heard = new Map<DataConnection, number>();
  private parts = new Map<DataConnection, Assembler>();
  /** What each connection's hello said it is; an older page says nothing. */
  private kinds = new Map<DataConnection, DeviceKind>();
  /** Connections whose hello included `proto` (echoed back on welcome). */
  private protos = new Set<DataConnection>();
  /** The emoji each player picked, by player id, with the name they joined under; kept while they are away. */
  private faces = new Map<string, RoomFaces[number]>();
  /** The name and emoji in each connection's hello, until it is seated. */
  private asked = new Map<DataConnection, RoomFaces[number]>();
  private locals = new Map<string, LocalSeat>();
  private pinger: ReturnType<typeof setInterval> | null = null;
  /** When the last ping tick ran, to notice a screen that slept between ticks. */
  private lastTick = 0;
  /** Until then nobody is dropped for silence: phones get a fresh LINK_TIMEOUT after the screen wakes. */
  private wakeGraceUntil = 0;
  private onVisible: (() => void) | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private attempts = 0;
  private openSeq = 0;
  /** The code is taken and the room is leaving it: nobody is let in until the new peer is up. */
  private moving = false;
  /** This tab alone has the saved room (owner.ts). */
  private sure = false;
  private book: SeatBook;
  private desk: Desk<DataConnection>;

  constructor(readonly game: string, private hooks: HostHooks) {
    this.book = new SeatBook(game);
    this.ring = new KeyRing(game);
    this.desk = new Desk(this.book, {
      resolve: (pid, name) => this.resolve(pid, name),
      known: (pid) => this.hooks.known(pid),
      ends: (conn) => ends(conn.peerConnection),
      send: (conn, msg) => this.write(conn, msg),
      refuse: (conn, why, ask) => this.refuse(conn, why, ask),
      admit: (conn, seat, moved) => this.admit(conn, seat, moved),
      show: (now) => { this.recovery = now; },
    });
  }

  /** The room's id, saved with its game. */
  get room(): string { return this.book.room; }
  /** The room's code, and the player this device seats. */
  get at(): string { return this.code; }
  get mine(): { pid: string; name: string } | null { return this.self; }

  /** Whether this tab may open the game's saved room (owner.ts); asked before `open`. */
  async own(): Promise<boolean> {
    const owner = await own(this.game);
    this.elsewhere = owner === 'taken';
    this.sure = owner === 'mine';
    return owner !== 'taken';
  }

  /**
   * Registers the room on the broker under its code and starts pinging; `saved`: a saved game's room
   * id (its seats' keys), or empty. A tab not sure it alone has the room (no Web Locks) keeps the
   * room's id and who was removed, but trusts no saved key: another tab may have written them.
   */
  open(code: string, saved: string): void {
    const switched = takeSwitchCode(this.game);
    const activeCode = switched ?? code;
    this.code = activeCode;
    this.registeredCode = '';
    this.switching = false;
    this.passed = false;
    this.leaving = false;
    this.passingTo = '';
    if (this.passTimer) clearTimeout(this.passTimer);
    this.passTimer = null;
    this.by = saved && settled.room === saved ? settled.by : '';
    this.sparer ??= setInterval(() => this.spare(), SPARE_MS);
    this.faces.clear();
    showRoomFaces([]);
    this.book.open(saved, this.sure);
    if (switched && switched !== code) this.hooks.move(switched);
    this.stopPeer();
    if (shouldWaitForTurn()) {
      const seq = ++this.openSeq;
      this.status = 'connecting';
      void awaitTurnServers().then(() => {
        if (this.openSeq !== seq) return;
        this.connect();
        warmTurnServers(() => patchPeerIce(this.peer));
      });
    } else {
      this.connect();
      warmTurnServers(() => patchPeerIce(this.peer));
    }
    if (!this.pinger) {
      this.lastTick = Date.now();
      this.pinger = setInterval(() => this.ping(), PING_MS);
    }
    if (!this.onVisible && typeof document !== 'undefined') {
      this.onVisible = () => { if (document.visibilityState === 'visible') this.woke(); };
      document.addEventListener('visibilitychange', this.onVisible);
    }
  }

  /** Sends a message to one phone, if it is online. */
  send(pid: string, msg: object): void {
    const conn = this.links.get(pid);
    if (conn) this.write(conn, msg);
    else if (this.locals.has(pid)) this.deliver(pid, msg);
  }

  /** The phones online now (seats run on this screen included). */
  pids(): string[] { return [...this.links.keys(), ...this.locals.keys()]; }

  /** Seats a pretend phone run by this screen: it says hello like a phone, under the same rules. */
  seat(pid: string, name: string, seat: LocalSeat): { pid: string } | { error: string } {
    const res = this.hooks.hello(pid, name, this.online);
    if ('error' in res) return res;
    // A seat run here only ever takes its own id, never someone else's (an offline player's by name).
    if (res.pid !== pid) return { error: BOT_SEAT };
    this.locals.set(res.pid, seat);
    if (!pid.startsWith(BOT_PID)) { this.self = { pid, name }; running.add(pid); }
    this.refresh();
    this.face(res.pid, name, pid.startsWith(BOT_PID) ? '' : ownFace());
    this.deliver(res.pid, { t: 'welcome', pid: res.pid });
    res.then();
    return { pid: res.pid };
  }

  /** A message from a seat run on this screen, read exactly as one from a phone. */
  act(pid: string, msg: object): void {
    if (!this.locals.has(pid)) return;
    const m = wire(msg) as { t?: unknown } | null;
    if (!m || typeof m !== 'object' || m.t === 'hello' || m.t === 'pong') return;
    if (m.t !== 'leave') return this.hooks.message(pid, m);
    this.unseat(pid);
    this.hooks.left(pid);
  }

  /** Whether the host removed this player from the room. */
  removed(pid: string): boolean { return this.book.kicked(pid); }

  /** Opens a player's seat to a new phone for a minute (the host has checked who it is). */
  recoverSeat(pid: string, name: string): void {
    if (!pid.startsWith(BOT_PID) && !this.locals.has(pid) && !this.removed(pid)) this.desk.recover(pid, name);
  }

  /** The host's Yes or No for the one phone asking for the open seat. */
  answer(yes: boolean): void { this.desk.answer(yes); }

  /** Closes recovery, or puts away the note on why it closed. */
  stopRecovery(): void { this.desk.stop(); }

  /** Removes a player for good: tells their phone why, stops listening to it and closes its link. */
  remove(pid: string, why: string): void {
    if (this.locals.has(pid)) {
      this.deliver(pid, { t: 'reject', why });
      this.unseat(pid);
      return;
    }
    this.book.kick(pid);
    this.face(pid, '', '');
    this.desk.kick(pid);
    const conn = this.links.get(pid);
    if (conn) this.refuse(conn, why);
  }

  /** Re-registers the room on the broker now chosen in Connection settings. Phones rejoin through the new QR code. */
  rebroker(): void {
    this.stopPeer();
    this.connect();
  }

  /**
   * Switches the room to another game under the same 4-letter code: registers `(code, nextGame)` in
   * the room directory, stores a short-lived handoff code for the next host, and broadcasts
   * `{ t: 'switch', game, code }` to every connected phone (players and spectators).
   */
  switchGame(nextGame: GameId): string {
    const code = this.code;
    if (!code || nextGame === this.game) return `#/${nextGame}/host`;
    this.switching = true;
    saveSwitchCode(nextGame, code);
    void registerRoom(code, nextGame);
    for (const conn of this.links.values()) this.write(conn, { t: 'switch', game: nextGame, code });
    return `#/${nextGame}/host`;
  }

  /** Tells every phone the game ended and closes the room. */
  close(): void {
    const wasSwitching = this.switching;
    const wasLeaving = this.leaving;
    const reg = this.registeredCode;
    this.switching = false;
    this.registeredCode = '';
    // Passed on, handing over, or switching games, the room goes on elsewhere: never tell phones the game ended.
    for (const conn of this.links.values()) {
      if (this.passed) conn.close();
      else if (!wasSwitching && !wasLeaving) this.write(conn, { t: 'ended' });
    }
    for (const pid of this.locals.keys()) this.deliver(pid, { t: 'ended' });
    this.locals.clear();
    if (this.self) running.delete(this.self.pid);
    this.self = null;
    this.heir = '';
    this.leaving = false;
    this.passingTo = '';
    if (this.passTimer) clearTimeout(this.passTimer);
    this.passTimer = null;
    if (this.sparer) clearInterval(this.sparer);
    this.sparer = null;
    this.faces.clear();
    showRoomFaces(null);
    const peer = this.peer;
    this.peer = null;
    setTimeout(() => peer?.destroy(), 600);
    this.stopPeer();
    this.book.close();
    release(this.game);
    if (!wasSwitching && !this.passed && !wasLeaving && reg) void unregisterRoom(reg);
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    if (this.onVisible && typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    this.onVisible = null;
    this.wakeGraceUntil = 0;
    this.status = 'connecting';
    this.trouble = '';
  }

  /** Passes the room on now to whoever is next in line; this device then joins it as a player. */
  passOn(): void {
    const heir = this.heir;
    const conn = this.links.get(heir);
    if (!conn || this.leaving) return;
    this.spare();
    this.leaving = true;
    this.passingTo = heir;
    this.write(conn, { t: 'yours' });
    // Wait for the successor's `{ t: 'took' }` ack, or release after fallback timeout so handover never hangs.
    this.passTimer = setTimeout(() => this.finishPass(), PASS_TIMEOUT_MS);
  }

  private finishPass(): void {
    if (!this.leaving) return;
    if (this.passTimer) clearTimeout(this.passTimer);
    this.passTimer = null;
    this.passingTo = '';
    this.leaving = false;
    this.stopPeer();
    this.passed = true;
  }

  /** Keeps the next in line stocked with the room as it is now (handover.ts); each gets only what changed. */
  private spare(): void {
    if (this.passed || this.moving) return;
    let now = savedRoom(this.game);
    const line = now && now.game.room === this.room ? inLine(now.game, (pid) => this.links.has(pid) && !this.removed(pid)) : [];
    if (this.heir !== (line[0] ?? '')) this.heir = line[0] ?? '';
    if (!line.length) return;
    // The player on this device gets a key too, to prove its seat with to whoever runs the room later.
    if (this.self && !this.book.key(this.self.pid)) {
      this.book.bind(this.self.pid, this.ring.make(this.room));
      now = savedRoom(this.game);
    }
    const spareCode = typeof now?.game.code === 'string' ? now.game.code : this.code;
    const token = roomTokenFor(spareCode);
    const extra = token ? { token } : {};
    const was = JSON.stringify({ ...now, ...extra });
    line.forEach((pid, rank) => {
      const conn = this.links.get(pid)!;
      const had = this.spared.get(conn) ?? { was: '', art: new Map<string, unknown>() };
      this.spared.set(conn, had);
      for (const [id, d] of Object.entries(this.hooks.art?.() ?? {})) {
        if (had.art.get(id) === d) continue;
        had.art.set(id, d);
        this.write(conn, { t: 'spareArt', id, d });
      }
      if (had.was === rank + was) return;
      had.was = rank + was;
      this.write(conn, { t: 'spare', rank, ...now, ...extra });
    });
  }

  private unseat(pid: string): void {
    this.locals.delete(pid);
    running.delete(pid);
    if (this.self?.pid === pid) this.self = null;
    this.refresh();
  }

  /** The code is taken: by this same room on another device (then this one is no longer its host), or by a leftover that will go. */
  private contest(): void {
    if (this.asking) return;
    this.asking = true;
    const peer = makePeer(null, peerOptions());
    const done = (here: boolean) => {
      if (!this.asking) return;
      this.asking = false;
      clearTimeout(timer);
      setTimeout(() => peer.destroy(), 0);
      if (here && this.peer) { this.stopPeer(); this.passed = true; }
    };
    const timer = setTimeout(() => done(false), WHO_MS);
    peer.on('error', () => done(false));
    peer.on('open', () => {
      const conn = peer.connect(hostPeerId(this.game, this.code), { reliable: true, serialization: 'json' });
      conn.on('open', () => { void conn.send({ t: 'who' }); });
      conn.on('data', (m) => { if ((m as { t?: unknown }).t === 'room') done((m as { room?: unknown }).room === this.room); });
    });
  }

  private stopPeer(): void {
    this.openSeq++;
    const peer = this.peer;
    this.peer = null;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.attempts = 0;
    peer?.destroy();
    this.links.clear();
    this.pidOf.clear();
    this.heard.clear();
    this.parts.clear();
    this.kinds.clear();
    this.protos.clear();
    this.asked.clear();
    this.desk.clear();
    this.refresh();
  }

  /** Online: every phone with a link, and every seat run here. */
  private refresh(): void {
    this.online = new Set([...this.links.keys(), ...this.locals.keys()]);
    const on = new Map<string, DeviceKind>();
    for (const [pid, conn] of this.links) { const kind = this.kinds.get(conn); if (kind) on.set(pid, kind); }
    for (const pid of this.locals.keys()) if (!pid.startsWith(BOT_PID)) on.set(pid, deviceKind);
    showDevices(on);
  }

  /** Notes the emoji a player picked ('': none, or gone) and, when that changes anything, tells the room. */
  private face(pid: string, name: string, face: string): void {
    const was = this.faces.get(pid);
    if (face ? was?.[0] === name && was[1] === face : !was) return;
    if (face) this.faces.set(pid, [name, face]);
    else this.faces.delete(pid);
    showRoomFaces([...this.faces.values()]);
    for (const conn of this.links.values()) this.tellFaces(conn);
  }

  private tellFaces(conn: DataConnection): void { this.write(conn, { t: 'faces', faces: [...this.faces.values()] }); }

  /** What a seat run here receives: a copy as it would come off the wire, a moment later. */
  private deliver(pid: string, msg: object): void {
    const seat = this.locals.get(pid);
    const copy = wire(msg) as { t: string } | null;
    if (seat && copy) queueMicrotask(() => seat.deliver(copy));
  }

  private connect(): void {
    this.status = 'connecting';
    this.moving = false;
    const peer = makePeer(hostPeerId(this.game, this.code), peerOptions());
    this.peer = peer;
    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.status = 'open';
      this.trouble = '';
      this.attempts = 0;
      this.registeredCode = this.code;
      void registerRoom(this.code, this.game);
    });
    peer.on('connection', (conn) => { if (this.peer === peer) this.accept(conn); });
    peer.on('disconnected', () => this.recover(peer));
    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      const kind = classify(err);
      if (kind === 'no-host' || (kind === 'other' && peer.open)) return; // one phone's link failed, not the room
      if (kind === 'broker') { this.status = 'trouble'; this.trouble = BROKER_TROUBLE; }
      // PeerJS reports a taken id before it destroys (or, once registered, disconnects) the peer.
      // A new code means a new peer: make sure this one is gone, so the retry registers that code.
      if (kind === 'taken') {
        if (this.hooks.vacant()) {
          this.moving = true;
          this.desk.clear();
          this.book.fork(); // before the game is saved under its new code
          this.code = newCode();
          this.hooks.move(this.code);
          setTimeout(() => {
            if (this.peer !== peer) return; // closed, or moved to another peer, meanwhile
            if (!peer.destroyed) peer.destroy();
            this.recover(peer);
          }, 0);
        } else this.contest();
      }
      this.recover(peer);
    });
  }

  /** Lost the broker: reconnect the same peer (phone links survive), or start a new one once it is gone. */
  private recover(peer: Peer): void {
    if (this.peer !== peer || this.retry) return;
    if (!peer.destroyed && !peer.disconnected) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      if (this.peer !== peer) return;
      if (peer.destroyed) this.connect();
      else if (peer.disconnected) {
        try { peer.reconnect(); } catch { peer.destroy(); this.connect(); }
      }
    }, backoff(this.attempts++));
  }

  private accept(conn: DataConnection): void {
    this.heard.set(conn, Date.now());
    this.parts.set(conn, new Assembler());
    conn.on('data', (raw) => this.receive(conn, raw));
    conn.on('close', () => this.drop(conn, true));
    conn.on('error', () => this.drop(conn, true));
    this.deadline(conn);
  }

  /** A phone without a seat is closed after a while, unless wake grace or a seat request is active. */
  private deadline(conn: DataConnection, delay = HELLO_TIMEOUT): void {
    setTimeout(() => {
      if (this.pidOf.has(conn) || !this.heard.has(conn)) return;
      const now = Date.now();
      // The overdue deadline can run before either the wake event or the next ping.
      if (now - this.lastTick > SLEEP_GAP) this.woke();
      const grace = this.wakeGraceUntil - now;
      if (grace > 0) this.deadline(conn, grace);
      else if (this.desk.asking(conn)) this.deadline(conn);
      else this.cut(conn, true);
    }, delay);
  }

  /** Stops listening to a connection at once and closes it; `lost`: as if it had dropped by itself. */
  private cut(conn: DataConnection, lost = false): void {
    this.drop(conn, lost);
    conn.close();
  }

  /** `lost`: the connection dropped (no word from either side), so a phone getting a seat through recovery may come back to it. */
  private drop(conn: DataConnection, lost = false): void {
    this.desk.drop(conn, lost);
    const pid = this.pidOf.get(conn);
    this.pidOf.delete(conn);
    this.heard.delete(conn);
    this.parts.delete(conn);
    this.kinds.delete(conn);
    this.protos.delete(conn);
    this.asked.delete(conn);
    if (pid && this.links.get(pid) === conn) {
      this.links.delete(pid);
      this.refresh();
    }
  }

  private ping(): void {
    const now = Date.now();
    const gap = now - this.lastTick;
    this.lastTick = now;
    // The screen slept (iOS freezes timers in the background): the phones were not silent, this was.
    if (gap > SLEEP_GAP) return this.woke();
    const grace = now < this.wakeGraceUntil;
    for (const [conn, at] of this.heard) {
      if (!grace && now - at > LINK_TIMEOUT) { this.drop(conn, true); conn.close(); }
      else this.write(conn, { t: 'ping' });
    }
  }

  /**
   * The host screen is back from sleep or the background: every link gets a fresh LINK_TIMEOUT to
   * answer, starting with a ping now, instead of all being dropped for a silence that was ours.
   */
  private woke(): void {
    if (!this.pinger) return;
    const now = Date.now();
    this.lastTick = now;
    this.wakeGraceUntil = now + LINK_TIMEOUT;
    for (const conn of this.heard.keys()) {
      this.heard.set(conn, now);
      this.write(conn, { t: 'ping' });
    }
  }

  private write(conn: DataConnection, msg: object): void {
    try {
      if (conn.open) for (const m of toWire(msg, newPid)) void conn.send(m);
    } catch { /* the link is going; ping notices */ }
  }

  private receive(conn: DataConnection, raw: unknown): void {
    const msg = this.parts.get(conn)?.take(raw) as { t?: unknown; proto?: unknown; pid?: unknown; name?: unknown; keys?: unknown; tickets?: unknown; macs?: unknown; key?: unknown; held?: unknown; device?: unknown; face?: unknown } | null | undefined;
    if (!msg || typeof msg !== 'object') return;
    this.heard.set(conn, Date.now());
    if (msg.t === 'pong') return;
    if (msg.t === 'who') return void (this.leaving || this.write(conn, { t: 'room', room: this.room }));
    const pid = this.pidOf.get(conn);
    if (msg.t === 'hello' || msg.t === 'proof' || msg.t === 'key') {
      if (pid || this.moving) return; // seated already; or moving to a new code, where the phone asks again
      if (msg.t === 'proof') void this.desk.proof(conn, msg.macs);
      else if (msg.t === 'key') this.desk.key(conn, msg.key);
      // Never a ticket itself: a page that would send one is not sent one (it does not say `tickets`).
      else if (str(msg.pid, 64) && str(msg.name, 200)) {
        if (msg.proto !== undefined && msg.proto !== ROOM_PROTO) return this.refuse(conn, VERSION_MISMATCH);
        if (msg.proto === ROOM_PROTO) this.protos.add(conn);
        if (isDeviceKind(msg.device)) this.kinds.set(conn, msg.device);
        this.asked.set(conn, [unmarked(msg.name), isFace(msg.face) && !isSpectatorJoin(msg.name) ? msg.face : '']);
        this.hello(conn, msg.pid, msg.name, { keys: msg.keys === 1, tickets: msg.tickets === 1, held: msg.held === 1 });
      }
      return;
    }
    if (!pid) {
      if (msg.t === 'leave') this.desk.drop(conn); // Cancel on a phone still asking for a seat: whatever it had waiting ends
      return;
    }
    if (msg.t === 'took') {
      if (this.leaving && pid === this.passingTo) this.finishPass();
      return;
    }
    if (msg.t === 'leave') {
      this.cut(conn);
      this.desk.vacate(pid); // a Yes for this seat that a new phone has not used yet ends with it
      this.hooks.left(pid);
      if (!this.hooks.known(pid)) {
        this.book.bind(pid, undefined); // not known, no key: the record cannot grow without end
        this.face(pid, '', '');
      }
    } else this.hooks.message(pid, msg);
  }

  /** `page`: what the phone says it can do, and whether it holds a ticket from New phone (it proves it; the ticket is never sent). */
  private hello(conn: DataConnection, pid: string, raw: string, page: Hello): void {
    const name = unmarked(raw);
    if (!name.trim() && raw.trim()) return this.refuse(conn, MARK_ONLY);
    if (!goodPid(pid)) return this.refuse(conn, BAD_PID);
    if (pid.startsWith(BOT_PID)) return this.refuse(conn, BOT_SEAT); // a phone may not take a seat run here
    this.desk.hello(conn, pid, name, page);
  }

  /** The seat the game gives a phone now, unless it is run here or its player was removed. */
  private resolve(pid: string, name: string): Seat | { error: string } {
    const res = this.hooks.hello(pid, name, this.online);
    if ('error' in res) return res;
    if (!goodPid(res.pid)) return { error: BAD_PID }; // by name, a player saved before ids were checked
    if (this.locals.has(res.pid) || res.pid.startsWith(BOT_PID)) return { error: BOT_SEAT };
    return this.book.kicked(pid) || this.book.kicked(res.pid) ? { error: REMOVED } : res;
  }

  /** `ask`: the phone shows its own words for "ask the host". */
  private refuse(conn: DataConnection, why: string, ask = false): void {
    this.part(conn, { t: 'reject', why: ask ? ASK_HOST : why, ...(ask ? { ask: 1 } : {}) });
  }

  /** A last word: then nothing more is heard from the connection, and it closes once the word is out. */
  private part(conn: DataConnection, msg: object): void {
    this.write(conn, msg);
    this.drop(conn);
    setTimeout(() => conn.close(), 1500);
  }

  /**
   * The seat is this phone's: whatever held it before is told so and cut off; `moved`: it went to
   * another phone with a new key, not to a tab that proved the same one.
   */
  private admit(conn: DataConnection, seat: Seat, moved = false): void {
    if (!conn.open) return this.drop(conn);
    const old = this.links.get(seat.pid);
    if (old && old !== conn) this.part(old, { t: 'replaced', ...(moved ? { moved: 1 } : {}) });
    this.links.set(seat.pid, conn);
    this.pidOf.set(conn, seat.pid);
    this.refresh();
    this.write(conn, { t: 'welcome', ...(this.protos.has(conn) ? { proto: ROOM_PROTO } : {}), pid: seat.pid, ...(this.by ? { by: this.by } : {}) });
    const [name, face] = this.asked.get(conn) ?? ['', ''];
    const had = this.faces.size;
    const before = this.faces.get(seat.pid);
    this.face(seat.pid, name, face);
    // Told with everyone when this phone changed something; else it alone still has to hear.
    if (had && this.faces.get(seat.pid) === before) this.tellFaces(conn);
    seat.then();
  }
}
