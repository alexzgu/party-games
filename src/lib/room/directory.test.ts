import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SWITCH_TTL_MS,
  TURN_CACHE_TTL_MS,
  cachedTurnServers,
  clearRoomTokens,
  clearTurnCache,
  fetchTurnServers,
  lookupRoom,
  registerRoom,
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
