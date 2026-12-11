// Who may sit where in an own-phones room. Each seat has a key that its phone made for this room;
// a phone coming back proves it has the key (an HMAC over a one-time value and the connection's
// own certificates, so it is no use on any other connection) and never sends it again. A phone
// that cannot prove a seat gets it only through recovery, which the host starts for that one seat;
// a phone partway through it that says it can (`tickets`) is sent a ticket, which it proves the same way after a redial.
// The room link (host-link, phone-link) carries the messages; everything about seats is decided here.
import { load, remove, trySave } from '../storage';

// --- keys and proofs ---

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** 128 random bits in hex: a seat's key, a room's id, a one-time value. */
export const newKey = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));
export const isKey = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{32}$/.test(x);

interface Described { currentLocalDescription?: { sdp: string } | null; currentRemoteDescription?: { sdp: string } | null }
/** Every certificate fingerprint a side's description names (a forged second one changes the whole). */
const prints = (d?: { sdp: string } | null): string =>
  [...new Set([...(d?.sdp ?? '').matchAll(/^a=fingerprint:(.*)$/gim)].map((m) => m[1].trim().toLowerCase()))].sort().join(',');
/** This connection's two ends, as WebRTC itself agreed them: what a proof is good for. Empty where there is none (tests). */
export const ends = (pc: Described | undefined): { here: string; there: string } =>
  ({ here: prints(pc?.currentLocalDescription), there: prints(pc?.currentRemoteDescription) });

/** What a proof is for: this room, this one-time value, and the channel between this host and this phone. */
export interface Challenge { room: string; nonce: string; host: string; phone: string }

/** Proof of having `key`; empty without a key or without crypto.subtle (plain http). */
export async function proofOf(key: string | undefined, c: Challenge): Promise<string> {
  if (!key || !globalThis.crypto?.subtle) return '';
  const bytes = (s: string) => new TextEncoder().encode(s);
  try {
    const k = await crypto.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(new Uint8Array(await crypto.subtle.sign('HMAC', k, bytes(JSON.stringify([c.room, c.nonce, c.host, c.phone])))));
  } catch { return ''; }
}

/** A picture a phone asking for a seat shows full screen, and the host's question shows beside it. */
export interface Sign { emoji: string; word: string }
const sign = (emoji: string, word: string): Sign => ({ emoji, word });
/** The pictures a request may get: easy to tell apart and to name. A message names one by its place here. */
export const SIGNS: readonly Sign[] = [
  sign('🐙', 'Octopus'), sign('🦒', 'Giraffe'), sign('🐘', 'Elephant'), sign('🦀', 'Crab'), sign('🐢', 'Turtle'),
  sign('🦋', 'Butterfly'), sign('🐝', 'Bee'), sign('🐧', 'Penguin'), sign('🦉', 'Owl'), sign('🦊', 'Fox'),
  sign('🐸', 'Frog'), sign('🐌', 'Snail'), sign('🦈', 'Shark'), sign('🐳', 'Whale'), sign('🦜', 'Parrot'),
  sign('🐍', 'Snake'), sign('🦔', 'Hedgehog'), sign('🐪', 'Camel'), sign('🐞', 'Ladybug'), sign('🦄', 'Unicorn'),
  sign('🍌', 'Banana'), sign('🍉', 'Watermelon'), sign('🍍', 'Pineapple'), sign('🍓', 'Strawberry'), sign('🥕', 'Carrot'),
  sign('🌽', 'Corn'), sign('🍄', 'Mushroom'), sign('🍕', 'Pizza'), sign('🍩', 'Donut'), sign('🧀', 'Cheese'),
  sign('🌵', 'Cactus'), sign('🌻', 'Sunflower'), sign('🌈', 'Rainbow'), sign('⚡', 'Lightning'), sign('⛄', 'Snowman'),
  sign('🔥', 'Fire'), sign('🌙', 'Moon'), sign('🚀', 'Rocket'), sign('🚲', 'Bicycle'), sign('⚓', 'Anchor'),
  sign('🎸', 'Guitar'), sign('🎈', 'Balloon'), sign('🎩', 'Top hat'), sign('👑', 'Crown'), sign('🏀', 'Basketball'),
];
/** The sign at `i` (as a message names it), or null for anything else. */
export const signAt = (i: unknown): Sign | null => (Number.isInteger(i) && (i as number) >= 0 && SIGNS[i as number]) || null;
/** A random whole number below `n`: from crypto where there is one. */
const below = (n: number): number =>
  globalThis.crypto ? crypto.getRandomValues(new Uint32Array(1))[0] % n : Math.floor(Math.random() * n);
/** Any sign but `last` (-1: none). */
export const drawSign = (last: number): number => {
  const i = below(SIGNS.length - (last < 0 ? 0 : 1));
  return last >= 0 && i >= last ? i + 1 : i;
};
/** What a phone shows, in its own words, when it cannot take its seat by itself. */
export const ASK_HOST = 'This phone can’t take that seat by itself. Ask the host to tap New phone and pick your name, then join again.';

type Pair = [string, string];
const pairs = (x: unknown, ok: (p: Pair) => boolean): Pair[] =>
  Array.isArray(x) ? x.filter((p): p is Pair => Array.isArray(p) && p.length === 2 && ok(p as Pair)) : [];

// --- the phone's keys ---

const RING_MAX = 200;
const KEYS_EACH = 2;

/**
 * A phone's keys in one game: the two newest of each room (an enrolment cut short leaves the one
 * before usable), oldest first. Kept in memory where storage is blocked.
 */
export class KeyRing {
  private held: Pair[] = [];
  constructor(private game: string) {}

  get(room: string): string[] {
    return this.all().filter(([r]) => r === room).map(([, key]) => key);
  }

  /** A new key for the room. */
  make(room: string): string {
    const key = newKey();
    const before = this.get(room).slice(1 - KEYS_EACH).map((k): Pair => [room, k]);
    const all = [...this.all().filter(([r]) => r !== room), ...before, [room, key] as Pair].slice(-RING_MAX);
    this.held = trySave(`${this.game}:keys`, all) ? [] : all;
    return key;
  }

  private all(): Pair[] { return this.held.length ? this.held : this.saved(); }

  private saved(): Pair[] {
    return pairs(load<unknown>(`${this.game}:keys`, null), ([r, k]) => isKey(r) && isKey(k));
  }
}

// --- the host's record ---

const isPid = (x: unknown): x is string => typeof x === 'string' && x.length <= 64;

/** The room's id, its seats' keys and who was removed: saved beside the game, never part of it. */
export class SeatBook {
  room = newKey();
  private keys = new Map<string, string>();
  private out = new Set<string>();
  constructor(private game: string) {}

  /**
   * The room opens; `room`: the id saved with its game. No record of that very room: a new id, and
   * no seat has a key. `keys`: whether the saved keys are trusted (not where another tab may have
   * written them); who was removed is kept either way.
   */
  open(room: string, keys = true): void {
    const s = load<{ room?: unknown; keys?: unknown; kicked?: unknown } | null>(`${this.game}:seats`, null);
    const saved = s && isKey(s.room) && s.room === room ? s : null;
    this.room = saved ? (saved.room as string) : newKey();
    this.keys = new Map(keys ? pairs(saved?.keys, ([pid, key]) => isPid(pid) && isKey(key)) : []);
    this.out = new Set(Array.isArray(saved?.kicked) ? saved.kicked.filter(isPid) : []);
    this.save();
  }

  key(pid: string): string | undefined { return this.keys.get(pid); }
  kicked(pid: string): boolean { return this.out.has(pid); }

  /** The seat's only key from now on; none: the seat has no key. */
  bind(pid: string, key: string | undefined): void {
    if (key) this.keys.set(pid, key);
    else this.keys.delete(pid);
    this.save();
  }

  kick(pid: string): void {
    this.keys.delete(pid);
    this.out.add(pid);
    this.save();
  }

  /** The empty room moves to another code: a room of its own from now on. */
  fork(): void {
    this.clear();
    this.save();
  }

  close(): void {
    this.clear();
    remove(`${this.game}:seats`);
  }

  private clear(): void {
    this.room = newKey();
    this.keys.clear();
    this.out.clear();
  }

  /** Keep the last good record on failure, unless it would restore revoked access. */
  private save(): void {
    const key = `${this.game}:seats`;
    if (trySave(key, { room: this.room, keys: [...this.keys], kicked: [...this.out] })) return;
    const old = load<{ room?: unknown; keys?: unknown; kicked?: unknown } | null>(key, null);
    if (!old) return;
    const oldKeys = pairs(old.keys, ([pid, secret]) => isPid(pid) && isKey(secret));
    const oldKicked = new Set(Array.isArray(old.kicked) ? old.kicked.filter(isPid) : []);
    if (old.room !== this.room
      || oldKeys.some(([pid, secret]) => this.keys.get(pid) !== secret)
      || [...this.out].some((pid) => !oldKicked.has(pid))) {
      remove(key);
    }
  }
}

// --- the rules ---

export const REMOVED = 'The host removed you from this room.';
const SAID_NO = 'The host said no. If you are new to this room, join again.';
const NO_ANSWER = 'The host did not answer. Try again.';
const TWO = 'Another phone asked for that seat too. Ask the host to try again.';
const CHANGED = 'The room changed while you waited. Join again.';
/** What a page from before seat keys shows (as it shows any refusal) when it asks for any seat on a host that checks keys. */
export const OLD_PAGE = 'This page is out of date. Refresh the page, then join again.';

/** How long a seat stays open for a new phone once the host opens it. */
export const OPEN_MS = 60_000;
/** How long a phone getting a seat through recovery may take to come back after the host sees its connection drop. */
export const HOLD_MS = 90_000;

interface Row { pid: string; name: string }
/** The seat a game gives a phone: its player, and whether it is new to the game. `then`: what to do once it is welcomed. */
export interface Seat extends Row { fresh: boolean; then: () => void }

/** The seat a game's join rules gave: whose it is, and whether the game already had that player. */
export const seatIn = (players: readonly Row[], joined: { pid: string; game: { players: readonly Row[] } }): Omit<Seat, 'then'> => ({
  pid: joined.pid,
  name: joined.game.players.find((p) => p.pid === joined.pid)?.name ?? '',
  fresh: !players.some((p) => p.pid === joined.pid),
});

/** `approved`: the host said Yes to this connection. */
export interface Claim { proof: 'none' | 'right' | 'wrong'; approved: boolean }
/** 'recover': only through recovery the host has opened for the seat. */
export type Step = 'admit' | 'enrol' | 'prove' | 'recover';

/**
 * What happens next to a phone asking for a seat: a seat with a key wants its proof; a seat the
 * game already had wants the host. `checks`: this host can check proofs (no: plain http, where
 * nothing can be proved, so every phone is seated by the game's rules alone and no key is kept).
 */
export function nextStep(c: Claim, s: { keyed: boolean; fresh: boolean; checks: boolean }): Step {
  if (!s.checks) return 'admit';
  if (c.approved) return 'enrol';
  if (s.keyed) return c.proof === 'wrong' ? 'recover' : c.proof === 'none' ? 'prove' : 'admit';
  return s.fresh ? 'enrol' : 'recover';
}

/**
 * What the host screen shows of recovery: open for `name`'s seat (`sign`: one phone asks for it now
 * and should be showing this), or, with a `note`, closed without giving it to anyone.
 */
export interface Recovery {
  pid: string; name: string; sign: Sign | null; note: string;
  /** The phone lost its connection and may come back (`HOLD_MS`): with `sign`, to be asked about again; without, holding the host's Yes. */
  away: boolean;
}

/** What a hello says of its page: it can do keys, it can prove a ticket, and it holds one. */
export interface Hello { keys: boolean; tickets: boolean; held: boolean }

interface Call<C> extends Claim {
  conn: C;
  /** Its page can do keys. */
  modern: boolean;
  /** Its page proves a ticket after a redial (never sends it), so it may be sent one. */
  tickets: boolean;
  /** The player id its hello said (`pid` becomes the seat's on the host's Yes). */
  said: string;
  pid: string;
  name: string;
  /** The seat it asks for, once the game has said. */
  seat: string;
  /** What it was last sent and may answer now ('back': asked to prove a ticket; 'check': its proof is being checked). */
  stage: '' | 'prove' | 'back' | 'check' | 'enrol' | 'ask';
  /** The one-time value its proof is for. */
  nonce: string;
  /**
   * Sent with its sign to it alone, if it can prove one: what proves, after a drop, that a new connection is this phone
   * (the phone never sends it). One for the whole request: a phone that comes back keeps it, and is sent it again with its sign.
   */
  ticket: string;
  /** The ticket of the place its hello said it holds, which it is asked to prove (kept here, never sent); a throwaway where no place waits. */
  claim: string;
}

/** A phone asking for the open seat, or holding the host's Yes, whose connection dropped: its place waits for proof of its ticket. */
interface Held {
  ticket: string; said: string; seat: string; name: string; sign: number; yes: boolean; timer: ReturnType<typeof setTimeout>;
  /** When the place stops waiting (`Date.now()`): never taken back after it, whether or not its timer has run. */
  until: number;
}

interface Open<C> {
  pid: string; name: string; asker: Call<C> | null;
  /** The asker's sign (its place in SIGNS). */
  sign: number;
  timer?: ReturnType<typeof setTimeout>;
}

export interface DeskHooks<C> {
  /** The seat the game's join rules give. */
  resolve(pid: string, name: string): Seat | { error: string };
  /** Whether the game knows this player id: its own row, removed, or gone and free to come back. */
  known(pid: string): boolean;
  /** The connection's ends (this host's, the phone's). */
  ends(conn: C): { here: string; there: string };
  send(conn: C, msg: object): void;
  /** Says why, and closes; `ask`: the phone shows its own words for "ask the host". */
  refuse(conn: C, why: string, ask?: boolean): void;
  /** `moved`: the seat was given a new key (the host's Yes), so its old phone is not this one. */
  admit(conn: C, seat: Seat, moved: boolean): void;
  show(now: Recovery | null): void;
}

/** Phones that have said hello and have no seat yet, and the one seat the host may have opened for a new phone. */
export class Desk<C> {
  private calls = new Map<C, Call<C>>();
  private open: Open<C> | null = null;
  private closed: Recovery | null = null;
  /** The one connection the host said Yes to, until it is seated: a new recovery, a removal or a move ends it. */
  private approved: Call<C> | null = null;
  /** The last request's sign, so the next one differs (-1: none yet). */
  private last = -1;
  private held: Held | null = null;
  constructor(private book: SeatBook, private hooks: DeskHooks<C>) {}

  /**
   * A phone says hello: the game says whose seat it would get, and the steps for that seat begin;
   * `held`: it says it holds a ticket (sent with its sign), so it is first asked to prove it, as a key
   * is proved. Where no place waits for the phone that asked with this id it is asked just the same,
   * against a throwaway, so the question never tells whether one does.
   */
  hello(conn: C, pid: string, name: string, page: Hello): void {
    if (this.calls.has(conn)) return;
    const { keys: modern, tickets } = page;
    const call: Call<C> = { conn, said: pid, pid, name, modern, tickets, proof: 'none', approved: false, seat: '', stage: '', nonce: '', ticket: '', claim: '' };
    this.calls.set(conn, call);
    call.claim = page.held && tickets && globalThis.crypto?.subtle ? this.place(pid) || newKey() : '';
    if (call.claim) this.prove(call, 'back');
    else this.advance(call);
  }

  /** Its answer to `prove`: for a seat's key, or ('back') for the ticket of the place it says it holds. */
  async proof(conn: C, macs: unknown): Promise<void> {
    const call = this.calls.get(conn);
    if ((call?.stage !== 'prove' && call?.stage !== 'back') || !Array.isArray(macs) || macs.length > KEYS_EACH) return;
    const back = call.stage === 'back';
    call.stage = 'check';
    const secret = back ? call.claim : this.book.key(call.seat);
    const { here, there } = this.hooks.ends(conn);
    const want = await proofOf(secret, { room: this.book.room, nonce: call.nonce, host: here, phone: there });
    if (this.calls.get(conn) !== call) return; // meanwhile it closed, or the room moved
    const right = want !== '' && macs.includes(want);
    if (back) {
      // A wrong proof, a place that ended meanwhile, or none at all: a phone like any other, as with no ticket.
      call.stage = '';
      if (!right || !this.resume(call)) this.advance(call);
      return;
    }
    call.proof = right && this.book.key(call.seat) === secret ? 'right' : 'wrong';
    this.advance(call);
  }

  key(conn: C, key: unknown): void {
    const call = this.calls.get(conn);
    if (call?.stage === 'enrol' && isKey(key)) this.advance(call, key);
  }

  /** The host opens one seat for a new phone, for a minute; any seat open before closes, and a Yes not yet used is gone. */
  recover(pid: string, name: string): void {
    this.close('', SAID_NO);
    this.unapprove(SAID_NO);
    const open: Open<C> = { pid, name, asker: null, sign: -1 };
    this.open = open;
    this.minute(open);
    this.closed = null;
    this.show();
  }

  /** The seat stays open for a minute from now. */
  private minute(open: Open<C>): void {
    clearTimeout(open.timer);
    open.timer = setTimeout(() => { if (this.open === open) this.close(`No phone took ${open.name}’s seat in time. Try again.`, NO_ANSWER); }, OPEN_MS);
  }

  /** The host's answer for the one phone asking: Yes is for that connection alone, and makes it that player's phone. */
  answer(yes: boolean): void {
    const open = this.open;
    const asker = open?.asker;
    if (!asker) return;
    this.close('', yes ? undefined : SAID_NO);
    if (!yes) return;
    [asker.pid, asker.name] = [open!.pid, open!.name];
    asker.approved = true;
    this.approved = asker;
    this.advance(asker);
  }

  /** The host closes recovery, or takes back a Yes whose phone is away, or puts away the note. */
  stop(): void {
    this.close('', SAID_NO);
    this.unapprove(SAID_NO);
    this.closed = null;
    this.show();
  }

  /** Waiting for the host: no other clock runs meanwhile. */
  asking(conn: C): boolean { return this.calls.get(conn)?.stage === 'ask'; }

  /**
   * The connection is gone, or may not go on; whatever the host said to it is gone too. `lost`: it
   * dropped by itself, so a phone asking for the open seat, or holding the host's Yes, keeps its place
   * for `HOLD_MS` if it was sent a ticket (no: it cancelled, was turned away, or cannot prove a ticket,
   * and recovery ends).
   */
  drop(conn: C, lost = false): void {
    const call = this.calls.get(conn);
    this.calls.delete(conn);
    if (!call) return;
    const yes = this.approved === call;
    if (yes) this.approved = null;
    const asking = this.open?.asker === call;
    if (lost && (yes || asking) && call.ticket) return this.hold(call, yes);
    if (asking) this.close(`The phone asking for ${this.open!.name}’s seat went away. Try again.`);
  }

  /** Keeps the dropped phone's place for `HOLD_MS`: the open seat waits for it (no other clock), or its Yes does. */
  private hold(call: Call<C>, yes: boolean): void {
    const open = this.open;
    if (!yes && open) {
      open.asker = null;
      clearTimeout(open.timer);
    }
    const timer = setTimeout(() => this.lapse(held), HOLD_MS);
    // The seat it asked for (the open one); after the Yes the call names that seat's player too.
    const name = yes || !open ? call.name : open.name;
    const held: Held = { ticket: call.ticket, said: call.said, seat: call.seat, name, sign: open?.sign ?? -1, yes, timer, until: Date.now() + HOLD_MS };
    this.release();
    this.held = held;
    this.show();
  }

  /** The place's 90 s are up: before the Yes its request closes; after it, the Yes is gone. */
  private lapse(held: Held): void {
    if (this.held !== held) return;
    this.release();
    if (!held.yes) return this.close(`The phone asking for ${held.name}’s seat did not come back in time. Try again.`);
    this.closed = { pid: held.seat, name: held.name, sign: null, note: `${held.name}’s new phone did not come back in time. Try again.`, away: false };
    this.show();
  }

  /** Whatever place a dropped phone had waiting is gone. */
  private release(): void {
    if (this.held) clearTimeout(this.held.timer);
    this.held = null;
  }

  /** The ticket of the place waiting for the phone that asked with this player id, connected or held (not past its 90 s); '' for none. */
  private place(said: string): string {
    const live = [this.open?.asker, this.approved].find((c) => c?.said === said);
    const held = this.waiting();
    return live ? live.ticket : held?.said === said ? held.ticket : '';
  }

  /** The dropped phone's place; once its 90 s are up it lapses here, if its timer has not run yet. */
  private waiting(): Held | null {
    if (this.held && Date.now() >= this.held.until) this.lapse(this.held);
    return this.held;
  }

  /**
   * A phone that proved the ticket of its place: back in it, if that place still waits for that
   * ticket (a connection still holding it is cut off). Before the Yes it asks again, showing the same
   * sign, with the same ticket, and the seat has a minute again; after it, it enrols at once, for that very seat alone.
   */
  private resume(call: Call<C>): boolean {
    const ticket = call.claim;
    if (!ticket || this.place(call.said) !== ticket) return false;
    const old = [this.open?.asker, this.approved].find((c) => c?.said === call.said);
    if (old) {
      this.drop(old.conn, true);
      this.hooks.refuse(old.conn, CHANGED);
    }
    const held = this.waiting();
    if (held?.ticket !== ticket || held.said !== call.said) return false;
    this.release();
    call.ticket = held.ticket;
    if (held.yes) {
      // The seat the host said Yes to, by its id: if the game now gives another, the room changed.
      [call.pid, call.name, call.seat, call.approved] = [held.seat, held.name, held.seat, true];
      this.approved = call;
      this.show();
      this.advance(call);
    } else {
      this.minute(this.open!);
      this.ask(call, held.seat, held);
    }
    return true;
  }

  /** The host removed this player: whoever is asking for the seat is out too. */
  kick(pid: string): void {
    if (this.open?.pid === pid) this.close('', REMOVED); // and below, a Yes for that seat not yet used
    if (this.held?.seat === pid) this.release();
    for (const c of this.calls.values()) if (c.seat === pid || c.pid === pid) this.refuse(c, REMOVED);
    this.show();
  }

  /** The seat's player left, or another phone enrolled a new key for it: a Yes for it not yet used is gone. */
  vacate(pid: string): void {
    if (this.approved?.seat === pid) this.refuse(this.approved, CHANGED);
    if (!this.held?.yes || this.held.seat !== pid) return;
    this.release();
    this.show();
  }

  /** The room moves or changes broker: every phone asks again. */
  clear(): void {
    this.close('');
    this.closed = null;
    this.approved = null;
    this.release();
    this.calls.clear();
    this.show();
  }

  /**
   * The next step for a phone, on the room as it is now; `key`: the one it just made for its seat.
   * Where keys are checked, a page before keys is told to refresh before the game is asked anything,
   * and while a seat is open, a phone saying hello whose id has no seat of its own is the one asking
   * for it, whatever name it typed.
   */
  private advance(call: Call<C>, key?: string): void {
    const checks = !!globalThis.crypto?.subtle;
    if (checks && !call.modern) return this.refuse(call, OLD_PAGE);
    this.waiting(); // a place past its 90 s ends first, so its request no longer counts
    if (checks && call.stage === '' && this.open && this.unseated(call.pid)) return this.ask(call, this.open.pid);
    const seat = this.hooks.resolve(call.pid, call.name);
    if ('error' in seat) return this.refuse(call, seat.error);
    if (call.seat && call.seat !== seat.pid) return this.refuse(call, CHANGED);
    call.seat = seat.pid;
    const step = nextStep(call, { keyed: checks && this.book.key(seat.pid) !== undefined, fresh: seat.fresh, checks });
    if (step === 'prove') return this.prove(call);
    // Only a phone with the seat's own id asks for it this way: never one the game matched by name.
    if (step === 'recover') return call.pid === seat.pid ? this.ask(call, seat.pid) : this.refuse(call, ASK_HOST, true);
    if (step === 'enrol' && !key) return this.enrol(call);
    if (key) this.book.bind(seat.pid, key);
    if (key && this.approved !== call) this.vacate(seat.pid);
    this.drop(call.conn);
    this.hooks.admit(call.conn, seat, !!key);
  }

  /** No seat of its own in this room: the game does not know the id, and it has no key and was never removed. */
  private unseated(pid: string): boolean {
    return !this.hooks.known(pid) && !this.book.kicked(pid) && this.book.key(pid) === undefined;
  }

  /** Asks for a proof of the seat's key, or ('back') of the ticket in `call.claim`: either way bound to this connection. */
  private prove(call: Call<C>, stage: 'prove' | 'back' = 'prove'): void {
    call.stage = stage;
    call.nonce = newKey();
    this.hooks.send(call.conn, { t: 'prove', room: this.book.room, nonce: call.nonce, ...(stage === 'back' ? { held: 1 } : {}) });
  }

  private enrol(call: Call<C>): void {
    call.stage = 'enrol';
    this.hooks.send(call.conn, { t: 'enrol', room: this.book.room });
  }

  /**
   * Only the seat the host opened may be asked for, by one connection, which alone is sent its sign
   * and, if it can prove one, a ticket for the whole request: a sign new for each request, never the last one's
   * (`again`: the place a returning phone resumes, whose sign and ticket it keeps). A second asker, also while
   * the first is away, closes the seat for both.
   */
  private ask(call: Call<C>, seat: string, again?: Held): void {
    const away = this.waiting();
    const open = this.open;
    if (open?.pid !== seat) return this.refuse(call, ASK_HOST, true);
    call.seat = seat;
    if ((open.asker && open.asker !== call) || (away && !away.yes)) {
      this.close(`Two phones asked for ${open.name}’s seat, so neither got it. Try again.`, TWO);
      return this.refuse(call, TWO);
    }
    open.asker = call;
    open.sign = again ? again.sign : (this.last = drawSign(this.last));
    call.stage = 'ask';
    call.ticket = again ? again.ticket : call.tickets ? newKey() : '';
    this.hooks.send(call.conn, { t: 'sign', i: open.sign, ...(call.ticket ? { ticket: call.ticket } : {}) });
    this.show();
  }

  /** Recovery ends: `note` for the host, `why` for the phone that was asking. */
  private close(note: string, why?: string): void {
    const open = this.open;
    if (!open) return;
    clearTimeout(open.timer);
    this.open = null;
    if (this.held && !this.held.yes) this.release();
    this.closed = note ? { pid: open.pid, name: open.name, sign: null, note, away: false } : null;
    if (open.asker && why) this.refuse(open.asker, why);
    this.show();
  }

  /** The Yes not yet used ends: its connection may no longer enrol. */
  private unapprove(why: string): void {
    if (this.approved) this.refuse(this.approved, why);
    if (this.held?.yes) this.release();
  }

  private refuse(call: Call<C>, why: string, ask = false): void {
    this.drop(call.conn);
    this.hooks.refuse(call.conn, why, ask);
  }

  private show(): void {
    const [o, h] = [this.open, this.held];
    const away = !!o && !o.asker && !!h && !h.yes;
    if (o) this.hooks.show({ pid: o.pid, name: o.name, sign: o.asker || away ? SIGNS[o.sign] : null, note: '', away });
    else this.hooks.show(h?.yes ? { pid: h.seat, name: h.name, sign: null, note: '', away: true } : this.closed);
  }
}
