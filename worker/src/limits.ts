// Guess limits, the daily redemption cap and the daily wizard allowance, as pure functions over
// a stored state. The Durable Object in limitsObject.ts keeps the state and applies them one
// request at a time.

/** Change these to loosen or tighten the server. */
export const LIMITS = {
  // An "address" is an IPv4 address or an IPv6 /64 (see address.ts). Guessing the words is a
  // game in itself, so the guess limits sit far above any human pace (one a second from an
  // address) and only stop scripts. Every guess counts against its address and against everyone
  // together before it is checked; a right one is given back. When everyone's guesses are used
  // up (a stranger flooding wrong guesses), an address with no guess in the last minute may still
  // try, within the `fresh` allowances, so friends who say the right words are not locked out.
  // One submission is several guesses: each word, plus the whole phrase (see phrase.ts).
  /** Guesses checked from one submission at most; the rest of its words are ignored. */
  guessesPerSubmission: 12,
  /** Guesses allowed from one address per window; past it, nothing from there is checked. */
  guessesPerAddress: 60,
  guessAddressWindowMs: 60_000,
  /** Guesses allowed from everyone together per window (also how long an address's guesses are remembered). */
  guessesEveryone: 600,
  guessEveryoneWindowMs: 60_000,
  /** Once those are used up: guesses from addresses with none in the window, everyone together, per window... */
  freshEveryone: 100,
  /** ...and from one network (IPv6 /48 or IPv4 /24), per window. */
  freshPerNetwork: 10,
  /**
   * Right phrases accepted from one address per UTC day. Each one starts a fresh pass with its
   * own per-pass allowance, so this stops a script minting passes without end. A party on one
   * Wi-Fi shares an address, hence room for a crowd.
   */
  redeemsPerAddressPerDay: 20,
  /** Wizard requests forwarded per UTC day, everyone together across providers. */
  requestsPerDay: 300,
  /**
   * Wizard requests forwarded per UTC day for one pass. A soft cap: saying the words again
   * gives a new pass (within `redeemsPerAddressPerDay`), unlike the party-wide caps.
   */
  requestsPerSessionPerDay: 60,
  /** Estimated input plus reserved output tokens per UTC day. */
  tokensPerDay: {
    anthropic: 3_600_000,
    openai_flagship: 500_000,
    openai_mini: 4_000_000,
    openai_shared_flagship: 220_000,
    openai_shared_mini: 2_200_000,
    gemini: 3_600_000,
  },
  /** Fact-check web searches (POST /v1/generate with `web`): each one is billed by the provider. */
  web: {
    /** Searches one request may ask for. */
    maxSearchesPerRequest: 3,
    /** Searches per UTC day, everyone together, and for one pass. */
    searchesPerDay: 150,
    searchesPerSessionPerDay: 15,
    /** Tokens reserved per allowed search, for the result pages read back in as input. */
    tokensPerSearch: 6000,
  },
};

export type TokenBucket = keyof typeof LIMITS.tokensPerDay;
export interface TokenReservation { bucket: TokenBucket; tokens: number }

export interface GuessState {
  /** Every guess counted, for the last 60 seconds. */
  everyone: number[];
  /** Each address's guesses for the last 60 seconds. */
  byAddress: Record<string, number[]>;
  /** Guesses let through by the fresh-address allowance, for the last 60 seconds, in all and by network. */
  fresh: number[];
  freshByNetwork: Record<string, number[]>;
}

export interface BudgetState {
  day: string;
  total: number;
  bySession: Record<string, number>;
  tokens?: Partial<Record<TokenBucket, number>>;
  /** Web searches reserved today, in all and by pass (absent in states stored before web checks). */
  searches?: number;
  searchesBySession?: Record<string, number>;
}

export interface RedeemState {
  day: string;
  byAddress: Record<string, number>;
}

export type Scope = 'address' | 'everyone' | 'redeems' | 'session' | 'party' | 'tokens' | 'web';
/** A refusal carries the state unchanged: nothing to store. */
export type Taken<S> = { ok: true; state: S; fresh?: boolean; granted?: number } | { ok: false; state: S; retryAfter: number; scope: Scope };

export const emptyGuesses = (): GuessState => ({ everyone: [], byAddress: {}, fresh: [], freshByNetwork: {} });

const recentGuesses = (times: number[], now: number) => times.filter((t) => t > now - LIMITS.guessEveryoneWindowMs);

function pruneMap(m: Record<string, number[]>, now: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [k, times] of Object.entries(m)) {
    const kept = recentGuesses(times, now);
    if (kept.length) out[k] = kept;
  }
  return out;
}

/** Drops guesses outside the 60-second window and keys left with none; fills in fields a stored older state lacks. */
function pruneGuesses(s: Partial<GuessState>, now: number): GuessState {
  return {
    everyone: recentGuesses(s.everyone ?? [], now),
    byAddress: pruneMap(s.byAddress ?? {}, now),
    fresh: recentGuesses(s.fresh ?? [], now),
    freshByNetwork: pruneMap(s.freshByNetwork ?? {}, now),
  };
}

/** Seconds until fewer than `max` of `times` are inside their window (0 when fewer already). */
export function opensIn(times: number[], max: number, windowMs: number, now: number): number {
  if (times.length < max) return 0;
  const sorted = [...times].sort((a, b) => a - b);
  return Math.max(0, (sorted[times.length - max] + windowMs - now) / 1000);
}

/**
 * When an address refused for everyone's guesses may try again: once everyone's ordinary guesses
 * have room, or once it could take a fresh one (its own guesses in the last 60 seconds, its network's fresh
 * ones and everyone's fresh ones all below their limits), whichever comes first.
 */
function everyoneWait(s: GuessState, mine: number[], net: number[], now: number): { retryAfter: number } {
  const windowMs = LIMITS.guessEveryoneWindowMs;
  const ordinary = opensIn(s.everyone, LIMITS.guessesEveryone, windowMs, now);
  const freshAll = opensIn(s.fresh, LIMITS.freshEveryone, windowMs, now);
  const freshHere = Math.max(opensIn(mine, 1, windowMs, now), opensIn(net, LIMITS.freshPerNetwork, windowMs, now), freshAll);
  return { retryAfter: Math.min(ordinary, freshHere) };
}

/** A guess count as a whole number from 1 to `guessesPerSubmission`. */
const guessCount = (n: number) => Math.min(Math.max(1, Math.floor(Number.isFinite(n) ? n : 1)), LIMITS.guessesPerSubmission);

/**
 * Counts up to `count` guesses (one submission) before they are checked, so guesses at the same
 * moment cannot slip past the limit; `granted` says how many were counted, and only those are
 * checked. `refundGuess` takes them back when one was right. An address over its own limit gets
 * nothing. When everyone's guesses are used up (or have less room than the submission), an
 * address with no guess in the last minute still gets its guesses as fresh ones, as many as its
 * network and everyone together have fresh guesses left; `fresh` says so. A submission's guesses
 * are all ordinary or all fresh. `network` defaults to the address itself.
 */
export function takeGuess(state: Partial<GuessState>, address: string, now: number, network = address, count = 1): Taken<GuessState> {
  const s = pruneGuesses(state, now);
  const want = guessCount(count);
  const mine = s.byAddress[address] ?? [];
  const recent = mine.filter((t) => t > now - LIMITS.guessAddressWindowMs);
  const addressLeft = LIMITS.guessesPerAddress - recent.length;
  if (addressLeft <= 0) return { ok: false, state: s, retryAfter: opensIn(recent, LIMITS.guessesPerAddress, LIMITS.guessAddressWindowMs, now), scope: 'address' };
  const net = s.freshByNetwork[network] ?? [];
  const ordinary = Math.max(0, Math.min(want, addressLeft, LIMITS.guessesEveryone - s.everyone.length));
  const freshLeft = mine.length === 0 ? Math.max(0, Math.min(want, addressLeft, LIMITS.freshPerNetwork - net.length, LIMITS.freshEveryone - s.fresh.length)) : 0;
  const fresh = ordinary < want && freshLeft > ordinary;
  const granted = fresh ? freshLeft : ordinary;
  if (granted === 0) return { ok: false, state: s, ...everyoneWait(s, mine, net, now), scope: 'everyone' };
  const times = Array<number>(granted).fill(now);
  return {
    ok: true,
    fresh,
    granted,
    state: {
      everyone: [...s.everyone, ...times],
      byAddress: { ...s.byAddress, [address]: [...mine, ...times] },
      fresh: fresh ? [...s.fresh, ...times] : s.fresh,
      freshByNetwork: fresh ? { ...s.freshByNetwork, [network]: [...net, ...times] } : s.freshByNetwork,
    },
  };
}

/**
 * Takes back the `count` guesses (default 1) `takeGuess` counted at `at` for `address` (and, when
 * they were `fresh`, for its network).
 */
export function refundGuess(state: Partial<GuessState>, address: string, at: number, from: { network: string; fresh: boolean; count?: number } = { network: address, fresh: false }): GuessState {
  const n = guessCount(from.count ?? 1);
  const without = (times: number[]) => {
    const out = [...times];
    for (let k = 0; k < n; k++) {
      const i = out.lastIndexOf(at);
      if (i < 0) break;
      out.splice(i, 1);
    }
    return out;
  };
  const dropFrom = (m: Record<string, number[]>, key: string) => {
    const left = without(m[key] ?? []);
    const out = { ...m };
    if (left.length) out[key] = left;
    else delete out[key];
    return out;
  };
  const s = { everyone: state.everyone ?? [], byAddress: state.byAddress ?? {}, fresh: state.fresh ?? [], freshByNetwork: state.freshByNetwork ?? {} };
  return {
    everyone: without(s.everyone),
    byAddress: dropFrom(s.byAddress, address),
    fresh: from.fresh ? without(s.fresh) : s.fresh,
    freshByNetwork: from.fresh ? dropFrom(s.freshByNetwork, from.network) : s.freshByNetwork,
  };
}

/**
 * A sliding-window limit: `times` (when each earlier use happened) kept to the window ending at
 * `now`, plus `now` when fewer than `max` are left in it; else refused with the seconds until one
 * more fits. Never changes `times`.
 */
export function takeWindow(times: readonly number[], max: number, windowMs: number, now: number):
  { ok: true; times: number[] } | { ok: false; times: number[]; retryAfter: number } {
  const kept = times.filter((t) => t > now - windowMs);
  if (kept.length >= max) return { ok: false, times: kept, retryAfter: opensIn(kept, max, windowMs, now) };
  return { ok: true, times: [...kept, now] };
}

/** A copy of `map` with each key's times kept to the window ending at `now`, and keys left with none dropped. */
export function pruneWindows(map: ReadonlyMap<string, readonly number[]>, windowMs: number, now: number): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [k, times] of map) {
    const kept = times.filter((t) => t > now - windowMs);
    if (kept.length) out.set(k, kept);
  }
  return out;
}

export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Seconds to the next UTC midnight, when the allowance starts again. */
export const untilTomorrow = (now: number) => (86_400_000 - (now % 86_400_000)) / 1000;

const today = (state: BudgetState | undefined, now: number): BudgetState =>
  state && state.day === utcDay(now) ? state : { day: utcDay(now), total: 0, bySession: {} };

/** Counts a right phrase from `address`; refused past the daily cap. */
export function takeRedeem(state: RedeemState | undefined, address: string, now: number): Taken<RedeemState> {
  const s = state && state.day === utcDay(now) ? state : { day: utcDay(now), byAddress: {} };
  const mine = s.byAddress[address] ?? 0;
  if (mine >= LIMITS.redeemsPerAddressPerDay) return { ok: false, state: s, retryAfter: untilTomorrow(now), scope: 'redeems' };
  return { ok: true, state: { day: s.day, byAddress: { ...s.byAddress, [address]: mine + 1 } } };
}

/** A whole number of searches from 0 to `maxSearchesPerRequest`. */
const searchCount = (n: number) => Math.min(Math.max(0, Math.floor(Number.isFinite(n) ? n : 0)), LIMITS.web.maxSearchesPerRequest);

/** Web searches still allowed today for `session`: the smaller of the party's and the pass's. */
export function webLeft(state: BudgetState, session: string): number {
  const party = LIMITS.web.searchesPerDay - (state.searches ?? 0);
  const mine = LIMITS.web.searchesPerSessionPerDay - (state.searchesBySession?.[session] ?? 0);
  return Math.max(0, Math.min(party, mine));
}

/** Reserves one forwarded request for `session` before it is sent, with `searches` web searches. */
export function takeBudget(state: BudgetState | undefined, session: string, now: number, reservation?: TokenReservation, searches = 0): Taken<BudgetState> {
  const s = today(state, now);
  const mine = s.bySession[session] ?? 0;
  if (s.total >= LIMITS.requestsPerDay) return { ok: false, state: s, retryAfter: untilTomorrow(now), scope: 'party' };
  if (mine >= LIMITS.requestsPerSessionPerDay) return { ok: false, state: s, retryAfter: untilTomorrow(now), scope: 'session' };
  const n = searchCount(searches);
  if (n > webLeft(s, session)) return { ok: false, state: s, retryAfter: untilTomorrow(now), scope: 'web' };
  const used = reservation ? (s.tokens?.[reservation.bucket] ?? 0) + reservation.tokens : 0;
  if (reservation && used > LIMITS.tokensPerDay[reservation.bucket]) {
    return { ok: false, state: s, retryAfter: untilTomorrow(now), scope: 'tokens' };
  }
  return { ok: true, state: {
    ...s, total: s.total + 1, bySession: { ...s.bySession, [session]: mine + 1 },
    ...(reservation && { tokens: { ...s.tokens, [reservation.bucket]: used } }),
    ...(n > 0 && {
      searches: (s.searches ?? 0) + n,
      searchesBySession: { ...s.searchesBySession, [session]: (s.searchesBySession?.[session] ?? 0) + n },
    }),
  } };
}

/**
 * Gives a reservation and its `searches` back (the API refused the request, so it cost nothing). `day` is the UTC
 * day it was reserved on: a refund arriving after midnight leaves the new day's counts alone.
 */
export function refundBudget(state: BudgetState | undefined, session: string, day: string, now: number, reservation?: TokenReservation, searches = 0): BudgetState {
  const s = today(state, now);
  const mine = s.bySession[session] ?? 0;
  if (s.day !== day || mine <= 0 || s.total <= 0) return s;
  const n = searchCount(searches);
  const minus = (v: number | undefined) => Math.max(0, (v ?? 0) - n);
  return {
    ...s, total: s.total - 1, bySession: { ...s.bySession, [session]: mine - 1 },
    ...(reservation && {
      tokens: { ...s.tokens, [reservation.bucket]: Math.max(0, (s.tokens?.[reservation.bucket] ?? 0) - reservation.tokens) },
    }),
    ...(n > 0 && {
      searches: minus(s.searches),
      searchesBySession: { ...s.searchesBySession, [session]: minus(s.searchesBySession?.[session]) },
    }),
  };
}
