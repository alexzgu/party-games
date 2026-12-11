// The community pack library's routes. Browsing, previewing and the export are open to anyone;
// publishing and starring need a magic-words pass; hiding and the dump need LIBRARY_ADMIN.
//   POST   /library/packs            publish or update a pack (pass)
//   GET    /library/packs?game=&q=&sort=stars|new&page=
//   GET    /library/catalog?game=   compact top packs for one game
//   GET    /library/packs/:id        one pack with its items
//   POST   /library/packs/:id/star   star it (pass); DELETE takes the star back
//   POST   /library/packs/:id/hide   {"hidden": true|false} (LIBRARY_ADMIN)
//   GET    /library/export?after=    every pack not hidden, for backups, a page at a time
//   GET    /library/admin/dump?table=packs|stars&after=  raw rows (LIBRARY_ADMIN)
import { clientOf } from './address';
import { deriveKeys, sameBytes, utf8 } from './crypto';
import { sessionSecretOf, type Env, type ExecutionContextLike } from './env';
import { errorResponse, limitResponse, originAllowed, parseOrigins, preflight } from './http';
import { checkList, checkPublish, isLibraryGame, LIBRARY, PACK_ID } from './library';
import { libraryOp, type DumpOp, type ExportCursor, type LibraryLimit, type LibraryOp, type LibraryReply } from './libraryObject';
import { checkPass, REASON, sessionLabel } from './pass';
import { clearCached, keepCached, readCached, readGen } from './readCache';
import { readLimited } from './validate';

type Cors = Record<string, string>;
const METHODS = 'GET, POST, DELETE, OPTIONS';
/** A publish body may carry a little more than the items' 64 KB (name, blurb, keys). */
const MAX_PUBLISH_BYTES = LIBRARY.itemsBytes + 4 * 1024;
const MAX_HIDE_BYTES = 256;

type Route =
  | { kind: 'packs' }
  | { kind: 'pack'; id: string }
  | { kind: 'star'; id: string }
  | { kind: 'hide'; id: string }
  | { kind: 'export' }
  | { kind: 'dump' }
  | { kind: 'catalog' };

function routeOf(path: string): Route | null {
  if (path === '/library/packs') return { kind: 'packs' };
  if (path === '/library/catalog') return { kind: 'catalog' };
  if (path === '/library/admin/dump') return { kind: 'dump' };
  if (path === '/library/export') return { kind: 'export' };
  const m = /^\/library\/packs\/([^/]+)(?:\/(star|hide))?$/.exec(path);
  if (!m || !PACK_ID.test(m[1])) return null;
  return m[2] === 'star' ? { kind: 'star', id: m[1] } : m[2] === 'hide' ? { kind: 'hide', id: m[1] } : { kind: 'pack', id: m[1] };
}

/** The methods each route answers. */
const ALLOW: Record<Route['kind'], string[]> = { packs: ['GET', 'POST'], pack: ['GET'], star: ['POST', 'DELETE'], hide: ['POST'], export: ['GET'], dump: ['GET'], catalog: ['GET'] };

const json = (body: unknown, cors: Cors) => Response.json(body, { headers: { ...cors, 'Cache-Control': 'no-store' } });

export async function library(request: Request, env: Env, path: string, cors: Cors, ctx: ExecutionContextLike): Promise<Response> {
  const allowed = parseOrigins(env.ALLOWED_ORIGINS);
  const origin = request.headers.get('origin');
  const route = routeOf(path);
  if (!route) return errorResponse(404, 'not_found_error', 'Nothing here.', cors);
  if (request.method === 'OPTIONS') return preflight(request, allowed, METHODS);
  if (origin !== null && !originAllowed(origin, allowed)) return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
  if (!ALLOW[route.kind].includes(request.method)) {
    return errorResponse(405, 'invalid_request_error', `Use ${ALLOW[route.kind].join(' or ')}.`, { ...cors, Allow: [...ALLOW[route.kind], 'OPTIONS'].join(', ') });
  }
  if (request.method === 'GET' && (route.kind === 'packs' || route.kind === 'pack') && hasCredentials(request) && !sessionSecretOf(env)) {
    return errorResponse(503, 'api_error', 'The wizard server is not set up yet.', { ...cors, 'Cache-Control': 'no-store' });
  }
  const ask = (op: LibraryOp) => libraryOp(env.LIBRARY, op);
  switch (route.kind) {
    case 'packs': return request.method === 'POST' ? publish(request, env, cors) : list(request, env, cors, ctx);
    case 'pack': return answer(await ask({ op: 'get', id: route.id, viewer: await viewerOf(request, env) }), cors);
    case 'star': return star(request, env, route.id, cors);
    case 'hide': return hide(request, env, route.id, cors, ctx);
    case 'catalog': return catalog(request, env, cors, ctx);
    case 'export': return exportPage(request, env, cors);
    case 'dump': return dumpPage(request, env, cors);
  }
}

/** The session label of a valid pass, or why there is none (a 401, or 503 before the server has a key). */
async function passHolder(request: Request, env: Env, cors: Cors): Promise<{ ok: true; who: string } | { ok: false; response: Response }> {
  const secret = sessionSecretOf(env);
  if (!secret) return { ok: false, response: errorResponse(503, 'api_error', 'The wizard server is not set up yet.', cors) };
  const pass = await checkPass(request, env, await deriveKeys(secret), cors);
  return pass.ok ? { ok: true, who: await sessionLabel(pass.session.sid) } : pass;
}

const hasCredentials = (request: Request): boolean => request.headers.has('authorization') || request.headers.has('x-api-key');

/** On the open routes a pass is optional: a valid one marks the packs it starred, anything else is ignored. */
async function viewerOf(request: Request, env: Env): Promise<string | undefined> {
  if (!hasCredentials(request)) return undefined;
  const p = await passHolder(request, env, {});
  return p.ok ? p.who : undefined;
}

function answer(r: LibraryReply, cors: Cors): Response {
  if (r.ok) {
    const { ok: _, ...body } = r;
    return json(body, cors);
  }
  if (r.status === 404) return errorResponse(404, 'not_found_error', 'That pack is not in the library.', cors);
  return limitResponse(limitMessage(r), r.retryAfter, { ...cors, [REASON]: 'library' });
}

/** What a library 429 says, by what was refused and whose allowance ran out. */
function limitMessage(r: LibraryLimit): string {
  switch (r.what ?? 'publish') {
    case 'star': return r.scope === 'phone' ? 'This phone has changed enough stars for today.' : 'The library has taken enough stars for today.';
    case 'search': return r.scope === 'address'
      ? 'Too many searches from here. Wait a minute, then try again.'
      : 'The library has run enough searches for today. Browse the lists instead, or try again tomorrow.';
    default: return r.scope === 'phone' ? 'This phone has shared enough packs for today.' : 'The library has taken enough packs for today.';
  }
}

/** True on a `*.workers.dev` address, where Cloudflare's edge cache (`caches.default`) stores nothing. */
const onWorkersDev = (url: string): boolean => new URL(url).hostname.endsWith('.workers.dev');

const edgeCache = (url: string): Cache | undefined =>
  onWorkersDev(url) ? undefined : (globalThis.caches as (CacheStorage & { default?: Cache }) | undefined)?.default;

async function publish(request: Request, env: Env, cors: Cors): Promise<Response> {
  const holder = await passHolder(request, env, cors);
  if (!holder.ok) return holder.response;
  const raw = await readLimited(request, MAX_PUBLISH_BYTES);
  if (raw === null) return errorResponse(413, 'request_too_large', `A pack is limited to ${LIBRARY.itemsBytes / 1024} KB.`, cors);
  const pack = checkPublish(raw);
  if (!pack.ok) return errorResponse(400, 'invalid_request_error', pack.message, cors);
  const reply = await libraryOp(env.LIBRARY, { op: 'publish', owner: holder.who, pack: pack.value });
  if (reply.ok) clearCached();
  return answer(reply, cors);
}

async function list(request: Request, env: Env, cors: Cors, ctx: ExecutionContextLike): Promise<Response> {
  const query = checkList(new URL(request.url).searchParams);
  if (!query.ok) return errorResponse(400, 'invalid_request_error', query.message, cors);
  const { game, q, sort, page } = query.value;
  // A search counts against the asker's address (a one-way label, never the IP itself).
  const from = q !== '' ? (await clientOf(request.headers.get('cf-connecting-ip'))).address : undefined;
  const op: LibraryOp = { op: 'list', query: query.value, viewer: await viewerOf(request, env), ...(from ? { from } : {}) };
  if (q !== '' || hasCredentials(request)) return answer(await libraryOp(env.LIBRARY, op), cors);
  return cachedRead(
    request, cors, ctx, 'public, max-age=60', 'Origin, Authorization, X-Api-Key',
    { game: game ?? '', q, sort, page: String(page) }, () => libraryOp(env.LIBRARY, op),
  );
}

async function catalog(request: Request, env: Env, cors: Cors, ctx: ExecutionContextLike): Promise<Response> {
  const game = new URL(request.url).searchParams.get('game');
  if (!isLibraryGame(game)) return errorResponse(400, 'invalid_request_error', `game must be one of ${LIBRARY.games.join(', ')}.`, cors);
  return cachedRead(
    request, cors, ctx, 'public, max-age=60, s-maxage=300', 'Origin',
    { game }, () => libraryOp(env.LIBRARY, { op: 'catalog', game }),
  );
}

/**
 * Public data under a canonical URL with no credential or Origin headers, looked up first in this
 * isolate's cache (readCache.ts), then in the edge cache (not on `*.workers.dev`, where it stores
 * nothing), then loaded from the Library object; each hit or load fills the caches before it.
 * CORS is added per request, never stored. Failures in the edge cache do not break library reads.
 */
async function cachedRead(request: Request, cors: Cors, ctx: ExecutionContextLike, cacheControl: string, vary: string,
  params: Record<string, string>, load: () => Promise<LibraryReply>): Promise<Response> {
  const url = new URL(request.url);
  url.search = new URLSearchParams(params).toString();
  const keyUrl = url.toString();
  const now = Date.now();
  let body = readCached(keyUrl, now);
  if (body === undefined) {
    const gen = readGen();
    const cache = edgeCache(keyUrl);
    const key = new Request(keyUrl);
    try {
      const hit = await cache?.match(key);
      if (hit) body = await hit.text();
    } catch {
      // Treat cache failures as misses.
    }
    if (body === undefined) {
      const reply = await load();
      if (!reply.ok) return answer(reply, cors);
      const { ok: _, ...fields } = reply;
      body = JSON.stringify(fields);
      if (cache) {
        const copy = new Response(body, { headers: { 'content-type': 'application/json', 'Cache-Control': cacheControl } });
        ctx.waitUntil(Promise.resolve().then(() => { if (readGen() === gen) return cache.put(key, copy); }).catch(() => {}));
      }
    }
    keepCached(keyUrl, body, now, gen);
  }
  return new Response(body, { headers: { ...cors, 'content-type': 'application/json', 'Cache-Control': cacheControl, Vary: vary } });
}

async function star(request: Request, env: Env, id: string, cors: Cors): Promise<Response> {
  const holder = await passHolder(request, env, cors);
  if (!holder.ok) return holder.response;
  const reply = await libraryOp(env.LIBRARY, { op: 'star', id, who: holder.who, on: request.method === 'POST' });
  if (reply.ok) clearCached();
  return answer(reply, cors);
}

/** "<created>:<id>" from the page before, or null for the first page. */
function cursorOf(text: string | null): ExportCursor | null | undefined {
  if (!text) return null;
  const m = /^(\d{1,16}):([A-Za-z0-9_-]{12})$/.exec(text);
  return m ? { created: Number(m[1]), id: m[2] } : undefined;
}

/** One export page, passed through as the library object wrote it (never parsed here). */
async function exportPage(request: Request, env: Env, cors: Cors): Promise<Response> {
  const after = cursorOf(new URL(request.url).searchParams.get('after'));
  if (after === undefined) return errorResponse(400, 'invalid_request_error', 'after must be the "next" of the page before.', cors);
  const stub = env.LIBRARY.get(env.LIBRARY.idFromName('library'));
  const res = await stub.fetch('https://library.internal/', { method: 'POST', body: JSON.stringify({ op: 'export', after } satisfies LibraryOp) });
  if (!res.ok) throw new Error('library export failed');
  return new Response(res.body, { headers: { ...cors, 'content-type': 'application/json', 'Cache-Control': 'no-store' } });
}

/** Compares digests, so neither the length nor the first difference shows in the timing. */
async function sameSecret(given: string, secret: string): Promise<boolean> {
  const digest = async (t: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(t)));
  return sameBytes(await digest(given), await digest(secret));
}

async function adminStatus(request: Request, env: Env): Promise<200 | 401 | 403> {
  const secret = (env.LIBRARY_ADMIN ?? '').trim();
  const given = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  if (!given) return 401;
  return secret && await sameSecret(given, secret) ? 200 : 403;
}

function dumpOpOf(table: DumpOp['table'], cursor: string | null): DumpOp | undefined {
  if (cursor === null) return { op: 'dump', table, after: null };
  if (table === 'packs') {
    const m = /^packs:(\d{1,16}):([A-Za-z0-9_-]{12})$/.exec(cursor);
    if (m && Number.isSafeInteger(Number(m[1]))) return { op: 'dump', table, after: { created: Number(m[1]), id: m[2] } };
  } else {
    const m = /^stars:([A-Za-z0-9_-]{12}):([A-Za-z0-9_-]{22})$/.exec(cursor);
    if (m) return { op: 'dump', table, after: { packId: m[1], who: m[2] } };
  }
  return undefined;
}

async function dumpPage(request: Request, env: Env, cors: Cors): Promise<Response> {
  const status = await adminStatus(request, env);
  if (status !== 200) return errorResponse(status, status === 401 ? 'authentication_error' : 'permission_error', 'Only the owner may dump the library.', cors);
  const params = new URL(request.url).searchParams;
  const table = params.get('table');
  if (params.getAll('table').length !== 1 || (table !== 'packs' && table !== 'stars')) {
    return errorResponse(400, 'invalid_request_error', 'table must be packs or stars.', cors);
  }
  const op = dumpOpOf(table, params.get('after'));
  if (!op || params.getAll('after').length > 1) return errorResponse(400, 'invalid_request_error', 'after must be the "next" of the page before.', cors);
  const stub = env.LIBRARY.get(env.LIBRARY.idFromName('library'));
  const res = await stub.fetch('https://library.internal/', { method: 'POST', body: JSON.stringify(op) });
  if (!res.ok) throw new Error('library dump failed');
  return new Response(res.body, { headers: { ...cors, 'content-type': 'application/json', 'Cache-Control': 'no-store' } });
}

async function hide(request: Request, env: Env, id: string, cors: Cors, ctx: ExecutionContextLike): Promise<Response> {
  if (await adminStatus(request, env) !== 200) return errorResponse(403, 'permission_error', 'Only the owner may hide packs.', cors);
  const raw = await readLimited(request, MAX_HIDE_BYTES);
  if (raw === null) return errorResponse(413, 'request_too_large', 'Send only {"hidden": true} or {"hidden": false}.', cors);
  // Only an explicit true or false changes anything.
  let hidden: unknown = null;
  try {
    hidden = JSON.parse(raw)?.hidden;
  } catch {
    /* answered below */
  }
  if (typeof hidden !== 'boolean') return errorResponse(400, 'invalid_request_error', 'Send {"hidden": true} or {"hidden": false}.', cors);
  const reply = await libraryOp(env.LIBRARY, { op: 'hide', id, hidden });
  if (reply.ok) clearCached();
  if (reply.ok && 'game' in reply && reply.game) {
    const url = new URL('/library/catalog', request.url);
    url.search = new URLSearchParams({ game: reply.game }).toString();
    const cache = edgeCache(url.toString());
    if (cache) ctx.waitUntil(Promise.resolve().then(() => cache.delete(new Request(url))).catch(() => {}));
  }
  return answer(reply, cors);
}
