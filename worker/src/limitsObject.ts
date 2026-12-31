// The one Durable Object (named "global") that keeps the guess and allowance counters, plus the
// ephemeral 4-letter room directory (in its SQLite storage) and lightweight rate limits for /room
// and /ice. Cloudflare runs one request at a time through it and holds other events while storage
// is read and written, so each reserve-then-store below is atomic.
import type { DurableObjectNamespaceLike, DurableObjectStateLike, SqlStorageLike, SqlValue } from './env';
import {
  emptyGuesses, pruneWindows, refundBudget, refundGuess, takeBudget, takeGuess, takeRedeem, takeWindow, utcDay, webLeft,
  type BudgetState, type GuessState, type RedeemState, type Scope, type TokenBucket, type TokenReservation,
} from './limits';

/** How long a registered 4-letter room code stays discoverable in the directory (4 hours). */
export const ROOM_TTL_MS = 4 * 60 * 60 * 1000;

/** Sliding-window rate limits for the ephemeral room directory and TURN credential endpoint. */
export const ROOM_LIMITS = {
  putPerAddressPerMinute: 30,
  putEveryonePerMinute: 600,
  getPerAddressPerMinute: 60,
  getEveryonePerMinute: 1200,
  deletePerAddressPerMinute: 60,
  deleteEveryonePerMinute: 600,
  windowMs: 60_000,
};

export const ICE_LIMITS = {
  perAddressPerHour: 30,
  everyonePerHour: 600,
  windowMs: 60 * 60 * 1000,
};

export type LimitOp =
  /** `address` and `network` are labels from address.ts; `count` guesses (default 1) in one submission. */
  | { op: 'guess'; address: string; network: string; count?: number }
  /**
   * The submission taken at `at` (`fresh` and `count` as the guess reply said, `count` its
   * `granted`) was right: give its guesses back and count a redemption instead.
   */
  | { op: 'redeemed'; address: string; network: string; at: number; fresh?: boolean; count?: number }
  /** `searches`: web searches to reserve with the request (absent for none). */
  | { op: 'spend'; session: string; candidates?: TokenReservation[]; searches?: number }
  /** Give back a reservation (and its `searches`) made on UTC day `day`. */
  | { op: 'unspend'; session: string; day: string; reservation?: TokenReservation; searches?: number }
  /** Ephemeral room directory: register/refresh `code -> game` (4h TTL), lookup, or delete. */
  | { op: 'roomPut'; code: string; game: string; address: string; token?: string }
  | { op: 'roomGet'; code: string; address: string }
  | { op: 'roomDelete'; code: string; address: string; token?: string }
  /** Per-IP rate limit for ephemeral TURN credentials (POST /ice). */
  | { op: 'ice'; address: string };

/**
 * `at`, `fresh` and `granted` (how many guesses were counted) answer a guess (for `redeemed`), `day` a spend (for `unspend`);
 * `webLeft` is the web searches still allowed after a spend that reserved some; `room` answers `roomGet`;
 * `conflict` flags an ownership token mismatch on `roomPut` or `roomDelete`.
 */
export type LimitReply = {
  ok: true;
  at?: number;
  fresh?: boolean;
  granted?: number;
  day?: string;
  bucket?: TokenBucket;
  webLeft?: number;
  room?: { code: string; game: string } | null;
  conflict?: boolean;
} | { ok: false; retryAfter: number; scope: Scope };

const refused = (r: { retryAfter: number; scope: Scope }): LimitReply => ({ ok: false, retryAfter: r.retryAfter, scope: r.scope });

const ROOM_SCHEMA = [
  "CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, game TEXT NOT NULL, updated INTEGER NOT NULL, token TEXT NOT NULL DEFAULT '') WITHOUT ROWID",
  'CREATE INDEX IF NOT EXISTS rooms_by_updated ON rooms (updated)',
  'CREATE TABLE IF NOT EXISTS ice_hits (hour_bucket INTEGER NOT NULL, scope_key TEXT NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY (hour_bucket, scope_key)) WITHOUT ROWID',
];

interface WindowBucket {
  byAddress: Map<string, number[]>;
  everyone: number[];
  pruned: number;
}

const emptyBucket = (): WindowBucket => ({ byAddress: new Map(), everyone: [], pruned: 0 });

export class Limits {
  private roomsReady = false;
  /** Fallback map only when a unit test supplies a KV-only storage stub without `sql`. */
  private memRooms = new Map<string, { game: string; updated: number; token: string }>();
  private roomPutWin = emptyBucket();
  private roomGetWin = emptyBucket();
  private roomDelWin = emptyBucket();
  private iceWin = emptyBucket();
  private lastIcePruneBucket = -1;

  constructor(private readonly ctx: DurableObjectStateLike) {}

  async fetch(request: Request): Promise<Response> {
    const op = (await request.json()) as LimitOp;
    return Response.json(await this.apply(op, Date.now()));
  }

  /**
   * Stores `next` only when it differs from what was read: a refusal or a refund with nothing
   * to give back writes nothing, so a flood of refused requests costs no storage writes.
   */
  private async keep<T>(key: string, before: T | undefined, next: T): Promise<void> {
    if (before !== undefined && JSON.stringify(before) === JSON.stringify(next)) return;
    await this.ctx.storage.put(key, next);
  }

  private roomSql(): SqlStorageLike | undefined {
    const sql = this.ctx.storage.sql;
    if (sql && !this.roomsReady) {
      for (const stmt of ROOM_SCHEMA) sql.exec(stmt);
      const cols = sql.exec<Record<string, SqlValue>>('PRAGMA table_info(rooms)').toArray();
      if (!cols.some((c) => c.name === 'token')) {
        sql.exec("ALTER TABLE rooms ADD COLUMN token TEXT NOT NULL DEFAULT ''");
      }
      this.roomsReady = true;
    }
    return sql;
  }

  private takeIn(bucket: WindowBucket, address: string, perAddress: number, everyone: number, windowMs: number, now: number): LimitReply | null {
    if (now - bucket.pruned >= windowMs) {
      bucket.byAddress = pruneWindows(bucket.byAddress, windowMs, now);
      bucket.everyone = bucket.everyone.filter((t) => t > now - windowMs);
      bucket.pruned = now;
    }
    const addr = takeWindow(bucket.byAddress.get(address) ?? [], perAddress, windowMs, now);
    if (!addr.ok) return { ok: false, retryAfter: addr.retryAfter, scope: 'address' };
    const all = takeWindow(bucket.everyone, everyone, windowMs, now);
    if (!all.ok) return { ok: false, retryAfter: all.retryAfter, scope: 'everyone' };
    bucket.byAddress.set(address, addr.times);
    bucket.everyone = all.times;
    return null;
  }

  private pruneExpiredRooms(now: number): void {
    const cutoff = now - ROOM_TTL_MS;
    const sql = this.roomSql();
    if (sql) {
      sql.exec('DELETE FROM rooms WHERE updated <= ?', cutoff);
      return;
    }
    for (const [code, row] of this.memRooms) {
      if (row.updated <= cutoff) this.memRooms.delete(code);
    }
  }

  private applyIce(address: string, now: number): LimitReply {
    const sql = this.roomSql();
    if (!sql) {
      const blocked = this.takeIn(this.iceWin, address, ICE_LIMITS.perAddressPerHour, ICE_LIMITS.everyonePerHour, ICE_LIMITS.windowMs, now);
      return blocked ?? { ok: true };
    }
    const hourMs = ICE_LIMITS.windowMs;
    const bucket = Math.floor(now / hourMs);
    if (bucket !== this.lastIcePruneBucket) {
      sql.exec('DELETE FROM ice_hits WHERE hour_bucket < ?', bucket);
      this.lastIcePruneBucket = bucket;
    }
    const addrKey = `addr:${address}`;
    const allKey = 'everyone';
    const rows = sql.exec<Record<string, SqlValue>>(
      'SELECT scope_key, hits FROM ice_hits WHERE hour_bucket = ? AND scope_key IN (?, ?)',
      bucket, addrKey, allKey,
    ).toArray();
    let addrHits = 0;
    let allHits = 0;
    for (const r of rows) {
      if (r.scope_key === addrKey) addrHits = Number(r.hits);
      else if (r.scope_key === allKey) allHits = Number(r.hits);
    }
    const retryAfter = Math.max(1, Math.ceil(((bucket + 1) * hourMs - now) / 1000));
    if (addrHits >= ICE_LIMITS.perAddressPerHour) return { ok: false, retryAfter, scope: 'address' };
    if (allHits >= ICE_LIMITS.everyonePerHour) return { ok: false, retryAfter, scope: 'everyone' };
    sql.exec(
      'INSERT INTO ice_hits (hour_bucket, scope_key, hits) VALUES (?, ?, 1) ON CONFLICT (hour_bucket, scope_key) DO UPDATE SET hits = hits + 1',
      bucket, addrKey,
    );
    sql.exec(
      'INSERT INTO ice_hits (hour_bucket, scope_key, hits) VALUES (?, ?, 1) ON CONFLICT (hour_bucket, scope_key) DO UPDATE SET hits = hits + 1',
      bucket, allKey,
    );
    return { ok: true };
  }

  private applyRoom(op: Extract<LimitOp, { op: 'roomPut' | 'roomGet' | 'roomDelete' }>, now: number): LimitReply {
    if (op.op === 'roomPut') {
      const blocked = this.takeIn(this.roomPutWin, op.address, ROOM_LIMITS.putPerAddressPerMinute, ROOM_LIMITS.putEveryonePerMinute, ROOM_LIMITS.windowMs, now);
      if (blocked) return blocked;
      this.pruneExpiredRooms(now);
      const token = op.token ?? '';
      const sql = this.roomSql();
      if (sql) {
        const existing = sql.exec<Record<string, SqlValue>>('SELECT token FROM rooms WHERE code = ?', op.code).toArray()[0];
        const existingToken = existing ? String(existing.token ?? '') : '';
        if (existingToken && existingToken !== token) return { ok: true, conflict: true };
        sql.exec(
          'INSERT INTO rooms (code, game, updated, token) VALUES (?, ?, ?, ?) ON CONFLICT (code) DO UPDATE SET game = excluded.game, updated = excluded.updated, token = excluded.token',
          op.code, op.game, now, token,
        );
      } else {
        const existing = this.memRooms.get(op.code);
        if (existing && existing.token && existing.token !== token) return { ok: true, conflict: true };
        this.memRooms.set(op.code, { game: op.game, updated: now, token });
      }
      return { ok: true };
    }
    if (op.op === 'roomGet') {
      const blocked = this.takeIn(this.roomGetWin, op.address, ROOM_LIMITS.getPerAddressPerMinute, ROOM_LIMITS.getEveryonePerMinute, ROOM_LIMITS.windowMs, now);
      if (blocked) return blocked;
      const cutoff = now - ROOM_TTL_MS;
      const sql = this.roomSql();
      if (sql) {
        const rows = sql.exec<Record<string, SqlValue>>('SELECT code, game FROM rooms WHERE code = ? AND updated > ?', op.code, cutoff).toArray();
        const row = rows[0];
        return { ok: true, room: row ? { code: String(row.code), game: String(row.game) } : null };
      }
      const row = this.memRooms.get(op.code);
      if (!row || row.updated <= cutoff) {
        if (row) this.memRooms.delete(op.code);
        return { ok: true, room: null };
      }
      return { ok: true, room: { code: op.code, game: row.game } };
    }
    const blocked = this.takeIn(this.roomDelWin, op.address, ROOM_LIMITS.deletePerAddressPerMinute, ROOM_LIMITS.deleteEveryonePerMinute, ROOM_LIMITS.windowMs, now);
    if (blocked) return blocked;
    const token = op.token ?? '';
    const cutoff = now - ROOM_TTL_MS;
    const sql = this.roomSql();
    if (sql) {
      const existing = sql.exec<Record<string, SqlValue>>('SELECT token FROM rooms WHERE code = ? AND updated > ?', op.code, cutoff).toArray()[0];
      const existingToken = existing ? String(existing.token ?? '') : '';
      if (existingToken && existingToken !== token) return { ok: true, conflict: true };
      sql.exec('DELETE FROM rooms WHERE code = ?', op.code);
    } else {
      const existing = this.memRooms.get(op.code);
      if (existing && existing.updated > cutoff && existing.token && existing.token !== token) return { ok: true, conflict: true };
      this.memRooms.delete(op.code);
    }
    return { ok: true };
  }

  private async apply(op: LimitOp, now: number): Promise<LimitReply> {
    if (op.op === 'roomPut' || op.op === 'roomGet' || op.op === 'roomDelete') {
      return this.applyRoom(op, now);
    }
    if (op.op === 'ice') {
      return this.applyIce(op.address, now);
    }
    const storage = this.ctx.storage;
    if (op.op === 'guess' || op.op === 'redeemed') {
      // A state stored before the fresh-address fields existed is filled in by takeGuess and refundGuess.
      const stored = await storage.get<Partial<GuessState>>('guesses');
      const state = stored ?? emptyGuesses();
      if (op.op === 'guess') {
        const r = takeGuess(state, op.address, now, op.network, op.count ?? 1);
        if (!r.ok) return refused(r);
        await storage.put('guesses', r.state);
        return { ok: true, at: now, fresh: r.fresh, granted: r.granted };
      }
      await this.keep('guesses', stored, refundGuess(state, op.address, op.at, { network: op.network, fresh: op.fresh === true, count: op.count ?? 1 }));
      const r = takeRedeem(await storage.get<RedeemState>('redeems'), op.address, now);
      if (!r.ok) return refused(r);
      await storage.put('redeems', r.state);
      return { ok: true };
    }
    const state = await storage.get<BudgetState>('budget');
    if (op.op === 'unspend') {
      await this.keep('budget', state, refundBudget(state, op.session, op.day, now, op.reservation, op.searches ?? 0));
      return { ok: true };
    }
    // Try eligible buckets in order, without consuming any counters for a refused candidate.
    const candidates = op.candidates?.length ? op.candidates : [undefined];
    for (const candidate of candidates) {
      const r = takeBudget(state, op.session, now, candidate, op.searches ?? 0);
      if (!r.ok) {
        if (r.scope === 'tokens' && candidate !== candidates.at(-1)) continue;
        return refused(r);
      }
      await storage.put('budget', r.state);
      return {
        ok: true, day: utcDay(now), ...(candidate && { bucket: candidate.bucket }),
        ...(op.searches ? { webLeft: webLeft(r.state, op.session) } : {}),
      };
    }
    throw new Error('No budget candidate');
  }
}

/** Sends one operation to the global Limits object. */
export async function limit(ns: DurableObjectNamespaceLike, op: LimitOp): Promise<LimitReply> {
  const stub = ns.get(ns.idFromName('global'));
  const res = await stub.fetch('https://limits.internal/', { method: 'POST', body: JSON.stringify(op) });
  return (await res.json()) as LimitReply;
}
