import { describe, expect, it } from 'vitest';
import { emptyGuesses, LIMITS, pruneWindows, refundBudget, refundGuess, takeBudget, takeGuess, takeRedeem, takeWindow, untilTomorrow, type BudgetState, type GuessState, type RedeemState } from './limits';

const T0 = Date.UTC(2026, 10, 20, 12);

function guesses(state: GuessState, address: string, n: number, now = T0) {
  let s = state;
  const results = [];
  for (let i = 0; i < n; i++) {
    const r = takeGuess(s, address, now);
    s = r.state;
    results.push(r);
  }
  return { state: s, results };
}

describe('guess limits', () => {
  it('stops an address after its limit until the window passes', () => {
    const { state, results } = guesses(emptyGuesses(), 'a', LIMITS.guessesPerAddress + 1);
    expect(results.slice(0, -1).every((r) => r.ok)).toBe(true);
    const last = results.at(-1)!;
    expect(last.ok).toBe(false);
    if (!last.ok) expect([last.scope, last.retryAfter]).toEqual(['address', LIMITS.guessAddressWindowMs / 1000]);
    expect(takeGuess(state, 'a', T0 + LIMITS.guessAddressWindowMs + 1).ok).toBe(true);
    expect(takeGuess(state, 'b', T0).ok).toBe(true);
  });
  it('stops everyone together after the global limit, for an address that has guessed this window', () => {
    let s = emptyGuesses();
    for (let i = 0; i < LIMITS.guessesEveryone; i++) s = guesses(s, `addr${i}`, 1).state;
    const r = takeGuess(s, 'addr0', T0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.scope).toBe('everyone');
    const later = takeGuess(s, 'addr0', T0 + LIMITS.guessEveryoneWindowMs / 2);
    expect(later.ok).toBe(false); // well inside its own limit, but everyone's window has not passed
    expect(later.state.byAddress.addr0).toEqual([T0]);
    expect(takeGuess(s, 'addr0', T0 + LIMITS.guessEveryoneWindowMs + 1).ok).toBe(true);
    expect(takeGuess(s, 'addr0', T0 + LIMITS.guessEveryoneWindowMs + 1).state.byAddress).toEqual({ addr0: [T0 + LIMITS.guessEveryoneWindowMs + 1] });
  });
  it('once everyone is used up, lets an address with no guess this hour try, within the fresh allowances', () => {
    let s = emptyGuesses();
    for (let i = 0; i < LIMITS.guessesEveryone; i++) s = guesses(s, `addr${i}`, 1).state;
    const friend = takeGuess(s, 'friend', T0, 'home');
    expect(friend.ok && friend.fresh).toBe(true);
    // That guess was wrong (not given back), so the address has now guessed this hour.
    const again = takeGuess(friend.state, 'friend', T0, 'home');
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.scope).toBe('everyone');
    // At most freshPerNetwork from one network...
    s = friend.state;
    for (let i = 1; i < LIMITS.freshPerNetwork; i++) {
      const r = takeGuess(s, `home${i}`, T0, 'home');
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(takeGuess(s, 'home-next', T0, 'home').ok).toBe(false);
    // ...and freshEveryone from everyone together.
    for (let i = LIMITS.freshPerNetwork; i < LIMITS.freshEveryone; i++) {
      const r = takeGuess(s, `far${i}`, T0, `net${i}`);
      expect(r.ok && r.fresh).toBe(true);
      s = r.state;
    }
    const over = takeGuess(s, 'one-more', T0, 'one-more-net');
    expect(over.ok).toBe(false);
    expect(s.everyone).toHaveLength(LIMITS.guessesEveryone + LIMITS.freshEveryone);
    expect(takeGuess(s, 'one-more', T0 + LIMITS.guessEveryoneWindowMs + 1, 'one-more-net')).toMatchObject({ ok: true, fresh: false });
  });
  it('says to come back when a limit that applies to the address actually opens', () => {
    // Everyone's guesses are used, 50 of them a sixth of the window before the rest.
    const W = LIMITS.guessEveryoneWindowMs;
    let s = emptyGuesses();
    for (let i = 0; i < LIMITS.guessesEveryone; i++) s = guesses(s, `addr${i}`, 1, i < 50 ? T0 - W / 6 : T0).state;
    // An address that guessed at T0: the ordinary guesses open when the oldest 1 leaves the window (five sixths of it)...
    const r = takeGuess(s, 'addr200', T0);
    if (!r.ok) expect([r.scope, r.retryAfter]).toEqual(['everyone', (W - W / 6) / 1000]);
    expect(r.ok).toBe(false);
    // ...and with more guesses than the limit, the wait runs until enough have left, not just the oldest.
    const crowded = { ...s, everyone: [...s.everyone, ...Array(LIMITS.freshEveryone).fill(T0)], fresh: Array(LIMITS.freshEveryone).fill(T0) };
    const late = takeGuess(crowded, 'new', T0, 'netX');
    if (!late.ok) expect(late.retryAfter).toBe(W / 1000);
    expect(late.ok).toBe(false);
  });
  it('gives a right fresh guess back in full, so friends use none of the fresh allowances', () => {
    let s = emptyGuesses();
    for (let i = 0; i < LIMITS.guessesEveryone; i++) s = guesses(s, `addr${i}`, 1).state;
    let state = s;
    for (let i = 0; i < 5; i++) {
      const r = takeGuess(state, 'friend', T0, 'home');
      expect(r.ok && r.fresh).toBe(true);
      state = refundGuess(r.state, 'friend', T0, { network: 'home', fresh: true });
    }
    expect(state).toEqual(s);
  });
  it('reads a state stored before the fresh allowances existed', () => {
    const old = { everyone: [T0], byAddress: { a: [T0] } };
    expect(takeGuess(old, 'a', T0 + 1).state).toEqual({ everyone: [T0, T0 + 1], byAddress: { a: [T0, T0 + 1] }, fresh: [], freshByNetwork: {} });
    expect(refundGuess(old, 'a', T0)).toEqual(emptyGuesses());
  });
  it('counts every guess of a submission, and only as many as the address has left', () => {
    const r = takeGuess(emptyGuesses(), 'a', T0, 'a', 5);
    expect(r).toMatchObject({ ok: true, fresh: false, granted: 5 });
    expect(r.state.byAddress.a).toHaveLength(5);
    expect(r.state.everyone).toHaveLength(5);
    const nearly = guesses(emptyGuesses(), 'a', LIMITS.guessesPerAddress - 2).state;
    const partial = takeGuess(nearly, 'a', T0, 'a', 5);
    expect(partial).toMatchObject({ ok: true, granted: 2 });
    expect(partial.state.byAddress.a).toHaveLength(LIMITS.guessesPerAddress);
    const none = takeGuess(partial.state, 'a', T0, 'a', 5);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.scope).toBe('address');
    expect(takeGuess(emptyGuesses(), 'a', T0, 'a', 50)).toMatchObject({ ok: true, granted: LIMITS.guessesPerSubmission });
  });
  it('gives back every guess of a right submission', () => {
    const { state } = guesses(emptyGuesses(), 'a', 3);
    const r = takeGuess(state, 'a', T0 + 1, 'a', 5);
    expect(refundGuess(r.state, 'a', T0 + 1, { network: 'a', fresh: false, count: 5 })).toEqual(state);
  });
  it('lets a fresh address check a whole submission once everyone is used up, within the fresh allowances, and gives it all back', () => {
    let s = emptyGuesses();
    for (let i = 0; i < LIMITS.guessesEveryone; i++) s = guesses(s, `addr${i}`, 1).state;
    const friend = takeGuess(s, 'friend', T0, 'home', 4);
    expect(friend).toMatchObject({ ok: true, fresh: true, granted: 4 });
    expect(refundGuess(friend.state, 'friend', T0, { network: 'home', fresh: true, count: 4 })).toEqual(s);
    // Wrong, so kept: the network has freshPerNetwork - 4 left, and the next phone there gets only those.
    const next = takeGuess(friend.state, 'friend2', T0, 'home', LIMITS.guessesPerSubmission);
    expect(next).toMatchObject({ ok: true, fresh: true, granted: LIMITS.freshPerNetwork - 4 });
    // With room for fewer ordinary guesses than the submission holds, a fresh address takes fresh ones instead.
    const almost = { ...s, everyone: s.everyone.slice(1) };
    expect(takeGuess(almost, 'friend', T0, 'home', 4)).toMatchObject({ ok: true, fresh: true, granted: 4 });
    expect(takeGuess(almost, 'addr1', T0, 'addr1', 4)).toMatchObject({ ok: true, fresh: false, granted: 1 });
  });
  it('takes back a right guess', () => {
    const { state } = guesses(emptyGuesses(), 'a', 1);
    expect(refundGuess(state, 'a', T0)).toEqual(emptyGuesses());
    expect(refundGuess(state, 'a', T0 + 1)).toEqual(state);
  });
});

describe('daily allowance', () => {
  it('reserves per session and for everyone, starting over each UTC day', () => {
    let s: BudgetState | undefined;
    for (let i = 0; i < LIMITS.requestsPerSessionPerDay; i++) {
      const r = takeBudget(s, 'one', T0);
      expect(r.ok).toBe(true);
      s = r.state;
    }
    const over = takeBudget(s, 'one', T0);
    expect(over.ok).toBe(false);
    if (!over.ok) expect([over.scope, over.retryAfter]).toEqual(['session', 12 * 3600]);
    expect(takeBudget(s, 'two', T0).ok).toBe(true);
    expect(takeBudget(s, 'one', T0 + 12 * 3600_000).ok).toBe(true);
  });
  it('stops everyone at the daily total', () => {
    const full: BudgetState = { day: '2026-11-20', total: LIMITS.requestsPerDay, bySession: {} };
    const r = takeBudget(full, 'new', T0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.scope).toBe('party');
  });
  it('gives back a reservation the same day only', () => {
    const taken = takeBudget(undefined, 'one', T0).state;
    expect(refundBudget(taken, 'one', '2026-11-20', T0)).toEqual({ day: '2026-11-20', total: 0, bySession: { one: 0 } });
    expect(refundBudget(taken, 'two', '2026-11-20', T0)).toEqual(taken);
    expect(untilTomorrow(T0)).toBe(12 * 3600);
  });
  it("doesn't let yesterday's refund erase today's reservation", () => {
    const midnight = Date.UTC(2026, 10, 21);
    const yesterday = takeBudget(undefined, 'one', midnight - 1000).state;
    const today = takeBudget(yesterday, 'one', midnight + 1000).state;
    expect(today).toEqual({ day: '2026-11-21', total: 1, bySession: { one: 1 } });
    expect(refundBudget(today, 'one', '2026-11-20', midnight + 2000)).toEqual(today);
    expect(refundBudget(today, 'one', '2026-11-21', midnight + 2000)).toEqual({ day: '2026-11-21', total: 0, bySession: { one: 0 } });
  });
});

describe('redemptions per address', () => {
  it('cap right phrases from one address per UTC day', () => {
    let s: RedeemState | undefined;
    for (let i = 0; i < LIMITS.redeemsPerAddressPerDay; i++) {
      const r = takeRedeem(s, 'a', T0);
      expect(r.ok).toBe(true);
      s = r.state;
    }
    const over = takeRedeem(s, 'a', T0);
    expect(over.ok).toBe(false);
    if (!over.ok) expect([over.scope, over.retryAfter]).toEqual(['redeems', 12 * 3600]);
    expect(takeRedeem(s, 'b', T0).ok).toBe(true);
    expect(takeRedeem(s, 'a', T0 + 12 * 3600_000).ok).toBe(true);
  });
});

describe('daily token budgets', () => {
  const bucket = 'openai_shared_flagship';
  const cap = LIMITS.tokensPerDay[bucket];
  const full = { bucket, tokens: cap } as const;
  const extra = { bucket, tokens: 1 } as const;

  it('reserves exactly to the cap and leaves a refused request uncounted', () => {
    const r = takeBudget(undefined, 'phone', T0, full);
    expect(r.state.tokens).toEqual({ [bucket]: cap });
    expect(takeBudget(r.state, 'phone', T0, extra)).toEqual({
      ok: false, scope: 'tokens', retryAfter: untilTomorrow(T0), state: r.state,
    });
    const other = takeBudget(r.state, 'another', T0, { bucket: 'openai_flagship', tokens: 1 });
    expect(other.state).toMatchObject({ total: 2, tokens: { [bucket]: cap, openai_flagship: 1 } });
  });

  it('keeps the Anthropic daily token allowance sized for 300 legacy requests', () => {
    expect(LIMITS.tokensPerDay.anthropic).toBe(3_600_000);
    expect(LIMITS.tokensPerDay.openai_shared_flagship).toBe(220_000);
    expect(LIMITS.tokensPerDay.openai_shared_mini).toBe(2_200_000);
  });

  it('refunds requests and tokens together, without touching a new UTC day', () => {
    const old = takeBudget(undefined, 'phone', T0, full).state;
    const refunded = refundBudget(old, 'phone', old.day, T0, full);
    expect(refunded).toMatchObject({ total: 0, tokens: { [bucket]: 0 } });
    const next = T0 + 86_400_000;
    const fresh = takeBudget(old, 'phone', next, extra);
    expect(fresh.state).toMatchObject({ total: 1, tokens: { [bucket]: 1 } });
    expect(refundBudget(fresh.state, 'phone', old.day, next, full)).toEqual(fresh.state);
  });
});

describe('takeWindow and pruneWindows', () => {
  it('lets `max` uses through per window, then says when the next fits, without changing its input', () => {
    const times: number[] = [];
    let t = times;
    for (let i = 0; i < 3; i++) {
      const r = takeWindow(t, 3, 60_000, 1_000 + i * 1_000);
      expect(r.ok).toBe(true);
      t = r.times;
    }
    expect(times).toEqual([]);
    expect(t).toEqual([1_000, 2_000, 3_000]);
    const refused = takeWindow(t, 3, 60_000, 10_000);
    expect(refused).toEqual({ ok: false, times: [1_000, 2_000, 3_000], retryAfter: 51 });
    // The oldest falls out of the window, so one more fits.
    const later = takeWindow(t, 3, 60_000, 61_000);
    expect(later).toEqual({ ok: true, times: [2_000, 3_000, 61_000] });
    expect(takeWindow([], 0, 60_000, 0)).toMatchObject({ ok: false });
  });

  it('drops times outside the window and keys left with none, in a copy', () => {
    const map = new Map([['a', [1_000, 50_000]], ['b', [2_000]], ['c', [70_000]]]);
    const out = pruneWindows(map, 60_000, 65_000);
    expect([...out]).toEqual([['a', [50_000]], ['c', [70_000]]]);
    expect(map.get('b')).toEqual([2_000]);
  });
});

describe('web search budgets', () => {
  it.each([
    { searches: LIMITS.web.searchesPerDay - 1, searchesBySession: { a: 0 } },
    { searches: LIMITS.web.searchesPerSessionPerDay - 1, searchesBySession: { a: LIMITS.web.searchesPerSessionPerDay - 1 } },
  ])('allows exactly the remaining party or session allowance %j', (counts) => {
    const state = { day: '2026-11-20', total: 50, bySession: { a: 5 }, ...counts };
    expect(takeBudget(state, 'a', T0, undefined, 2)).toMatchObject({ ok: false, scope: 'web', state });
    expect(takeBudget(state, 'a', T0, undefined, 1).ok).toBe(true);
  });

  it('restores the searches reserved by this pass and preserves them for ordinary calls', () => {
    const before = { day: '2026-11-20', total: 2, bySession: { a: 1, b: 1 },
      searches: 5, searchesBySession: { a: 2, b: 3 } };
    const reserved = takeBudget(before, 'a', T0, undefined, 3);
    expect(reserved).toMatchObject({ ok: true, state: { searches: 8, searchesBySession: { a: 5, b: 3 } } });
    expect(refundBudget(reserved.state, 'a', before.day, T0, undefined, 3)).toEqual(before);
    const plain = takeBudget(before, 'a', T0);
    expect(plain).toMatchObject({ ok: true, state: { searches: 5, searchesBySession: { a: 2, b: 3 } } });
    expect(refundBudget(plain.state, 'a', before.day, T0)).toEqual(before);
  });

  it('leaves new reservations intact when yesterday’s web refund arrives', () => {
    const old = takeBudget(undefined, 'a', T0, undefined, 2).state;
    const tomorrow = T0 + 86_400_000;
    const fresh = takeBudget(old, 'a', tomorrow, undefined, 3).state;
    expect(fresh).toMatchObject({ searches: 3, searchesBySession: { a: 3 } });
    expect(refundBudget(fresh, 'a', old.day, tomorrow, undefined, 2)).toEqual(fresh);
  });
});
