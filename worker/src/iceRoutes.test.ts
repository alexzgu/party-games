// Optional Cloudflare Calls TURN relay credential route (POST /ice) through the Worker fetch handler.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { ICE_LIMITS } from './limitsObject';
import { TURN_TTL_SECONDS } from './iceRoutes';
import { SITE, fakeCtx, fakeEnv, fakeNamespace, fakeSql } from './testing';
import type { Env } from './env';

const W = 'https://jerkbox-wizard.test';

function callIce(env: Env, init: RequestInit & { ip?: string; origin?: string | null } = {}) {
  const headers = new Headers(init.headers);
  if (init.origin === undefined) headers.set('origin', SITE);
  else if (init.origin !== null) headers.set('origin', init.origin);
  headers.set('cf-connecting-ip', init.ip ?? '203.0.113.20');
  const ctx = fakeCtx();
  return worker.fetch(new Request(W + '/ice', { method: init.method ?? 'POST', ...init, headers }), env, ctx);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('optional TURN credential route (POST /ice)', () => {
  it('returns 200 { iceServers: [] } with Cache-Control: no-store when secrets are unset', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    for (const over of [
      {},
      { TURN_KEY_ID: 'key-only', TURN_API_TOKEN: undefined },
      { TURN_KEY_ID: undefined, TURN_API_TOKEN: 'token-only' },
      { TURN_KEY_ID: '   ', TURN_API_TOKEN: 'token-only' },
    ]) {
      const env = fakeEnv(over);
      const res = await callIce(env);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
      expect(await res.json()).toEqual({ iceServers: [] });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('calls Cloudflare Calls TURN API with Bearer token and 12h TTL, normalizing both array and single-object payloads', async () => {
    const calls: { url: string; headers: Headers; body: string; redirect?: RequestRedirect }[] = [];
    const serverObj = {
      urls: ['stun:stun.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:5349?transport=tcp'],
      username: 'fake-user',
      credential: 'fake-cred',
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init.headers), body: String(init.body), redirect: init.redirect });
      return Response.json(calls.length === 1 ? { iceServers: serverObj } : { iceServers: [serverObj] });
    }));

    const env = fakeEnv({ TURN_KEY_ID: 'turn-key-123', TURN_API_TOKEN: 'super-secret-turn-token' });
    const first = await callIce(env);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(await first.json()).toEqual({ iceServers: [serverObj] });

    const second = await callIce(env);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ iceServers: [serverObj] });

    expect(calls).toHaveLength(2);
    expect(calls[0].url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/turn-key-123/credentials/generate-ice-servers');
    expect(calls[0].headers.get('authorization')).toBe('Bearer super-secret-turn-token');
    expect(calls[0].redirect).toBe('manual');
    expect(JSON.parse(calls[0].body)).toEqual({ ttl: TURN_TTL_SECONDS });
  });

  it('never leaks tokens or upstream details on failure, bad status, or invalid payload', async () => {
    const token = 'secret-turn-token-do-not-leak';
    const env = fakeEnv({ TURN_KEY_ID: 'turn-key-123', TURN_API_TOKEN: token });

    const failures: (() => Promise<Response>)[] = [
      async () => { throw new Error(`connection failed for ${token}`); },
      async () => new Response(`invalid token ${token}`, { status: 401 }),
      async () => new Response('not json', { status: 200 }),
      async () => Response.json({ iceServers: [{ urls: 'javascript:alert(1)' }] }),
      async () => Response.json({ iceServers: [] }),
    ];

    for (const fn of failures) {
      vi.stubGlobal('fetch', vi.fn(fn));
      const res = await callIce(env);
      expect(res.status).toBe(502);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const text = await res.text();
      expect(text).not.toContain(token);
      expect(text).not.toContain('turn-key-123');
    }
  });

  it('enforces CORS, origin checks, method restrictions, and per-IP hourly rate limits', async () => {
    const env = fakeEnv();
    const pre = await callIce(env, { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST' } });
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST');

    expect((await callIce(env, { origin: 'https://evil.test' })).status).toBe(403);
    expect((await callIce(env, { origin: null })).status).toBe(403);
    expect((await callIce(env, { method: 'GET' })).status).toBe(405);

    for (let i = 0; i < ICE_LIMITS.perAddressPerHour; i++) {
      expect((await callIce(env, { ip: '198.51.100.55' })).status).toBe(200);
    }
    const limited = await callIce(env, { ip: '198.51.100.55' });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);

    // Another IP is unaffected.
    expect((await callIce(env, { ip: '198.51.100.56' })).status).toBe(200);
  });

  it('persists /ice hourly counters in SQLite across DO eviction and resets/prunes in the next hour', async () => {
    const sql = fakeSql();
    const start = 1_700_000_400_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);

    const env1 = fakeEnv({ LIMITS: fakeNamespace(sql) });
    for (let i = 0; i < ICE_LIMITS.perAddressPerHour; i++) {
      expect((await callIce(env1, { ip: '198.51.100.77' })).status).toBe(200);
    }

    // Simulate DO eviction: brand-new Limits object backed by the same SQLite database.
    const env2 = fakeEnv({ LIMITS: fakeNamespace(sql) });
    const stillLimited = await callIce(env2, { ip: '198.51.100.77' });
    expect(stillLimited.status).toBe(429);

    // Advancing to the next hour bucket resets the limit and prunes prior hour rows.
    nowSpy.mockReturnValue(start + ICE_LIMITS.windowMs);
    expect((await callIce(env2, { ip: '198.51.100.77' })).status).toBe(200);
    const oldBucket = Math.floor(start / ICE_LIMITS.windowMs);
    const leftover = sql.exec('SELECT * FROM ice_hits WHERE hour_bucket = ?', oldBucket).toArray();
    expect(leftover).toHaveLength(0);
  });
});
