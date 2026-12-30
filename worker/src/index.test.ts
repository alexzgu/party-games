// The whole worker through its exported fetch handler: fake env, in-memory Limits, and a stubbed
// global fetch standing in for api.anthropic.com. No network, no real key or phrase.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index';
import { limit } from './limitsObject';
import { LIMITS } from './limits';
import { FAKE_KEY, SITE, fakeCtx, fakeEnv, fakeStream } from './testing';
import { sessionSecretOf, type Env } from './env';

const W = 'https://jerkbox-wizard.test';
/** What the app sends on the magic-words route: no fallbacks, no betas. */
const APP_BODY = { model: 'claude-haiku-5-5', max_tokens: 4000, output_config: { effort: 'low' }, system: 'sys', messages: [{ role: 'user', content: 'test prompt' }], stream: true };

function call(env: Env, path: string, init: RequestInit & { ip?: string } = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('origin')) headers.set('origin', SITE);
  headers.set('cf-connecting-ip', init.ip ?? '203.0.113.7');
  const ctx = fakeCtx();
  return { res: worker.fetch(new Request(W + path, { ...init, headers }), env, ctx), ctx };
}
const redeem = (env: Env, phrase: string, ip?: string) => call(env, '/redeem', { method: 'POST', body: JSON.stringify({ phrase }), ip }).res;
const ask = (env: Env, token: string, body: object = APP_BODY, extra: Record<string, string> = {}) =>
  call(env, '/v1/messages?beta=true', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'anthropic-version': '2026-10-21', ...extra } });

function stubAnthropic(reply: () => Response = () => fakeStream('one\ntwo\n')) {
  const calls: { url: string; headers: Headers; body: string; redirect?: RequestRedirect }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), headers: new Headers(init.headers), body: String(init.body), redirect: init.redirect });
    return reply();
  }));
  return calls;
}
async function tokenFor(env: Env, phrase = 'Test phrase one') {
  const res = await redeem(env, phrase);
  expect(res.status).toBe(200);
  return ((await res.json()) as { token: string }).token;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('wizard server', () => {
  it('trades the words for a token, then forwards with its own key and streams the answer back', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env, '  TEST phrase one! ');
    expect(token).toMatch(/^[\w-]+\.[\w-]+$/);
    const calls = stubAnthropic();
    const { res } = ask(env, token);
    const reply = await res;
    expect(reply.status).toBe(200);
    expect(reply.headers.get('access-control-allow-origin')).toBe(SITE);
    expect(reply.headers.get('content-type')).toBe('text/event-stream');
    expect(await reply.text()).toBe(await fakeStream('one\ntwo\n').text());
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0].headers.get('x-api-key')).toBe(FAKE_KEY);
    expect(calls[0].headers.get('authorization')).toBeNull();
    expect(calls[0].headers.get('anthropic-beta')).toBeNull();
    expect(calls[0].redirect).toBe('manual');
    expect(calls[0].headers.get('anthropic-version')).toBe('2026-10-21');
    expect(JSON.parse(calls[0].body)).toEqual(APP_BODY);
    expect(calls[0].body).not.toContain(token);
  });

  it('limits wrong guesses: one past the limit from one address gets 429 with Retry-After', async () => {
    const env = fakeEnv();
    const statuses = [];
    // One word per try, so one guess each (several words count one guess per word; see below).
    for (let i = 0; i <= LIMITS.guessesPerAddress; i++) statuses.push((await redeem(env, `wrong${i}`)).status);
    expect(statuses).toEqual([...Array(LIMITS.guessesPerAddress).fill(401), 429]);
    const limited = await redeem(env, 'test phrase one');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('x-wizard-reason')).toBe('guesses');
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(LIMITS.guessAddressWindowMs / 1000 * 0.88);
    expect(limited.headers.get('access-control-expose-headers')).toContain('retry-after');
    expect((await redeem(env, 'test phrase one', '198.51.100.9')).status).toBe(200);
  });

  it("doesn't count right guesses", async () => {
    const env = fakeEnv();
    for (let i = 0; i < LIMITS.guessesPerAddress - 1; i++) await redeem(env, 'nope');
    for (let i = 0; i < 3; i++) expect((await redeem(env, 'test phrase two')).status).toBe(200);
    expect((await redeem(env, 'nope')).status).toBe(401);
    expect((await redeem(env, 'nope')).status).toBe(429);
  });

  it("treats each word as a guess: the owner's example gets in when any one word is a magic word", async () => {
    const env = fakeEnv({ PARTY_PHRASES: 'drunk' });
    expect((await redeem(env, 'I aM noT!!!?? drunk.')).status).toBe(200);
    // Right, so all five guesses (four words and the whole phrase) were given back.
    for (let i = 0; i < LIMITS.guessesPerAddress; i++) expect((await redeem(env, `nope${i}`)).status).toBe(401);
    expect((await redeem(env, 'nope')).status).toBe(429);
    // Wrong, it counts five: 55 more single words reach the limit.
    const other = fakeEnv({ PARTY_PHRASES: 'drunk' });
    expect((await redeem(other, 'I aM noT!!!?? sober.')).status).toBe(401);
    for (let i = 0; i < LIMITS.guessesPerAddress - 5; i++) expect((await redeem(other, `nope${i}`)).status).toBe(401);
    expect((await redeem(other, 'drunk')).status).toBe(429);
  });

  it('counts at most 12 guesses from one submission, and checks only as many as the address has left', async () => {
    const env = fakeEnv({ PARTY_PHRASES: 'drunk' });
    expect((await redeem(env, Array.from({ length: 20 }, (_, i) => `w${i}`).join(' '))).status).toBe(401);
    for (let i = 0; i < LIMITS.guessesPerAddress - LIMITS.guessesPerSubmission; i++) expect((await redeem(env, `nope${i}`)).status).toBe(401);
    expect((await redeem(env, 'nope')).status).toBe(429);
    // Three left: "zzz yyy drunk", "zzz" and "yyy" are checked and counted; "drunk" is not reached.
    const short = fakeEnv({ PARTY_PHRASES: 'drunk' });
    for (let i = 0; i < LIMITS.guessesPerAddress - 3; i++) await redeem(short, `nope${i}`);
    expect((await redeem(short, 'zzz yyy drunk')).status).toBe(401);
    expect((await redeem(short, 'drunk')).status).toBe(429);
    // Four left: all four are checked, the last one is right, and all four are given back.
    const enough = fakeEnv({ PARTY_PHRASES: 'drunk' });
    for (let i = 0; i < LIMITS.guessesPerAddress - 4; i++) await redeem(enough, `nope${i}`);
    expect((await redeem(enough, 'zzz yyy drunk')).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await redeem(enough, `again${i}`)).status).toBe(401);
    expect((await redeem(enough, 'drunk')).status).toBe(429);
  });

  it('counts nothing for punctuation alone', async () => {
    const env = fakeEnv();
    for (let i = 0; i <= LIMITS.guessesPerAddress; i++) expect((await redeem(env, '?!.')).status).toBe(401);
    expect((await redeem(env, 'test phrase one')).status).toBe(200);
  });

  it('counts IPv6 guesses by /64, so new addresses in the same /64 get no more', async () => {
    const env = fakeEnv();
    for (let i = 1; i <= LIMITS.guessesPerAddress; i++) expect((await redeem(env, 'nope', `2001:db8:1:2::${i.toString(16)}`)).status).toBe(401);
    expect((await redeem(env, 'test phrase one', '2001:db8:1:2:ffff:1:2:3')).status).toBe(429);
    expect((await redeem(env, 'test phrase one', '2001:db8:1:3::1')).status).toBe(200);
  });

  it("doesn't let strangers filling everyone's guesses lock out friends who say the right words", async () => {
    const env = fakeEnv();
    const flooders = LIMITS.guessesEveryone / LIMITS.guessesPerAddress;
    for (let a = 0; a < flooders; a++) {
      for (let i = 0; i < LIMITS.guessesPerAddress; i++) await redeem(env, `wrong ${i}`, `198.51.100.${a}`);
    }
    // Everyone's guesses are used up: an address that already guessed this hour is refused...
    const late = await redeem(env, 'test phrase one', '198.51.100.0');
    expect([late.status, late.headers.get('x-wizard-reason')]).toEqual([429, 'guesses']);
    // ...but a friend's phone that has not guessed gets in, and so does the next friend on its Wi-Fi.
    expect((await redeem(env, 'test phrase one', '192.0.2.10')).status).toBe(200);
    expect((await redeem(env, 'test phrase two', '192.0.2.10')).status).toBe(200);
    // A fresh address still gets only one wrong guess while everyone's are used up.
    expect((await redeem(env, 'still wrong', '203.0.113.99')).status).toBe(401);
    expect((await redeem(env, 'test phrase one', '203.0.113.99')).status).toBe(429);
  });

  it('refuses a model the app does not offer, without calling the API', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const calls = stubAnthropic();
    const res = await ask(env, token, { ...APP_BODY, model: 'claude-some-other-model' }).res;
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ type: 'error', error: { type: 'invalid_request_error', message: 'That model is not available here.' } });
    expect((await ask(env, token, { ...APP_BODY, tools: [] }).res).status).toBe(400);
    expect((await ask(env, token, APP_BODY, { 'anthropic-beta': 'some-other-beta' }).res).status).toBe(400);
    expect((await ask(env, token, APP_BODY, { 'anthropic-beta': 'server-side-fallback-2026-07-01' }).res).status).toBe(400);
    expect((await ask(env, token, { ...APP_BODY, fallbacks: 'default' }).res).status).toBe(400);
    expect((await ask(env, token, { ...APP_BODY, system: 'x'.repeat(70_000) }).res).status).toBe(413);
    expect(calls).toHaveLength(0);
  });

  it('ends sessions when their phrase is removed or the key changes', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env, 'test phrase one');
    stubAnthropic();
    const removed = await ask({ ...env, PARTY_PHRASES: 'test phrase two' }, token).res;
    expect(removed.status).toBe(401);
    expect(((await removed.json()) as { error: { type: string } }).error.type).toBe('authentication_error');
    expect(removed.headers.get('x-wizard-reason')).toBe('revoked');
    expect((await ask({ ...env, ANTHROPIC_API_KEY: 'sk-ant-test-a-new-fake-key-22222' }, token).res).status).toBe(401);
    // A new key makes the pass unreadable, not its words removed: the app tells the two apart.
    expect((await ask({ ...env, ANTHROPIC_API_KEY: 'sk-ant-test-a-new-fake-key-22222' }, token).res).headers.get('x-wizard-reason')).toBe('invalid');
    const junk = await ask(env, 'junk.token').res;
    expect([junk.status, junk.headers.get('x-wizard-reason')]).toEqual([401, 'invalid']);
    expect((await ask(env, token).res).status).toBe(200);
  });

  it('says when a pass has expired', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    stubAnthropic();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31 * 86_400_000);
    const res = await ask(env, token).res;
    expect([res.status, res.headers.get('x-wizard-reason')]).toEqual([401, 'expired']);
    expect(res.headers.get('access-control-expose-headers')).toContain('x-wizard-reason');
  });

  it('caps right phrases from one address per day, so passes cannot be minted without end', async () => {
    const env = fakeEnv();
    for (let i = 0; i < LIMITS.redeemsPerAddressPerDay; i++) expect((await redeem(env, 'test phrase one')).status).toBe(200);
    const over = await redeem(env, 'test phrase one');
    expect([over.status, over.headers.get('x-wizard-reason')]).toEqual([429, 'redeems']);
    expect((await redeem(env, 'test phrase one', '198.51.100.9')).status).toBe(200);
  });

  it('never follows a redirect from upstream', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const calls = stubAnthropic(() => new Response(null, { status: 307, headers: { location: 'https://elsewhere.test/' } }));
    const res = await ask(env, token).res;
    expect(res.status).toBe(502);
    expect(res.headers.get('location')).toBeNull();
    expect(calls[0].redirect).toBe('manual');
  });

  it("stops a session at its daily allowance and doesn't charge refused requests", async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    stubAnthropic(() => Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }, { status: 529 }));
    const failed = ask(env, token);
    expect((await failed.res).status).toBe(529);
    await failed.ctx.settle();
    stubAnthropic();
    for (let i = 0; i < LIMITS.requestsPerSessionPerDay; i++) expect((await ask(env, token).res).status).toBe(200);
    const over = await ask(env, token).res;
    expect(over.status).toBe(429);
    expect(over.headers.get('x-should-retry')).toBe('false');
    expect(over.headers.get('x-wizard-reason')).toBe('phone');
    expect((await ask(env, await tokenFor(env)).res).status).toBe(200);
  });

  it('keeps the reservation when the API may have run the request (connection lost, 5xx), gives back 4xx', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const replies: (() => Response)[] = [
      () => { throw new TypeError('connection reset'); },
      () => Response.json({ type: 'error', error: { type: 'api_error', message: 'x' } }, { status: 500 }),
      () => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'x' } }, { status: 400 }),
    ];
    for (const reply of replies) {
      stubAnthropic(reply);
      const r = ask(env, token);
      expect((await r.res).status).toBeGreaterThanOrEqual(400);
      await r.ctx.settle();
    }
    // Two of the three stayed counted, so this pass has two fewer left today.
    stubAnthropic();
    for (let i = 0; i < LIMITS.requestsPerSessionPerDay - 2; i++) expect((await ask(env, token).res).status).toBe(200);
    expect((await ask(env, token).res).headers.get('x-wizard-reason')).toBe('phone');
  });

  it("turns the server's own key being refused into a 502, so phones keep their pass", async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    stubAnthropic(() => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }));
    expect((await ask(env, token).res).status).toBe(502);
  });

  it('answers an unexpected failure with a readable 500 that says nothing more', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const broken = { ...env, LIMITS: { idFromName: (n: string) => n, get: () => ({ fetch: async (): Promise<Response> => { throw new Error('storage detail 12345'); } }) } };
    for (const res of [await redeem(broken, 'test phrase one'), await ask(broken, token).res]) {
      expect(res.status).toBe(500);
      expect(res.headers.get('access-control-allow-origin')).toBe(SITE);
      expect(res.headers.get('access-control-expose-headers')).toContain('x-wizard-reason');
      expect(res.headers.get('x-wizard-reason')).toBe('server');
      expect(await res.json()).toEqual({ type: 'error', error: { type: 'api_error', message: 'The wizard server hit a problem.' } });
    }
    const other = await call(broken, '/redeem', { method: 'POST', body: '{"phrase":"test phrase one"}', headers: { origin: 'https://evil.test' } }).res;
    expect(other.status).toBe(403);
  });

  it('answers preflights, refuses other sites and paths', async () => {
    const env = fakeEnv();
    const pre = await call(env, '/v1/messages', { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,anthropic-version,anthropic-beta,anthropic-dangerous-direct-browser-access,content-type,x-stainless-os' } }).res;
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')).toContain('authorization');
    expect((await call(env, '/redeem', { method: 'POST', body: '{"phrase":"test phrase one"}', headers: { origin: 'https://evil.test' } }).res).status).toBe(403);
    expect((await call(env, '/v1/models', { method: 'GET' }).res).status).toBe(404);
    expect((await call(env, '/', { method: 'GET' }).res).status).toBe(404);
    expect((await call(env, '/redeem', { method: 'GET' }).res).status).toBe(405);
  });
});

const GENERATION = { tier: 'thorough', system: 'sys', messages: [{ role: 'user', content: 'test 🎈' }], max_tokens: 80, stream: true };
const generate = (env: Env, token: string, over: object = {}) => call(env, '/v1/generate', {
  method: 'POST', body: JSON.stringify({ ...GENERATION, ...over }), headers: { 'x-api-key': token },
});
const openAIStream = () => new Response(
  'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
  { headers: { 'content-type': 'text/event-stream' } },
);

describe('provider-agnostic generation', () => {
  it('uses the independent session secret, never deriving it from either OpenAI key', async () => {
    const env = fakeEnv({ ANTHROPIC_API_KEY: undefined, OPENAI_API_KEY: 'fake-openai', OPENAI_SHARED_API_KEY: 'fake-shared' });
    expect((await redeem(env, 'Test phrase one')).status).toBe(503);
    // Whitespace-only SESSION_SECRET falls back to untrimmed ANTHROPIC_API_KEY bytes.
    expect(sessionSecretOf(fakeEnv({ SESSION_SECRET: '   ', ANTHROPIC_API_KEY: '  raw-anthropic-key  ' }))).toBe('  raw-anthropic-key  ');
    expect(sessionSecretOf(fakeEnv({ SESSION_SECRET: '   ', ANTHROPIC_API_KEY: '   ' }))).toBe('');
    env.SESSION_SECRET = '  fake-session-secret  ';
    const token = await tokenFor(env);
    const calls = stubAnthropic(openAIStream);
    expect((await ask(env, token).res).status).toBe(503);
    const reply = await generate({ ...env, SESSION_SECRET: 'fake-session-secret' }, token, { private: true }).res;
    expect(reply.status).toBe(200);
    expect(reply.headers.get('x-wizard-provider')).toBe('openai');
    expect(reply.headers.get('x-wizard-shared')).toBeNull();
    expect(reply.headers.get('access-control-expose-headers')).toContain('x-wizard-shared');
    expect(await reply.text()).toBe('event: delta\ndata: {"text":"Hello"}\n\nevent: done\ndata: {"stop":"done"}\n\n');
    expect(calls.map((c) => c.headers.get('authorization'))).toEqual(['Bearer fake-openai']);
  });

  it('keeps passes valid when migrating the same signing material and rotating the provider key', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const calls = stubAnthropic();
    const reply = await generate({ ...env, SESSION_SECRET: FAKE_KEY, ANTHROPIC_API_KEY: 'fake-rotated-anthropic' }, token).res;
    expect(reply.status).toBe(200);
    expect(reply.headers.get('x-wizard-provider')).toBe('anthropic');
    expect(await reply.text()).toContain('event: done\ndata: {"stop":"done"}');
    expect(calls[0].headers.get('x-api-key')).toBe('fake-rotated-anthropic');
  });

  it('blocks unauthenticated, oversized, invalid, private and omitted-private shared-only calls before fetch', async () => {
    const env = fakeEnv({ ANTHROPIC_API_KEY: undefined, SESSION_SECRET: 'fake-session', OPENAI_SHARED_API_KEY: 'fake-shared' });
    const token = await tokenFor(env);
    const calls = stubAnthropic(openAIStream);
    expect((await generate(env, 'junk').res).status).toBe(401);
    expect((await generate(env, token, { system: '🎈'.repeat(17_000) }).res).status).toBe(413);
    expect((await generate(env, token, { model: 'fake' }).res).status).toBe(400);
    // Both explicit private: true and omitted private fail closed and never hit OPENAI_SHARED_API_KEY.
    for (const over of [{ private: true, provider: 'openai' }, { provider: 'openai' }, {}]) {
      const privateReply = await generate(env, token, over).res;
      expect(privateReply.status).toBe(503);
      expect(await privateReply.text()).toContain('Private packs cannot use the shared-traffic key.');
    }
    expect(calls).toHaveLength(0);
    const reply = await generate(env, token, { private: false }).res;
    expect(reply.headers.get('x-wizard-shared')).toBe('1');
    expect(calls.map((c) => c.headers.get('authorization'))).toEqual(['Bearer fake-shared']);
    await reply.text();
  });

  it('meters raw UTF-8 bytes and falls through exhausted buckets deterministically', async () => {
    const env = fakeEnv({ OPENAI_API_KEY: 'fake-openai', OPENAI_SHARED_API_KEY: 'fake-shared', DEFAULT_PROVIDER: 'openai' });
    const token = await tokenFor(env);
    const calls = stubAnthropic(openAIStream);
    const reserve = async (bucket: keyof typeof LIMITS.tokensPerDay, tokens: number) => {
      expect((await limit(env.LIMITS, { op: 'spend', session: 'seed', candidates: [{ bucket, tokens }] })).ok).toBe(true);
    };
    const publicGen = { ...GENERATION, private: false };
    const estimated = Math.ceil(new TextEncoder().encode(JSON.stringify(publicGen)).byteLength / 4) + GENERATION.max_tokens;
    await reserve('openai_shared_flagship', LIMITS.tokensPerDay.openai_shared_flagship - estimated);
    const first = await generate(env, token, { private: false }).res;
    expect(first.headers.get('x-wizard-shared')).toBe('1');
    await first.text();
    const next = await generate(env, token, { private: false }).res;
    expect(next.headers.get('x-wizard-shared')).toBeNull();
    await next.text();
    expect(calls.map((c) => c.headers.get('authorization'))).toEqual(['Bearer fake-shared', 'Bearer fake-openai']);
    await reserve('openai_flagship', LIMITS.tokensPerDay.openai_flagship - estimated);
    const refused = await generate(env, token, { provider: 'openai', private: false }).res;
    expect(refused.status).toBe(429);
    expect(refused.headers.get('x-wizard-reason')).toBe('party');
    expect(calls).toHaveLength(2);
    stubAnthropic();
    expect((await generate(env, token, { private: false }).res).headers.get('x-wizard-provider')).toBe('anthropic');
  });

  it.each([429, 401, 503])('fails over across providerTargets on upstream %i and refunds the failed target', async (status) => {
    const env = fakeEnv({ OPENAI_API_KEY: 'fake-openai', OPENAI_SHARED_API_KEY: 'fake-shared', DEFAULT_PROVIDER: 'openai' });
    const token = await tokenFor(env);
    const publicBody = { private: false };
    const estimated = Math.ceil(new TextEncoder().encode(JSON.stringify({ ...GENERATION, ...publicBody })).byteLength / 4) + GENERATION.max_tokens;
    // Leave room for exactly one request in openai_shared_flagship so we can prove it was refunded.
    await limit(env.LIMITS, { op: 'spend', session: 'seed', candidates: [{
      bucket: 'openai_shared_flagship', tokens: LIMITS.tokensPerDay.openai_shared_flagship - estimated,
    }] });
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const auth = new Headers(init.headers).get('authorization') ?? new Headers(init.headers).get('x-api-key') ?? '';
      seen.push(auth);
      if (seen.length === 1) return new Response('busy', { status, headers: status === 429 ? { 'retry-after': '12' } : {} });
      return openAIStream();
    }));
    const reply = await generate(env, token, publicBody).res;
    expect(reply.status).toBe(200);
    expect(reply.headers.get('x-wizard-provider')).toBe('openai');
    expect(reply.headers.get('x-wizard-shared')).toBeNull();
    expect(await reply.text()).toBe('event: delta\ndata: {"text":"Hello"}\n\nevent: done\ndata: {"stop":"done"}\n\n');
    expect(seen).toEqual(['Bearer fake-shared', 'Bearer fake-openai']);
    // Target 0 (openai_shared_flagship) was refunded, so a subsequent call can reserve it again.
    stubAnthropic(openAIStream);
    const again = await generate(env, token, publicBody).res;
    expect(again.status).toBe(200);
    expect(again.headers.get('x-wizard-shared')).toBe('1');
    await again.text();
  });

  it('fails over from OpenAI to Anthropic when OpenAI throws a network error, and maps upstream 400 without failing over', async () => {
    const env = fakeEnv({ OPENAI_API_KEY: 'fake-openai', DEFAULT_PROVIDER: 'openai' });
    const token = await tokenFor(env);
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      n++;
      if (n === 1) throw new TypeError('connection failed');
      return fakeStream('Recovered');
    }));
    const recovered = await generate(env, token, { private: true }).res;
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get('x-wizard-provider')).toBe('anthropic');
    const recoveredBody = await recovered.text();
    expect(recoveredBody).toContain('"Recov"');
    expect(recoveredBody).toContain('"ered"');
    expect(n).toBe(2);

    // Upstream 400 returns sanitized 400 and does NOT fail over to the next provider.
    const calls = stubAnthropic(() => new Response('sensitive upstream 400 detail', { status: 400 }));
    const { res, ctx } = generate(env, token, { private: true });
    const bad = await res;
    await ctx.settle();
    expect(bad.status).toBe(400);
    const payload = await bad.json();
    expect(payload).toEqual({ type: 'error', error: { type: 'invalid_request_error', message: 'That request was rejected by the AI provider.' } });
    expect(calls).toHaveLength(1);
  });

  it("moves on from a refused Gemini key (a 400 there), reserves its thinking room, and says when the AI asked for can't help", async () => {
    const env = fakeEnv({ GEMINI_API_KEY: 'fake-gemini', DEFAULT_PROVIDER: 'gemini' });
    const token = await tokenFor(env);
    const wrongKey = () => Response.json([{ error: { code: 400, message: 'private detail', details: [{ reason: 'API_KEY_INVALID' }] } }], { status: 400 });
    let n = 0;
    const calls = stubAnthropic(() => (n++ ? fakeStream('ok') : wrongKey()));
    const moved = await generate(env, token, { private: false }).res;
    expect(moved.headers.get('x-wizard-provider')).toBe('anthropic');
    await moved.text();
    expect(calls[0].url).toContain('generativelanguage.googleapis.com');
    expect(calls[0].headers.get('x-goog-api-key')).toBe('fake-gemini');

    // Room for the request alone, but not for the thinking on top: Gemini is skipped.
    const body = { provider: 'gemini', private: false };
    const estimated = Math.ceil(new TextEncoder().encode(JSON.stringify({ ...GENERATION, ...body })).byteLength / 4) + GENERATION.max_tokens;
    await limit(env.LIMITS, { op: 'spend', session: 'seed', candidates: [{ bucket: 'gemini', tokens: LIMITS.tokensPerDay.gemini - estimated }] });
    expect((await generate(env, token, body).res).status).toBe(429);

    const priv = await generate(env, token, { provider: 'gemini', private: true }).res;
    expect(priv.status).toBe(503);
    expect(priv.headers.get('x-wizard-reason')).toBe('provider');
  });

  it('streams Gemini with x-wizard-shared only when unbilled, refunds thinking room on failover, and excludes Gemini from web checks', async () => {
    const geminiStream = () => new Response(
      'event: step.delta\ndata: {"event_type":"step.delta","delta":{"type":"text","text":"Hi"}}\n\n' +
      'event: interaction.completed\ndata: {"event_type":"interaction.completed","interaction":{"status":"completed"}}\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
    const unbilled = fakeEnv({ GEMINI_API_KEY: 'fake-gemini' });
    const token = await tokenFor(unbilled);
    const calls = stubAnthropic(geminiStream);
    const pub = await generate(unbilled, token, { provider: 'gemini', private: false, tier: 'thorough' }).res;
    expect(pub.status).toBe(200);
    expect(pub.headers.get('x-wizard-provider')).toBe('gemini');
    expect(pub.headers.get('x-wizard-shared')).toBe('1');
    expect(await pub.text()).toBe('event: delta\ndata: {"text":"Hi"}\n\nevent: done\ndata: {"stop":"done"}\n\n');
    expect(JSON.parse(calls[0].body)).toMatchObject({ model: 'gemini-helium', store: false });

    // Billed Gemini allows private requests, runs Thorough and does not set x-wizard-shared.
    const billed = fakeEnv({ GEMINI_API_KEY: 'fake-gemini', GEMINI_BILLED: 'on', WEB_VERIFY: 'on' });
    const billedToken = await tokenFor(billed);
    const billedCalls = stubAnthropic(geminiStream);
    const priv = await generate(billed, billedToken, { provider: 'gemini', private: true, tier: 'thorough' }).res;
    expect(priv.status).toBe(200);
    expect(priv.headers.get('x-wizard-provider')).toBe('gemini');
    expect(priv.headers.get('x-wizard-shared')).toBeNull();
    await priv.text();
    expect(JSON.parse(billedCalls[0].body)).toMatchObject({ model: 'gemini-4-neon', store: false });

    // Billing 402 fails over and refunds the full reservation (including 2,048 thinking tokens).
    const body = { provider: 'auto', private: false };
    const estimated = Math.ceil(new TextEncoder().encode(JSON.stringify({ ...GENERATION, ...body })).byteLength / 4) + GENERATION.max_tokens + 2048;
    const failoverEnv = fakeEnv({ GEMINI_API_KEY: 'fake-gemini', DEFAULT_PROVIDER: 'gemini' });
    const failoverToken = await tokenFor(failoverEnv);
    await limit(failoverEnv.LIMITS, { op: 'spend', session: 'seed', candidates: [{ bucket: 'gemini', tokens: LIMITS.tokensPerDay.gemini - estimated }] });
    let attempt = 0;
    stubAnthropic(() => (attempt++ ? fakeStream('fallback') : Response.json({ error: { code: 'payment_required' } }, { status: 402 })));
    const over = await generate(failoverEnv, failoverToken, body).res;
    expect(over.status).toBe(200);
    expect(over.headers.get('x-wizard-provider')).toBe('anthropic');
    await over.text();
    // Gemini's full reservation (including thinking room) was refunded, so it can run next.
    stubAnthropic(geminiStream);
    const retry = await generate(failoverEnv, failoverToken, body).res;
    expect(retry.status).toBe(200);
    expect(retry.headers.get('x-wizard-provider')).toBe('gemini');
    await retry.text();

    // Non-key/non-billing 400 from Gemini does not fail over and returns sanitized 400.
    const badCalls = stubAnthropic(() => Response.json({ error: { code: 'invalid_request', message: 'secret detail' } }, { status: 400 }));
    const bad = generate(failoverEnv, failoverToken, body);
    const badRes = await bad.res;
    await bad.ctx.settle();
    expect(badRes.status).toBe(400);
    expect(await badRes.text()).not.toContain('secret detail');
    expect(badCalls).toHaveLength(1);

    // Web checks never route to Gemini, even when billed.
    const webRefused = await generate(billed, billedToken, { provider: 'gemini', private: false, web: { max_searches: 1 } }).res;
    expect([webRefused.status, webRefused.headers.get('x-wizard-reason')]).toEqual([503, 'provider']);
  });

  it('preserves 429 and numeric Retry-After when all targets fail', async () => {
    const env = fakeEnv({ ANTHROPIC_API_KEY: undefined, SESSION_SECRET: 'fake-session', OPENAI_API_KEY: 'fake-openai', OPENAI_SHARED_API_KEY: 'fake-shared' });
    const token = await tokenFor(env);
    stubAnthropic(() => new Response('rate limited', { status: 429, headers: { 'retry-after': '42' } }));
    const reply = await generate(env, token, { private: false }).res;
    expect(reply.status).toBe(429);
    expect(reply.headers.get('retry-after')).toBe('42');
  });

  it.each([401, 403, 302, 500])('redacts upstream %i and refunds failover statuses while keeping redirects counted', async (status) => {
    const env = fakeEnv({ OPENAI_API_KEY: 'fake-openai' });
    const body = { provider: 'openai', private: true };
    const estimated = Math.ceil(new TextEncoder().encode(JSON.stringify({ ...GENERATION, ...body })).byteLength / 4) + GENERATION.max_tokens;
    await limit(env.LIMITS, { op: 'spend', session: 'seed', candidates: [{
      bucket: 'openai_flagship', tokens: LIMITS.tokensPerDay.openai_flagship - estimated,
    }] });
    const token = await tokenFor(env);
    const calls = stubAnthropic(() => new Response('upstream private detail', { status }));
    const { res, ctx } = generate(env, token, body);
    const reply = await res;
    expect(reply.status).toBe(502);
    expect(await reply.text()).not.toContain('upstream private detail');
    expect(calls[0].redirect).toBe('manual');
    await ctx.settle();
    stubAnthropic(openAIStream);
    const retry = await generate(env, token, body).res;
    expect(retry.status).toBe(status === 302 ? 429 : 200);
    await retry.text();
  });

  it('shares the Anthropic token budget with the legacy route', async () => {
    const env = fakeEnv();
    const token = await tokenFor(env);
    const calls = stubAnthropic();
    await limit(env.LIMITS, { op: 'spend', session: 'seed', candidates: [{ bucket: 'anthropic', tokens: LIMITS.tokensPerDay.anthropic }] });
    for (const reply of [await ask(env, token).res, await generate(env, token).res]) {
      expect(reply.status).toBe(429);
      expect(reply.headers.get('x-wizard-reason')).toBe('party');
    }
    expect(calls).toHaveLength(0);
  });
});

describe('web verification through /v1/generate', () => {
  const webBody = { private: false, web: { max_searches: 3 } };

  it('returns the web reason header before contacting a provider', async () => {
    const env = fakeEnv({ WEB_VERIFY: 'on' });
    const token = await tokenFor(env);
    const calls = stubAnthropic();
    for (const [flag, over, reason] of [
      [undefined, webBody, 'web_off'], ['on', { ...webBody, private: true }, 'web_private'],
      ['on', { ...webBody, max_tokens: 3001 }, 'web_invalid'],
    ] as const) {
      const reply = await generate({ ...env, WEB_VERIFY: flag }, token, over).res;
      expect([reply.status, reply.headers.get('x-wizard-reason')]).toEqual([400, reason]);
    }
    expect(calls).toHaveLength(0);
  });

  it('exposes the remaining searches and refuses the next call with 429 web', async () => {
    const env = fakeEnv({ WEB_VERIFY: 'on' });
    const token = await tokenFor(env);
    const calls = stubAnthropic();
    for (let remaining = LIMITS.web.searchesPerSessionPerDay; remaining > 0;) {
      const n = Math.min(remaining, 3);
      const reply = await generate(env, token, { private: false, web: { max_searches: n } }).res;
      remaining -= n;
      expect(reply.status).toBe(200);
      expect(reply.headers.get('x-wizard-web-left')).toBe(String(remaining));
      await reply.text();
    }
    const count = calls.length;
    const refused = await generate(env, token, webBody).res;
    expect([refused.status, refused.headers.get('x-wizard-reason')]).toEqual([429, 'web']);
    expect(calls).toHaveLength(count);
  });

  it('reserves the exact search token cost and refunds tokens and searches on 400', async () => {
    const env = fakeEnv({ WEB_VERIFY: 'on' });
    const token = await tokenFor(env);
    const bytes = new TextEncoder().encode(JSON.stringify({ ...GENERATION, ...webBody })).byteLength;
    const cost = Math.ceil(bytes / 4) + GENERATION.max_tokens + 3 * LIMITS.web.tokensPerSearch;
    const spend = (tokens: number) => limit(env.LIMITS, { op: 'spend', session: 'seed',
      candidates: [{ bucket: 'anthropic', tokens }] });
    expect((await spend(LIMITS.tokensPerDay.anthropic - cost)).ok).toBe(true);
    const calls = stubAnthropic(() => new Response(null, { status: 400 }));
    const rejected = generate(env, token, webBody);
    expect((await rejected.res).status).toBe(400);
    expect(calls).toHaveLength(1);
    await rejected.ctx.settle();
    stubAnthropic();
    const retry = await generate(env, token, webBody).res;
    expect(retry.status).toBe(200);
    expect(retry.headers.get('x-wizard-web-left')).toBe(String(LIMITS.web.searchesPerSessionPerDay - 3));
    await retry.text();
    expect((await spend(1)).ok).toBe(false);
  });

  it('fails over to OpenAI Responses with one web reservation', async () => {
    const env = fakeEnv({ WEB_VERIFY: 'on', OPENAI_API_KEY: 'fake-openai' });
    const token = await tokenFor(env);
    const replies = vi.fn()
      .mockReturnValueOnce(new Response(null, { status: 429 }))
      .mockReturnValueOnce(new Response('data: {"type":"response.completed","response":{"output":[]}}\n\n',
        { headers: { 'content-type': 'text/event-stream' } }));
    const calls = stubAnthropic(replies);
    const reply = await generate(env, token, webBody).res;
    expect(calls.map((c) => c.url)).toEqual(['https://api.anthropic.com/v1/messages', 'https://api.openai.com/v1/responses']);
    expect(reply.headers.get('x-wizard-provider')).toBe('openai');
    expect(reply.headers.get('x-wizard-web-left')).toBe(String(LIMITS.web.searchesPerSessionPerDay - 3));
    expect(await reply.text()).toBe('event: done\ndata: {"stop":"done","searches":0}\n\n');
  });
});
