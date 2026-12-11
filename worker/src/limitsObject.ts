// The one Durable Object (named "global") that keeps the guess and allowance counters. Cloudflare
// runs one request at a time through it and holds other events while storage is read and
// written, so each reserve-then-store below is atomic.
import type { DurableObjectNamespaceLike, DurableObjectStateLike } from './env';
import {
  emptyGuesses, refundBudget, refundGuess, takeBudget, takeGuess, takeRedeem, utcDay, webLeft,
  type BudgetState, type GuessState, type RedeemState, type Scope, type TokenBucket, type TokenReservation,
} from './limits';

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
  | { op: 'unspend'; session: string; day: string; reservation?: TokenReservation; searches?: number };

/**
 * `at`, `fresh` and `granted` (how many guesses were counted) answer a guess (for `redeemed`), `day` a spend (for `unspend`);
 * `webLeft` is the web searches still allowed after a spend that reserved some.
 */
export type LimitReply = { ok: true; at?: number; fresh?: boolean; granted?: number; day?: string; bucket?: TokenBucket; webLeft?: number }
  | { ok: false; retryAfter: number; scope: Scope };

const refused = (r: { retryAfter: number; scope: Scope }): LimitReply => ({ ok: false, retryAfter: r.retryAfter, scope: r.scope });

export class Limits {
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

  private async apply(op: LimitOp, now: number): Promise<LimitReply> {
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
