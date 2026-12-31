// Optional Cloudflare Calls TURN relay credential endpoint (POST /ice).
// When TURN_KEY_ID and TURN_API_TOKEN are both configured, mints short-lived (12-hour) ephemeral
// ICE credentials so WebRTC rooms work across strict campus/mobile NATs. When either secret is
// unset, returns 200 { iceServers: [] } cleanly with zero error. Never logs or leaks tokens.
import { clientOf } from './address';
import type { Env } from './env';
import { errorResponse, limitResponse, originAllowed, parseOrigins, preflight } from './http';
import { limit } from './limitsObject';

type Cors = Record<string, string>;

export const TURN_TTL_SECONDS = 43_200; // 12 hours
const METHODS = 'POST, OPTIONS';
const KEY_ID_SHAPE = /^[A-Za-z0-9_-]{1,128}$/;
const ICE_URL_SCHEME = /^(?:stuns?|turns?):/i;

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

function cleanServer(entry: unknown): IceServer | null {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const r = entry as Record<string, unknown>;
  let urls: string | string[] | null = null;
  if (typeof r.urls === 'string' && ICE_URL_SCHEME.test(r.urls.trim())) {
    urls = r.urls.trim();
  } else if (Array.isArray(r.urls)) {
    const list = r.urls.filter((u): u is string => typeof u === 'string' && ICE_URL_SCHEME.test(u.trim())).map((u) => u.trim());
    if (list.length) urls = list;
  }
  if (!urls) return null;
  const out: IceServer = { urls };
  if (typeof r.username === 'string' && r.username) out.username = r.username;
  if (typeof r.credential === 'string' && r.credential) out.credential = r.credential;
  return out;
}

/** Validates Cloudflare Calls TURN payload, accepting either `{ iceServers: [...] }` or `{ iceServers: { urls, ... } }`. */
function parseIceServers(payload: unknown): IceServer[] | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const raw = (payload as Record<string, unknown>).iceServers;
  if (Array.isArray(raw)) {
    const list = raw.map(cleanServer).filter((s): s is IceServer => s !== null);
    return list.length ? list : null;
  }
  const single = cleanServer(raw);
  return single ? [single] : null;
}

export async function ice(request: Request, env: Env, cors: Cors): Promise<Response> {
  const allowed = parseOrigins(env.ALLOWED_ORIGINS);
  const origin = request.headers.get('origin');
  if (request.method === 'OPTIONS') return preflight(request, allowed, METHODS);
  if (origin === null || !originAllowed(origin, allowed)) {
    return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
  }
  if (request.method !== 'POST') {
    return errorResponse(405, 'invalid_request_error', 'Use POST.', { ...cors, Allow: METHODS });
  }
  const { address } = await clientOf(request.headers.get('cf-connecting-ip'));
  const slot = await limit(env.LIMITS, { op: 'ice', address });
  if (!slot.ok) return limitResponse('Too many relay requests. Try again later.', slot.retryAfter, cors);

  const keyId = env.TURN_KEY_ID?.trim() ?? '';
  const token = env.TURN_API_TOKEN?.trim() ?? '';
  if (!keyId || !token) {
    return Response.json({ iceServers: [] }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
  }
  if (!KEY_ID_SHAPE.test(keyId)) {
    return errorResponse(502, 'api_error', 'The relay service is not configured properly.', cors);
  }

  let upstream: Response;
  try {
    // redirect: 'manual' ensures the Bearer token never follows a redirect elsewhere.
    upstream = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ ttl: TURN_TTL_SECONDS }),
      redirect: 'manual',
    });
  } catch {
    return errorResponse(502, 'api_error', 'Could not reach the relay service.', cors);
  }

  if (!upstream.ok) {
    await upstream.body?.cancel();
    return errorResponse(502, 'api_error', 'The relay service refused the request.', cors);
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return errorResponse(502, 'api_error', 'The relay service returned an unreadable response.', cors);
  }

  const iceServers = parseIceServers(payload);
  if (!iceServers) {
    return errorResponse(502, 'api_error', 'The relay service returned no valid servers.', cors);
  }
  return Response.json({ iceServers }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
}
