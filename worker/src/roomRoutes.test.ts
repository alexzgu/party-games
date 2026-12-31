// Ephemeral room directory routes (/room, /room/:code) through the Worker fetch handler,
// backed by Limits' real SQLite table on Node's in-memory SQLite.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { ROOM_LIMITS, ROOM_TTL_MS } from './limitsObject';
import { SITE, fakeCtx, fakeEnv, fakeNamespace, fakeSql } from './testing';
import type { Env } from './env';

const W = 'https://jerkbox-wizard.test';

function call(env: Env, path: string, init: RequestInit & { ip?: string; origin?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (init.origin === undefined) headers.set('origin', SITE);
  else if (init.origin !== null) headers.set('origin', init.origin);
  headers.set('cf-connecting-ip', init.ip ?? '203.0.113.10');
  const ctx = fakeCtx();
  return worker.fetch(new Request(W + path, { ...init, headers }), env, ctx);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('room directory routes (/room)', () => {
  it('registers, looks up, updates on game switch, and deletes a room code', async () => {
    const env = fakeEnv();

    const put = await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'bcdf', game: 'snark' }) });
    expect(put.status).toBe(200);
    expect(put.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(put.headers.get('cache-control')).toBe('no-store');
    expect(await put.json()).toEqual({ ok: true });

    const get = await call(env, '/room/bcdf', { method: 'GET' });
    expect(get.status).toBe(200);
    expect(get.headers.get('cache-control')).toBe('no-store');
    expect(await get.json()).toEqual({ code: 'BCDF', game: 'snark' });

    // Switching games overwrites the same 4-letter code cleanly.
    const switched = await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'trivia' }) });
    expect(switched.status).toBe(200);
    expect(await (await call(env, '/room/BCDF', { method: 'GET' })).json()).toEqual({ code: 'BCDF', game: 'trivia' });

    // Best-effort cleanup on close removes the entry.
    const del = await call(env, '/room/BCDF', { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ ok: true });

    const missing = await call(env, '/room/BCDF', { method: 'GET' });
    expect(missing.status).toBe(404);
  });

  it('works without SESSION_SECRET or PARTY_PHRASES configured', async () => {
    const env = fakeEnv({ ANTHROPIC_API_KEY: undefined, SESSION_SECRET: undefined, PARTY_PHRASES: '' });
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'GHJK', game: 'big2' }) })).status).toBe(200);
    expect(await (await call(env, '/room/GHJK', { method: 'GET' })).json()).toEqual({ code: 'GHJK', game: 'big2' });
  });

  it('expires entries after 4 hours and auto-prunes expired rows on writes', async () => {
    const env = fakeEnv();
    const start = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);

    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'MNPQ', game: 'hand' }) })).status).toBe(200);
    expect((await call(env, '/room/MNPQ', { method: 'GET' })).status).toBe(200);

    // Just before 4 hours: still active.
    nowSpy.mockReturnValue(start + ROOM_TTL_MS - 1000);
    expect((await call(env, '/room/MNPQ', { method: 'GET' })).status).toBe(200);

    // At 4 hours: expired and not returned.
    nowSpy.mockReturnValue(start + ROOM_TTL_MS);
    expect((await call(env, '/room/MNPQ', { method: 'GET' })).status).toBe(404);

    // A later write prunes expired entries while storing the new one.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'RSTV', game: 'brawl' }) })).status).toBe(200);
    expect((await call(env, '/room/RSTV', { method: 'GET' })).status).toBe(200);
  });

  it('validates code, game, body size, CORS, origins, and HTTP methods', async () => {
    const env = fakeEnv();

    // Preflight checks.
    const preRoot = await call(env, '/room', { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST' } });
    expect(preRoot.status).toBe(204);
    expect(preRoot.headers.get('access-control-allow-methods')).toContain('POST');

    const preCode = await call(env, '/room/BCDF', { method: 'OPTIONS', headers: { 'access-control-request-method': 'GET' } });
    expect(preCode.status).toBe(204);
    expect(preCode.headers.get('access-control-allow-methods')).toContain('DELETE');

    // Disallowed or missing origins refused on write/delete; disallowed origin refused on GET.
    expect((await call(env, '/room/BCDF', { method: 'GET', origin: 'https://evil.test' })).status).toBe(403);
    expect((await call(env, '/room', { method: 'POST', body: '{"code":"BCDF","game":"snark"}', origin: 'https://evil.test' })).status).toBe(403);
    expect((await call(env, '/room', { method: 'POST', body: '{"code":"BCDF","game":"snark"}', origin: null })).status).toBe(403);
    expect((await call(env, '/room/BCDF', { method: 'DELETE', origin: null })).status).toBe(403);

    // Wrong methods refused with 405.
    expect((await call(env, '/room', { method: 'GET' })).status).toBe(405);
    expect((await call(env, '/room/BCDF', { method: 'POST', body: '{}' })).status).toBe(405);

    // Invalid codes and game slugs rejected.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'AEIO', game: 'snark' }) })).status).toBe(400);
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCD', game: 'snark' }) })).status).toBe(400);
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: '../evil' }) })).status).toBe(400);
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'SNARK' }) })).status).toBe(400);
    expect((await call(env, '/room', { method: 'POST', body: 'not-json' })).status).toBe(400);
    expect((await call(env, '/room', { method: 'POST', body: 'x'.repeat(1024) })).status).toBe(413);

    // Invalid path codes return 404.
    expect((await call(env, '/room/AEIO', { method: 'GET' })).status).toBe(404);
    expect((await call(env, '/room/BCDF/extra', { method: 'GET' })).status).toBe(404);
  });

  it('rate-limits room registrations and lookups per IP', async () => {
    const env = fakeEnv();
    for (let i = 0; i < ROOM_LIMITS.putPerAddressPerMinute; i++) {
      expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'snark' }), ip: '198.51.100.1' })).status).toBe(200);
    }
    const overPut = await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'snark' }), ip: '198.51.100.1' });
    expect(overPut.status).toBe(429);
    expect(Number(overPut.headers.get('retry-after'))).toBeGreaterThan(0);

    // Another IP is unaffected.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'snark' }), ip: '198.51.100.2' })).status).toBe(200);

    // Lookup rate limit per IP.
    for (let i = 0; i < ROOM_LIMITS.getPerAddressPerMinute; i++) {
      expect((await call(env, '/room/BCDF', { method: 'GET', ip: '198.51.100.3' })).status).toBe(200);
    }
    expect((await call(env, '/room/BCDF', { method: 'GET', ip: '198.51.100.3' })).status).toBe(429);
  });

  it('enforces per-room ownership tokens on overwrite and delete, and migrates legacy 3-column rooms tables', async () => {
    const sql = fakeSql();
    // Pre-create legacy 3-column rooms table without `token` to test safe migration.
    sql.exec('CREATE TABLE rooms (code TEXT PRIMARY KEY, game TEXT NOT NULL, updated INTEGER NOT NULL) WITHOUT ROWID');
    const start = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);
    sql.exec('INSERT INTO rooms (code, game, updated) VALUES (?, ?, ?)', 'WXZV', 'snark', start);

    const env = fakeEnv({ LIMITS: fakeNamespace(sql) });
    // Legacy tokenless row can still be read and deleted cleanly.
    expect(await (await call(env, '/room/WXZV', { method: 'GET' })).json()).toEqual({ code: 'WXZV', game: 'snark' });
    expect((await call(env, '/room/WXZV', { method: 'DELETE' })).status).toBe(200);
    expect((await call(env, '/room/WXZV', { method: 'GET' })).status).toBe(404);

    // Register with tokenA.
    const tokenA = 'host-token-aaaaaaaa1111';
    const tokenB = 'host-token-bbbbbbbb2222';
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'snark', token: tokenA }) })).status).toBe(200);

    // Conflicting overwrite with different token or missing token returns 409 and preserves original entry.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'trivia', token: tokenB }) })).status).toBe(409);
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'trivia' }) })).status).toBe(409);
    expect(await (await call(env, '/room/BCDF', { method: 'GET' })).json()).toEqual({ code: 'BCDF', game: 'snark' });

    // Matching token updates (game switch) cleanly.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'BCDF', game: 'trivia', token: tokenA }) })).status).toBe(200);
    expect(await (await call(env, '/room/BCDF', { method: 'GET' })).json()).toEqual({ code: 'BCDF', game: 'trivia' });

    // Delete with missing or mismatched token is refused with 403 and preserves the room.
    expect((await call(env, '/room/BCDF', { method: 'DELETE' })).status).toBe(403);
    expect((await call(env, '/room/BCDF', { method: 'DELETE', headers: { 'x-room-token': tokenB } })).status).toBe(403);
    expect((await call(env, '/room/BCDF', { method: 'GET' })).status).toBe(200);

    // Delete with matching x-room-token removes the room.
    expect((await call(env, '/room/BCDF', { method: 'DELETE', headers: { 'x-room-token': tokenA } })).status).toBe(200);
    expect((await call(env, '/room/BCDF', { method: 'GET' })).status).toBe(404);

    // Once an entry expires, a different token can claim the code.
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'GHJK', game: 'hand', token: tokenA }) })).status).toBe(200);
    nowSpy.mockReturnValue(start + ROOM_TTL_MS + 1);
    expect((await call(env, '/room', { method: 'POST', body: JSON.stringify({ code: 'GHJK', game: 'big2', token: tokenB }) })).status).toBe(200);
    expect(await (await call(env, '/room/GHJK', { method: 'GET' })).json()).toEqual({ code: 'GHJK', game: 'big2' });
  });
});
