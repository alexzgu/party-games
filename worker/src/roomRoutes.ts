// Ephemeral 4-letter room directory: lets a friend enter just the 4-letter room code on the home
// screen and jump straight to the right game, without needing a separate Durable Object class.
//   POST   /room          { code, game } -> { ok: true } (4-hour TTL in Limits SQLite)
//   GET    /room/:code    -> { code, game } or 404
//   DELETE /room/:code    -> { ok: true } (best-effort cleanup on room close)
import { clientOf } from './address';
import type { Env } from './env';
import { errorResponse, limitResponse, originAllowed, parseOrigins, preflight } from './http';
import { limit } from './limitsObject';
import { readLimited } from './validate';

type Cors = Record<string, string>;

const MAX_ROOM_BYTES = 512;
/** Matches CODE_LETTERS & CODE_LENGTH in src/lib/room/code.ts. */
const ROOM_CODE = /^[BCDFGHJKMNPQRSTVWXZ]{4}$/;
/** Lowercase game slug (e.g. "snark", "big2", "holdem", "trivia"). */
const GAME_SLUG = /^[a-z][a-z0-9]{1,15}$/;
/** Optional client-generated room ownership token. */
const ROOM_TOKEN = /^[A-Za-z0-9_-]{8,64}$/;

const json = (body: unknown, cors: Cors) =>
  Response.json(body, { headers: { ...cors, 'Cache-Control': 'no-store' } });

type Route = { kind: 'root' } | { kind: 'code'; code: string };

function routeOf(path: string): Route | null {
  if (path === '/room') return { kind: 'root' };
  const m = /^\/room\/([^/]+)$/.exec(path);
  if (!m) return null;
  const code = m[1].toUpperCase();
  return ROOM_CODE.test(code) ? { kind: 'code', code } : null;
}

export async function room(request: Request, env: Env, path: string, cors: Cors): Promise<Response> {
  const allowed = parseOrigins(env.ALLOWED_ORIGINS);
  const origin = request.headers.get('origin');
  const route = routeOf(path);
  if (!route) return errorResponse(404, 'not_found_error', 'Room not found.', cors);
  const methods = route.kind === 'root' ? 'POST, OPTIONS' : 'GET, DELETE, OPTIONS';
  if (request.method === 'OPTIONS') return preflight(request, allowed, methods);
  if (route.kind === 'root') {
    if (request.method !== 'POST') {
      if (origin !== null && !originAllowed(origin, allowed)) {
        return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
      }
      return errorResponse(405, 'invalid_request_error', 'Use POST.', { ...cors, Allow: methods });
    }
    if (origin === null || !originAllowed(origin, allowed)) {
      return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
    }
    return register(request, env, cors);
  }
  if (request.method !== 'GET' && request.method !== 'DELETE') {
    if (origin !== null && !originAllowed(origin, allowed)) {
      return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
    }
    return errorResponse(405, 'invalid_request_error', 'Use GET or DELETE.', { ...cors, Allow: methods });
  }
  if (request.method === 'GET') {
    if (origin !== null && !originAllowed(origin, allowed)) {
      return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
    }
    const { address } = await clientOf(request.headers.get('cf-connecting-ip'));
    const slot = await limit(env.LIMITS, { op: 'roomGet', code: route.code, address });
    if (!slot.ok) return limitResponse('Too many room lookups. Wait a moment, then try again.', slot.retryAfter, cors);
    if (!slot.room) return errorResponse(404, 'not_found_error', 'Room not found.', cors);
    return json({ code: slot.room.code, game: slot.room.game }, cors);
  }
  if (origin === null || !originAllowed(origin, allowed)) {
    return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
  }
  const rawToken = request.headers.get('x-room-token') ?? new URL(request.url).searchParams.get('token') ?? '';
  const token = rawToken.trim();
  if (token && !ROOM_TOKEN.test(token)) {
    return errorResponse(400, 'invalid_request_error', 'Invalid room token.', cors);
  }
  const { address } = await clientOf(request.headers.get('cf-connecting-ip'));
  const slot = await limit(env.LIMITS, { op: 'roomDelete', code: route.code, address, token });
  if (!slot.ok) return limitResponse('Too many room requests. Wait a moment, then try again.', slot.retryAfter, cors);
  if (slot.conflict) return errorResponse(403, 'permission_error', 'Not authorized to remove this room.', cors);
  return json({ ok: true }, cors);
}

async function register(request: Request, env: Env, cors: Cors): Promise<Response> {
  const raw = await readLimited(request, MAX_ROOM_BYTES);
  if (raw === null) return errorResponse(413, 'request_too_large', 'That room registration is too large.', cors);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    /* answered below */
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return errorResponse(400, 'invalid_request_error', 'Send {"code": "BCDF", "game": "snark"}.', cors);
  }
  const record = parsed as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code.trim().toUpperCase() : '';
  const game = typeof record.game === 'string' ? record.game.trim() : '';
  const rawToken = record.token === undefined ? '' : typeof record.token === 'string' ? record.token.trim() : null;
  if (!ROOM_CODE.test(code)) {
    return errorResponse(400, 'invalid_request_error', 'code must be a valid 4-letter room code.', cors);
  }
  if (!GAME_SLUG.test(game)) {
    return errorResponse(400, 'invalid_request_error', 'game must be a valid game id.', cors);
  }
  if (rawToken === null || (rawToken !== '' && !ROOM_TOKEN.test(rawToken))) {
    return errorResponse(400, 'invalid_request_error', 'token must be 8-64 URL-safe characters.', cors);
  }
  const { address } = await clientOf(request.headers.get('cf-connecting-ip'));
  const slot = await limit(env.LIMITS, { op: 'roomPut', code, game, address, token: rawToken });
  if (!slot.ok) return limitResponse('Too many room updates. Wait a moment, then try again.', slot.retryAfter, cors);
  if (slot.conflict) return errorResponse(409, 'permission_error', 'That room code is already in use.', cors);
  return json({ ok: true }, cors);
}
