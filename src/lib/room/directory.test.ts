import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SWITCH_TTL_MS,
  TURN_CACHE_TTL_MS,
  adoptRoomToken,
  cachedTurnServers,
  clearRoomTokens,
  clearTurnCache,
  fetchTurnServers,
  hasFreshTurnCache,
  isRoomToken,
  lookupRoom,
  registerRoom,
  roomTokenFor,
  saveAutoJoin,
  saveSwitchCode,
  takeAutoJoin,
  takeSwitchCode,
  unregisterRoom,
} from './directory';

function fakeSessionStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

beforeEach(() => {
  clearRoomTokens();
  clearTurnCache();
  vi.stubGlobal('sessionStorage', fakeSessionStorage());
});

afterEach(() => {
  clearRoomTokens();
  clearTurnCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('room directory client helpers', () => {
  it('registers with a per-room token, carries it across switchGame, looks up, and sends x-room-token on unregister', async () => {
    const calls: { url: string; method?: string; headers: Headers; body?: string; keepalive?: boolean }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({
        url: String(url),
        method: init.method,
        headers: new Headers(init.headers),
        body: typeof init.body === 'string' ? init.body : undefined,
        keepalive: init.keepalive,
      });
      if (init.method === 'GET') return Response.json({ code: 'BCDF', game: 'snark' });
      return Response.json({ ok: true });
    }));

    expect(await registerRoom('bcdf', 'snark')).toBe(true);
    const firstBody = JSON.parse(calls[0].body!) as { code: string; game: string; token: string };
    expect(firstBody).toMatchObject({ code: 'BCDF', game: 'snark' });
    expect(firstBody.token).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(calls[0].url).toMatch(/\/room$/);

    // Switching games preserves the exact ownership token for the same code.
    saveSwitchCode('trivia', 'BCDF');
    expect(takeSwitchCode('trivia')).toBe('BCDF');
    expect(await registerRoom('BCDF', 'trivia')).toBe(true);
    const secondBody = JSON.parse(calls[1].body!) as { code: string; game: string; token: string };
    expect(secondBody).toEqual({ code: 'BCDF', game: 'trivia', token: firstBody.token });

    expect(await lookupRoom('bcdf')).toBe('snark');
    expect(calls[2]).toMatchObject({ method: 'GET' });
    expect(calls[2].url).toMatch(/\/room\/BCDF$/);

    expect(await unregisterRoom('BCDF')).toBe(true);
    expect(calls[3]).toMatchObject({ method: 'DELETE', keepalive: true });
    expect(calls[3].url).toMatch(/\/room\/BCDF$/);
    expect(calls[3].headers.get('x-room-token')).toBe(firstBody.token);
  });

  it('rejects invalid codes/games locally and handles 404 or offline gracefully without throwing', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(await registerRoom('AEIO', 'snark')).toBe(false);
    expect(await registerRoom('BCDF', 'not-a-game')).toBe(false);
    expect(await lookupRoom('12')).toBeNull();
    expect(await unregisterRoom('AEIO')).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // 404 lookup returns null cleanly.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    expect(await lookupRoom('BCDF')).toBeNull();

    // Unknown game slug from server is ignored.
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'BCDF', game: 'unknown_game' })));
    expect(await lookupRoom('BCDF')).toBeNull();

    // Network error never throws.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await registerRoom('BCDF', 'snark')).toBe(false);
    expect(await lookupRoom('BCDF')).toBeNull();
    expect(await unregisterRoom('BCDF')).toBe(false);
  });

  it('roomTokenFor and adoptRoomToken validate format, normalize codes, hydrate sessionStorage, and refresh LRU order', () => {
    const valid8 = 'Ab12_-xy';
    const valid64 = 'a'.repeat(64);
    expect(roomTokenFor('BCDF')).toBe('');
    expect(roomTokenFor('AEIO')).toBe('');

    // Rejects invalid codes and invalid tokens without writing storage.
    expect(adoptRoomToken('AEIO', 'valid_token_1234')).toBe(false);
    expect(adoptRoomToken('BC', 'valid_token_1234')).toBe(false);
    expect(adoptRoomToken('BCDF', 'short7_')).toBe(false);
    expect(adoptRoomToken('BCDF', 'x'.repeat(65))).toBe(false);
    expect(adoptRoomToken('BCDF', 'has space 123')).toBe(false);
    expect(adoptRoomToken('BCDF', 'bad!char#1234')).toBe(false);
    expect(sessionStorage.getItem('partybox:room-tokens')).toBeNull();

    // Accepts boundary lengths 8 and 64 and normalizes lowercase code.
    expect(adoptRoomToken('bcdf', valid8)).toBe(true);
    expect(roomTokenFor('BCDF')).toBe(valid8);
    expect(roomTokenFor('bcdf')).toBe(valid8);
    expect(adoptRoomToken('ghjk', valid64)).toBe(true);
    expect(roomTokenFor('GHJK')).toBe(valid64);

    // Persists to sessionStorage['partybox:room-tokens'] and rehydrates after in-memory reset.
    const raw = sessionStorage.getItem('partybox:room-tokens');
    expect(raw).not.toBeNull();
    clearRoomTokens();
    expect(roomTokenFor('BCDF')).toBe('');
    sessionStorage.setItem('partybox:room-tokens', raw!);
    expect(roomTokenFor('BCDF')).toBe(valid8);
    expect(roomTokenFor('GHJK')).toBe(valid64);

    // Fill to MAX_STORED_TOKENS (8), refresh oldest (BCDF), then add a 9th: GHJK (now oldest) is evicted.
    clearRoomTokens();
    const codes = ['BCDF', 'GHJK', 'MNPQ', 'RSTV', 'WXZB', 'CFGH', 'JKMN', 'PQRS'];
    for (const [i, c] of codes.entries()) expect(adoptRoomToken(c, `token_${i}_0000`)).toBe(true);
    expect(adoptRoomToken('BCDF', 'token_refreshed')).toBe(true);
    expect(adoptRoomToken('TVWX', 'token_ninth_000')).toBe(true);

    expect(roomTokenFor('BCDF')).toBe('token_refreshed');
    expect(roomTokenFor('GHJK')).toBe('');
    expect(roomTokenFor('TVWX')).toBe('token_ninth_000');
    const persisted = JSON.parse(sessionStorage.getItem('partybox:room-tokens')!) as Record<string, string>;
    expect(Object.keys(persisted)).toHaveLength(8);
    expect(persisted.GHJK).toBeUndefined();
    expect(persisted.BCDF).toBe('token_refreshed');
    expect(persisted.TVWX).toBe('token_ninth_000');

    // Rehydrating from sessionStorage before adopting also refreshes LRU order.
    const snap = sessionStorage.getItem('partybox:room-tokens')!;
    clearRoomTokens();
    sessionStorage.setItem('partybox:room-tokens', snap);
    expect(adoptRoomToken('MNPQ', 'token_mnpq_new')).toBe(true);
    expect(adoptRoomToken('ZBCD', 'token_tenth_000')).toBe(true);
    expect(roomTokenFor('MNPQ')).toBe('token_mnpq_new');
    expect(roomTokenFor('RSTV')).toBe('');
  });

  it('isRoomToken validates boundary lengths, character set, and type', () => {
    expect(isRoomToken('Ab12_-xy')).toBe(true);
    expect(isRoomToken('z'.repeat(64))).toBe(true);
    expect(isRoomToken('short7_')).toBe(false);
    expect(isRoomToken('z'.repeat(65))).toBe(false);
    expect(isRoomToken('has space 123')).toBe(false);
    expect(isRoomToken('bad!char#1234')).toBe(false);
    expect(isRoomToken('')).toBe(false);
    expect(isRoomToken(12345678)).toBe(false);
    expect(isRoomToken(null)).toBe(false);
    expect(isRoomToken(undefined)).toBe(false);
  });

  it('hydrateRoomTokens skips malformed tokens in sessionStorage while keeping valid ones', () => {
    sessionStorage.setItem('partybox:room-tokens', JSON.stringify({
      BCDF: 'valid_tok_1234',
      GHJK: 'short',
      MNPQ: 'bad token!',
      RSTV: 'x'.repeat(65),
      WXZB: 99999999,
      CFGH: 'also_valid_890',
    }));

    expect(roomTokenFor('BCDF')).toBe('valid_tok_1234');
    expect(roomTokenFor('GHJK')).toBe('');
    expect(roomTokenFor('MNPQ')).toBe('');
    expect(roomTokenFor('RSTV')).toBe('');
    expect(roomTokenFor('WXZB')).toBe('');
    expect(roomTokenFor('CFGH')).toBe('also_valid_890');
  });
});

describe('TURN relay credential fetch & cache', () => {
  it('fetches, validates, caches for 6h, deduplicates concurrent calls, and refreshes after TTL', async () => {
    const server: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    const fetchSpy = vi.fn(async () => Response.json({ iceServers: [server, { urls: '' }] }));
    vi.stubGlobal('fetch', fetchSpy);

    const t0 = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(t0);

    const [a, b] = await Promise.all([fetchTurnServers(t0), fetchTurnServers(t0)]);
    expect(a).toEqual([server]);
    expect(b).toEqual([server]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(cachedTurnServers(t0 + 1000)).toEqual([server]);

    // Still cached before TTL expiry.
    expect(await fetchTurnServers(t0 + TURN_CACHE_TTL_MS - 1000)).toEqual([server]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Refreshes after 6h TTL expiry.
    const t1 = t0 + TURN_CACHE_TTL_MS + 1;
    vi.spyOn(Date, 'now').mockReturnValue(t1);
    expect(cachedTurnServers(t1)).toEqual([]);
    expect(await fetchTurnServers(t1)).toEqual([server]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('returns [] on offline/502 without caching errors so later calls can recover', async () => {
    const server: RTCIceServer = { urls: 'turns:turn.example.com:5349', username: 'u', credential: 'p' };
    let attempt = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      attempt++;
      if (attempt === 1) throw new TypeError('offline');
      if (attempt === 2) return new Response('bad gateway', { status: 502 });
      return Response.json({ iceServers: [server] });
    }));

    expect(await fetchTurnServers()).toEqual([]);
    expect(await fetchTurnServers()).toEqual([]);
    expect(await fetchTurnServers()).toEqual([server]);
  });

  it('hasFreshTurnCache reflects settled empty responses, TTL expiry, and clearTurnCache', async () => {
    const t0 = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(t0);
    expect(hasFreshTurnCache(t0)).toBe(false);

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ iceServers: [] })));
    expect(await fetchTurnServers(t0)).toEqual([]);
    expect(hasFreshTurnCache(t0)).toBe(true);
    expect(hasFreshTurnCache(t0 + TURN_CACHE_TTL_MS - 1)).toBe(true);
    expect(hasFreshTurnCache(t0 + TURN_CACHE_TTL_MS)).toBe(false);

    clearTurnCache();
    expect(hasFreshTurnCache(t0)).toBe(false);
  });
});

describe('cross-game room switch session tickets', () => {
  it('stores and consumes a switch code once within 30s and drops expired tickets', () => {
    const t0 = 1_700_000_000_000;
    saveSwitchCode('trivia', 'bcdf', t0);
    // Mismatched game does not consume the ticket.
    expect(takeSwitchCode('snark', t0 + 1000)).toBeNull();
    // Matching game consumes it once.
    expect(takeSwitchCode('trivia', t0 + 1000)).toBe('BCDF');
    expect(takeSwitchCode('trivia', t0 + 1000)).toBeNull();

    // Expired ticket returns null.
    saveSwitchCode('hand', 'GHJK', t0);
    expect(takeSwitchCode('hand', t0 + SWITCH_TTL_MS + 1)).toBeNull();
  });

  it('takeSwitchCode preserves existing sessionStorage tokens in a fresh tab and rejects malformed tokens', () => {
    const t0 = 1_700_000_000_000;
    // Simulate a fresh tab where in-memory map is empty, while sessionStorage already holds another room's token.
    sessionStorage.setItem('partybox:room-tokens', JSON.stringify({ GHJK: 'existing_tok_1' }));
    sessionStorage.setItem('partybox:switch-code', JSON.stringify({
      game: 'trivia', code: 'BCDF', token: 'switched_tok_2', at: t0,
    }));

    expect(takeSwitchCode('trivia', t0 + 1000)).toBe('BCDF');
    expect(roomTokenFor('GHJK')).toBe('existing_tok_1');
    expect(roomTokenFor('BCDF')).toBe('switched_tok_2');

    // Malformed token in a switch ticket is ignored without overwriting existing valid tokens.
    clearRoomTokens();
    sessionStorage.setItem('partybox:room-tokens', JSON.stringify({ GHJK: 'existing_tok_1', MNPQ: 'keep_valid_tok' }));
    sessionStorage.setItem('partybox:switch-code', JSON.stringify({
      game: 'snark', code: 'MNPQ', token: 'bad token!', at: t0,
    }));

    expect(takeSwitchCode('snark', t0 + 1000)).toBe('MNPQ');
    expect(roomTokenFor('GHJK')).toBe('existing_tok_1');
    expect(roomTokenFor('MNPQ')).toBe('keep_valid_tok');
  });

  it('stores and consumes an auto-join ticket once within 30s for matching (game, code)', () => {
    const t0 = 1_700_000_000_000;
    saveAutoJoin({ game: 'big2', code: 'MNPQ', name: 'Sam', spectator: false, at: t0 });
    expect(takeAutoJoin('fish', 'MNPQ', t0 + 1000)).toBeNull();
    expect(takeAutoJoin('big2', 'RSTV', t0 + 1000)).toBeNull();
    expect(takeAutoJoin('big2', 'mnpq', t0 + 1000)).toEqual({
      game: 'big2', code: 'MNPQ', name: 'Sam', spectator: false, at: t0,
    });
    expect(takeAutoJoin('big2', 'MNPQ', t0 + 1000)).toBeNull();

    // Expired ticket returns null.
    saveAutoJoin({ game: 'big2', code: 'MNPQ', name: '👀', spectator: true, at: t0 });
    expect(takeAutoJoin('big2', 'MNPQ', t0 + SWITCH_TTL_MS + 1)).toBeNull();
  });
});
