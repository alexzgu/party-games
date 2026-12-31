// The wizard server: a friend's phone trades a party phrase for a session token (POST /redeem),
// then requests generation (POST /v1/generate or legacy POST /v1/messages). The server checks
// the pass and the request, reserves the daily allowance, and forwards it with its own
// key, streaming the answer back. /library/… is the community pack library (libraryRoutes.ts).
// Nothing here logs a phrase, token, key or body.
import { clientOf } from './address';
import { deriveKeys, type Keys } from './crypto';
import { sessionSecretOf, type Env, type ExecutionContextLike } from './env';
import { corsHeaders, errorResponse, limitResponse, originAllowed, parseOrigins, preflight } from './http';
import { ice } from './iceRoutes';
import { library } from './libraryRoutes';
import { LIMITS, type TokenReservation } from './limits';
import { limit, type LimitReply } from './limitsObject';
import { checkPass, REASON } from './pass';
import { ANTHROPIC_MESSAGES, callProvider, extraTokens, failedStatus, normalizeStream, providerTargets } from './providers';
import { guessesFrom, matchGuesses, MAX_PHRASE_LENGTH } from './phrase';
import { room } from './roomRoutes';
import { newSession, signToken } from './token';
import { apiVersion, checkBetas, checkGenerateBody, checkMessageBody, MAX_BODY_BYTES, readLimited, readLimitedBody } from './validate';

export { Limits } from './limitsObject';
export { Library } from './libraryObject';

const MAX_REDEEM_BYTES = 1024;
type Cors = Record<string, string>;

/**
 * API answers known to cost nothing, so their reservation is given back: a 4xx (the request was
 * refused before it ran) or 529 (overloaded, not run). Anything else, a 5xx or a connection that
 * failed after sending, may have run, so it stays counted.
 */
export const unbilled = (status: number) => (status >= 400 && status < 500) || status === 529;

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContextLike): Promise<Response> {
    const cors = corsHeaders(request.headers.get('origin'), parseOrigins(env.ALLOWED_ORIGINS));
    try {
      return await handle(request, env, ctx, cors);
    } catch {
      // Something failed unexpectedly (the counters' Durable Object, say). Answer with the CORS
      // headers, so the phone can read that it was the server and not its connection; no details.
      return errorResponse(500, 'api_error', 'The wizard server hit a problem.', { ...cors, [REASON]: 'server' });
    }
  },
};

async function handle(request: Request, env: Env, ctx: ExecutionContextLike, cors: Cors): Promise<Response> {
  const allowed = parseOrigins(env.ALLOWED_ORIGINS);
  const origin = request.headers.get('origin');
  const path = new URL(request.url).pathname;
  if (path === '/library' || path.startsWith('/library/')) return library(request, env, path, cors, ctx);
  if (path === '/room' || path.startsWith('/room/')) return room(request, env, path, cors);
  if (path === '/ice') return ice(request, env, cors);
  if (path !== '/redeem' && path !== '/v1/messages' && path !== '/v1/generate') return errorResponse(404, 'not_found_error', 'Nothing here.', cors);
  if (request.method === 'OPTIONS') return preflight(request, allowed);
  // A browser on another site gets nothing; tools without an Origin still meet every other check.
  if (origin !== null && !originAllowed(origin, allowed)) return errorResponse(403, 'permission_error', 'This site may not use the wizard server.', cors);
  if (request.method !== 'POST') return errorResponse(405, 'invalid_request_error', 'Use POST.', { ...cors, Allow: 'POST, OPTIONS' });
  const secret = sessionSecretOf(env);
  if (!secret) return errorResponse(503, 'api_error', 'The wizard server is not set up yet.', cors);
  const keys = await deriveKeys(secret);
  if (path === '/redeem') return redeem(request, env, keys, cors);
  if (path === '/v1/generate') return generate(request, env, ctx, keys, cors);
  const anthropic = env.ANTHROPIC_API_KEY?.trim();
  if (!anthropic) return errorResponse(503, 'api_error', 'The Anthropic provider is not set up.', cors);
  return messages(request, env, ctx, keys, cors, anthropic);
}

async function redeem(request: Request, env: Env, keys: Keys, cors: Cors): Promise<Response> {
  const raw = await readLimited(request, MAX_REDEEM_BYTES);
  if (raw === null) return errorResponse(413, 'request_too_large', 'That is far too long for magic words.', cors);
  let phrase: unknown;
  try {
    phrase = JSON.parse(raw)?.phrase;
  } catch {
    /* answered below */
  }
  if (typeof phrase !== 'string' || !phrase.trim() || phrase.length > MAX_PHRASE_LENGTH) {
    return errorResponse(400, 'invalid_request_error', 'Send {"phrase": "<the magic words>"}.', cors);
  }
  // Each word is a guess, and so is the whole phrase; only punctuation is nothing to check or count.
  const guesses = guessesFrom(phrase);
  if (!guesses.length) return errorResponse(401, 'authentication_error', 'Those are not the magic words.', cors);
  const who = await clientOf(request.headers.get('cf-connecting-ip'));
  const slot = await limit(env.LIMITS, { op: 'guess', ...who, count: guesses.length });
  if (!slot.ok) return limitResponse('Too many wrong guesses. Wait, then try again.', slot.retryAfter, { ...cors, [REASON]: 'guesses' });
  // With fewer guesses left than the submission holds, only the first `granted` are checked.
  const granted = slot.granted ?? 1;
  const pid = await matchGuesses(keys, guesses.slice(0, granted), env.PARTY_PHRASES);
  if (!pid) return errorResponse(401, 'authentication_error', 'Those are not the magic words.', cors);
  const counted = await limit(env.LIMITS, { op: 'redeemed', ...who, at: slot.at ?? 0, fresh: slot.fresh === true, count: granted });
  if (!counted.ok) return limitResponse('The magic words were said too often from here today.', counted.retryAfter, { ...cors, [REASON]: 'redeems' });
  const session = newSession(pid, Date.now());
  const token = await signToken(keys.session, session);
  return Response.json({ token, expires: session.exp }, { headers: { ...cors, 'Cache-Control': 'no-store' } });
}

function wizardLimit(slot: Extract<LimitReply, { ok: false }>, cors: Cors): Response {
  if (slot.scope === 'web') {
    return limitResponse("Today's fact-check web searches are used up. Try again tomorrow, or check without the web.", slot.retryAfter, { ...cors, [REASON]: 'web' });
  }
  const phone = slot.scope === 'session';
  const why = phone ? "This phone has used today's wizard allowance."
    : slot.scope === 'tokens' ? "The wizard provider's token allowance for today is used up."
    : "The party's wizard allowance for today is used up.";
  return limitResponse(why, slot.retryAfter, { ...cors, [REASON]: phone ? 'phone' : 'party' });
}

async function messages(request: Request, env: Env, ctx: ExecutionContextLike, keys: Keys, cors: Cors, anthropic: string): Promise<Response> {
  const verdict = await checkPass(request, env, keys, cors);
  if (!verdict.ok) return verdict.response;
  const raw = await readLimitedBody(request, MAX_BODY_BYTES);
  if (raw === null) return errorResponse(413, 'request_too_large', `Requests here are limited to ${MAX_BODY_BYTES / 1024} KB.`, cors);
  const body = checkMessageBody(raw.text);
  if (!body.ok) return errorResponse(400, 'invalid_request_error', body.message, cors);
  const betas = checkBetas(request.headers.get('anthropic-beta'));
  if (!betas.ok) return errorResponse(400, 'invalid_request_error', betas.message, cors);

  const session = verdict.session.sid;
  const reservation: TokenReservation = { bucket: 'anthropic', tokens: tokenEstimate(raw.bytes, Number(body.value.max_tokens)) };
  const slot = await limit(env.LIMITS, { op: 'spend', session, candidates: [reservation] });
  if (!slot.ok) return wizardLimit(slot, cors);
  const day = slot.day ?? '';
  const giveBack = () => ctx.waitUntil(limit(env.LIMITS, { op: 'unspend', session, day, reservation }));

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'anthropic-version': apiVersion(request.headers.get('anthropic-version')),
    'x-api-key': anthropic,
  };
  let upstream: Response;
  try {
    // The re-serialised checked object, so the API reads exactly what was checked.
    // redirect 'manual': the key header never follows a redirect anywhere.
    upstream = await fetch(ANTHROPIC_MESSAGES, { method: 'POST', headers, body: JSON.stringify(body.value), redirect: 'manual' });
  } catch {
    // The request may have reached the API before the connection failed, so the reservation stays.
    return errorResponse(502, 'api_error', 'The wizard server could not reach its crystal ball.', cors);
  }
  if (unbilled(upstream.status)) giveBack();
  // The server's own key failing is the host's problem; a 401 here would wrongly end the phone's session.
  if (upstream.status === 401 || upstream.status === 403) {
    await upstream.body?.cancel();
    return errorResponse(502, 'api_error', "The wizard server's own key was refused. The host needs to check it.", cors);
  }
  if (upstream.status >= 300 && upstream.status < 400) {
    await upstream.body?.cancel();
    return errorResponse(502, 'api_error', 'The crystal ball tried to send the wizard server elsewhere; it did not follow.', cors);
  }
  const out = new Headers(cors);
  for (const h of ['content-type', 'request-id', 'retry-after']) {
    const v = upstream.headers.get(h);
    if (v) out.set(h, v);
  }
  out.set('Cache-Control', 'no-store');
  return new Response(upstream.body, { status: upstream.status, headers: out });
}

// Keep the reservation on success or uncertain billing, even if the client disconnects.
const tokenEstimate = (rawBytes: number, output: number) => Math.ceil(rawBytes / 4) + output;
const FAILOVER_STATUSES = new Set([401, 403, 429, 500, 502, 503, 529]);

function generateError(status: number, retryAfter: string | null, headers: Cors): Response {
  if (status === 401 || status === 403) {
    return errorResponse(502, 'api_error', "The wizard server's own key was refused. The host needs to check it.", headers);
  }
  if (status === 429) {
    const out = retryAfter && /^\d+$/.test(retryAfter) ? { ...headers, 'Retry-After': retryAfter } : headers;
    return errorResponse(429, 'rate_limit_error', 'The wizard provider is busy. Try again later.', out);
  }
  return errorResponse(502, 'api_error', 'The wizard provider did not return a stream.', headers);
}

async function generate(request: Request, env: Env, ctx: ExecutionContextLike, keys: Keys, cors: Cors): Promise<Response> {
  const pass = await checkPass(request, env, keys, cors);
  if (!pass.ok) return pass.response;
  const raw = await readLimitedBody(request, MAX_BODY_BYTES);
  if (!raw) return errorResponse(413, 'request_too_large', `Requests here are limited to ${MAX_BODY_BYTES / 1024} KB.`, cors);
  const body = checkGenerateBody(raw.text);
  if (!body.ok) return errorResponse(400, 'invalid_request_error', body.message, body.reason ? { ...cors, [REASON]: body.reason } : cors);
  const web = body.value.web;
  if (web && env.WEB_VERIFY !== 'on') {
    return errorResponse(400, 'invalid_request_error', 'Web checks are switched off on this wizard server.', { ...cors, [REASON]: 'web_off' });
  }

  const targets = providerTargets(env, body.value);
  if (!targets.length) return errorResponse(503, 'api_error', body.value.private !== false
    ? 'Private packs cannot use the shared-traffic key.' : 'The requested wizard provider is not set up.',
    body.value.provider && body.value.provider !== 'auto' ? { ...cors, [REASON]: 'provider' } : cors);
  const session = pass.session.sid;
  // Each allowed search also reads result pages back in as input.
  const searches = web?.max_searches ?? 0;
  const base = tokenEstimate(raw.bytes, body.value.max_tokens) + searches * LIMITS.web.tokensPerSearch;

  let offset = 0;
  let lastError: Response | undefined;
  while (offset < targets.length) {
    const remaining = targets.slice(offset);
    const candidates = remaining.map((t) => ({ bucket: t.bucket, tokens: base + extraTokens(t) }));
    const slot = await limit(env.LIMITS, { op: 'spend', session, candidates, searches });
    if (!slot.ok) return lastError ?? wizardLimit(slot, cors);
    const chosenIdx = targets.findIndex((t, i) => i >= offset && t.bucket === slot.bucket);
    if (chosenIdx < 0) {
      if (slot.bucket) {
        const tokens = candidates.find((c) => c.bucket === slot.bucket)?.tokens ?? base;
        await limit(env.LIMITS, { op: 'unspend', session, day: slot.day ?? '', reservation: { bucket: slot.bucket, tokens }, searches }).catch(() => {});
      }
      throw new Error('Missing reserved provider');
    }
    const target = targets[chosenIdx];
    const reservation: TokenReservation = { bucket: target.bucket, tokens: base + extraTokens(target) };
    const day = slot.day ?? '';
    // Searches are given back with the tokens: an unbilled answer ran no search either.
    const refund = () => limit(env.LIMITS, { op: 'unspend', session, day, reservation, searches }).catch(() => {});
    const headers: Cors = {
      ...cors, 'Cache-Control': 'no-store', 'x-wizard-provider': target.provider,
      ...(target.shared && { 'x-wizard-shared': '1' }),
      ...(web && { 'x-wizard-web-left': String(slot.webLeft ?? 0) }),
    };
    const hasMore = chosenIdx + 1 < targets.length;

    let upstream: Response;
    try {
      upstream = await callProvider(target, body.value, request.signal);
    } catch {
      if (request.signal.aborted) {
        return errorResponse(502, 'api_error', 'The wizard server could not reach its crystal ball.', headers);
      }
      lastError = errorResponse(502, 'api_error', 'The wizard server could not reach its crystal ball.', headers);
      if (hasMore) {
        await refund();
        offset = chosenIdx + 1;
        continue;
      }
      ctx.waitUntil(refund());
      return lastError;
    }

    if (upstream.ok && upstream.body && /^text\/event-stream(?:\s*;|$)/i.test(upstream.headers.get('content-type') ?? '')) {
      const mode = web && target.provider === 'openai' ? 'openai_responses' : target.provider;
      return new Response(normalizeStream(upstream.body, mode), {
        headers: { ...headers, 'content-type': 'text/event-stream; charset=utf-8' },
      });
    }

    const status = await failedStatus(target, upstream);
    if (status === 400) {
      ctx.waitUntil(refund());
      return errorResponse(400, 'invalid_request_error', 'That request was rejected by the AI provider.', headers);
    }
    if (FAILOVER_STATUSES.has(status)) {
      lastError = generateError(status, upstream.headers.get('retry-after'), headers);
      if (hasMore && !request.signal.aborted) {
        await refund();
        offset = chosenIdx + 1;
        continue;
      }
      ctx.waitUntil(refund());
      return lastError;
    }
    if (unbilled(status)) ctx.waitUntil(refund());
    return errorResponse(502, 'api_error', 'The wizard provider did not return a stream.', headers);
  }
  return lastError ?? errorResponse(502, 'api_error', 'The wizard provider did not return a stream.', cors);
}
