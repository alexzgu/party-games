// The wizard's routes besides the Anthropic SDK: a phone's own ChatGPT or Gemini key, and the wizard
// server's /v1/generate with its fallback to /v1/messages. No network: fetch is stubbed. Fake
// keys and passes only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeStream } from '../../worker/src/testing';
import { settings } from './settings.svelte';
import { canWebVerify, hasKey, route, streamLines, viaPass, webVerifyLeft, type StreamOptions } from './claude';
import {
  forgetGenerateMissing, OPENAI_CHAT, OPENAI_RESPONSES, PROVIDER_CHOICES, PROVIDERS, sseEvents, streamOpenAIResponses, tierOf,
  WebVerifyUnavailable, webVerifyMissing,
} from './providers';
import { ANTHROPIC_MODELS, OPENAI_MODELS, OPENAI_REASONING, OPENAI_WEB_TOOL } from './wizard';
import type { WebSource } from './webSources';
import { GEMINI_INTERACTIONS } from './gemini';

const SERVER = 'https://wizard.test';
vi.mock('./wizardServer', async (actual) => ({ ...(await actual<typeof import('./wizardServer')>()), WIZARD_SERVER: 'https://wizard.test' }));

const FAKE_OPENAI = 'sk-test-openai-fake-key-0000';
const FAKE_GEMINI = 'test-gemini-fake-key-3333';
const FAKE_CLAUDE = 'sk-ant-test-fake-key-1111';
const FAKE_PASS = 'fake.pass.2222';

/** A streamed response whose body arrives in the given pieces (split anywhere, as a network does). */
function sse(pieces: string[], status = 200): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pieces) c.enqueue(enc.encode(p));
      c.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream' } });
}

/** OpenAI chunks for `text` (split every 4 characters), ending with `finish`. */
function openaiStream(text: string, finish: string | null = 'stop'): Response {
  const chunk = (delta: object, finish_reason: string | null = null) => `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
  const all = [chunk({ role: 'assistant', content: '' }), ...(text.match(/[\s\S]{1,4}/g) ?? []).map((d) => chunk({ content: d })), chunk({}, finish), 'data: [DONE]\n\n'].join('');
  // Cut the wire mid-event, so the reader must join pieces itself.
  return sse(all.match(/[\s\S]{1,37}/g) ?? []);
}

/** The wizard server's normalized stream. */
function generateStream(text: string, stop = 'done'): Response {
  const deltas = (text.match(/[\s\S]{1,5}/g) ?? []).map((t) => `event: delta\ndata: ${JSON.stringify({ text: t })}\n\n`);
  return sse([...deltas, `event: done\ndata: ${JSON.stringify({ stop })}\n\n`]);
}

type Seen = { url: string; headers: Headers; body: Record<string, unknown> };
function stub(reply: (url: string, seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const s = { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? '{}')) };
    seen.push(s);
    return reply(url, s);
  }));
  return seen;
}

async function run(extra: Partial<StreamOptions> = {}) {
  const out: string[] = [];
  let cut = false;
  const stop = await streamLines({ system: 'sys', prompt: 'test prompt', isPrivate: false, onLine: (l) => out.push(l), onCut: () => (cut = true), ...extra });
  return { out, stop, cut };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  settings.apiKey = '';
  settings.openaiApiKey = '';
  settings.geminiApiKey = '';
  settings.wizardPass = '';
  settings.provider = 'auto';
  settings.model = 'claude-opus-5-5';
  forgetGenerateMissing();
});

describe('provider registry', () => {
  it('maps the Claude effort choice to a tier, and each tier to a model per provider', () => {
    expect(tierOf('claude-sonnet-5-5')).toBe('fast');
    expect(tierOf('claude-haiku-5-5')).toBe('fast');
    expect(tierOf('claude-opus-5-5')).toBe('thorough');
    expect(tierOf('something-unknown')).toBe('thorough'); // the default model's tier
    expect(PROVIDERS.anthropic).toMatchObject({ label: 'Claude (Anthropic)', fast: 'claude-sonnet-5-5', thorough: 'claude-opus-5-5', placeholder: 'sk-ant-…' });
    expect(PROVIDERS.openai).toMatchObject({ label: 'ChatGPT (OpenAI)', fast: 'gpt-5.4-mini', thorough: 'gpt-5.4', placeholder: 'sk-…' });
    expect(PROVIDER_CHOICES).toEqual(['auto', 'anthropic', 'openai', 'gemini']);
  });

  it('takes its models from the constants the wizard server shares', () => {
    expect(PROVIDERS.anthropic).toMatchObject(ANTHROPIC_MODELS);
    expect(PROVIDERS.openai).toMatchObject(OPENAI_MODELS);
  });

  it('asks only reasoning models for low reasoning effort, as the wizard server does', () => {
    for (const m of ['gpt-5.4', 'gpt-5.4-mini', 'o1', 'o3-mini', 'o4-mini']) expect(OPENAI_REASONING.test(m)).toBe(true);
    for (const m of ['gpt-4.1', 'gpt-4o', 'chatgpt-4o-latest', 'o2']) expect(OPENAI_REASONING.test(m)).toBe(false);
  });
});

describe('which way the wizard goes', () => {
  const cases: [string, { provider: 'auto' | 'anthropic' | 'openai' | 'gemini'; claude?: boolean; openai?: boolean; gemini?: boolean; pass?: boolean }, 'anthropic' | 'openai' | 'gemini' | 'pass' | null][] = [
    ['nothing at all', { provider: 'auto' }, null],
    ['auto, only the pass', { provider: 'auto', pass: true }, 'pass'],
    ['auto, a Claude key beats the pass', { provider: 'auto', claude: true, pass: true }, 'anthropic'],
    ['auto, a ChatGPT key beats the pass', { provider: 'auto', openai: true, pass: true }, 'openai'],
    ['auto, both keys: Claude first', { provider: 'auto', claude: true, openai: true }, 'anthropic'],
    ['ChatGPT picked, its key', { provider: 'openai', claude: true, openai: true, pass: true }, 'openai'],
    ['ChatGPT picked, no key of its own: the pass', { provider: 'openai', claude: true, pass: true }, 'pass'],
    ['ChatGPT picked, no key, no pass: the Claude key', { provider: 'openai', claude: true }, 'anthropic'],
    ['Claude picked, its key', { provider: 'anthropic', claude: true, openai: true, pass: true }, 'anthropic'],
    ['Claude picked, no key of its own: the pass', { provider: 'anthropic', openai: true, pass: true }, 'pass'],
    ['Claude picked, no key, no pass: the ChatGPT key', { provider: 'anthropic', openai: true }, 'openai'],
    ['auto, a Gemini key beats the pass', { provider: 'auto', gemini: true, pass: true }, 'gemini'],
    ['auto, every key: Claude first', { provider: 'auto', claude: true, openai: true, gemini: true }, 'anthropic'],
    ['Gemini picked, its key', { provider: 'gemini', claude: true, gemini: true, pass: true }, 'gemini'],
    ['Gemini picked, no key of its own: the pass', { provider: 'gemini', claude: true, pass: true }, 'pass'],
  ];
  it.each(cases)('%s', (_, c, want) => {
    settings.provider = c.provider;
    settings.apiKey = c.claude ? FAKE_CLAUDE : '';
    settings.openaiApiKey = c.openai ? `  ${FAKE_OPENAI}  ` : '';
    settings.geminiApiKey = c.gemini ? ` ${FAKE_GEMINI} ` : '';
    settings.wizardPass = c.pass ? FAKE_PASS : '';
    expect(route()?.kind ?? null).toBe(want);
    expect(hasKey()).toBe(want !== null);
    expect(viaPass()).toBe(want === 'pass');
  });

  it('treats a key of only spaces as no key', () => {
    settings.openaiApiKey = '   ';
    expect(hasKey()).toBe(false);
  });
});

describe('a phone with its own Gemini key', () => {
  const evt = (o: { event_type: string }) => `event: ${o.event_type}\ndata: ${JSON.stringify(o)}\n\n`;
  const words = evt({ event_type: 'step.start', index: 1, step: { type: 'model_output', content: [{ type: 'text', text: 'First' }] } } as never)
    + evt({ event_type: 'step.delta', index: 1, delta: { type: 'text', text: ' item\nSecond' } } as never);
  const ended = (status: string) => evt({ event_type: 'interaction.completed', interaction: { status } } as never) + 'event: done\ndata: [DONE]\n\n';
  const pieces = (s: string) => s.match(/[\s\S]{1,37}/g) ?? [];
  const refused = (status: number, error: object) => Response.json([{ error }], { status });

  it('streams lines straight from Google, asking it to keep nothing', async () => {
    settings.geminiApiKey = FAKE_GEMINI;
    const seen = stub(() => sse(pieces(words + ended('completed'))));
    expect(await run()).toEqual({ out: ['First item', 'Second'], stop: 'done', cut: false });
    expect(seen[0].url).toBe(GEMINI_INTERACTIONS);
    expect(seen[0].headers.get('x-goog-api-key')).toBe(FAKE_GEMINI);
    expect(seen[0].body).toMatchObject({ model: 'gemini-4-neon', store: false, system_instruction: 'sys' });
    settings.model = 'claude-sonnet-5-5';
    await run();
    expect(seen[1].body.model).toBe('gemini-helium');
  });

  it('drops a half line when cut off, and never takes a broken stream for a whole one', async () => {
    settings.geminiApiKey = FAKE_GEMINI;
    stub(() => sse(pieces(words + ended('incomplete'))));
    expect(await run()).toEqual({ out: ['First item'], stop: 'cut', cut: true });
    stub(() => sse(pieces(words)));
    await expect(run()).rejects.toThrow("crystal ball");
  });

  it('says what is wrong with the key, and keeps it', async () => {
    settings.geminiApiKey = FAKE_GEMINI;
    stub(() => refused(400, { code: 400, message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] }));
    await expect(run()).rejects.toThrow("Gemini turned down this phone's key.");
    expect(settings.geminiApiKey).toBe(FAKE_GEMINI);
    stub(() => refused(429, { code: 'quota_exceeded', message: 'limit: 0' }));
    await expect(run()).rejects.toThrow('It needs billing on your Google key'); // Thorough on a free key
    await expect(run({ tier: 'fast' })).rejects.toThrow("used up today's share");
    stub(() => refused(400, { code: 'safety', message: 'blocked' }));
    await expect(run()).rejects.toThrow('Fizzwick refused that one.');
  });

  it('never checks the web: another way in does, or it says it cannot', async () => {
    settings.provider = 'gemini';
    settings.geminiApiKey = FAKE_GEMINI;
    const seen = stub(() => generateStream('ok\n'));
    expect(canWebVerify()).toBe(false);
    await expect(run({ web: { maxSearches: 1 } })).rejects.toBeInstanceOf(WebVerifyUnavailable);
    expect(seen).toHaveLength(0);
    settings.openaiApiKey = FAKE_OPENAI;
    expect(route(true)?.kind).toBe('openai');
    expect(canWebVerify()).toBe(true);
  });

  it('lets a wizard server from before Gemini pick someone else', async () => {
    settings.provider = 'gemini';
    settings.wizardPass = FAKE_PASS;
    const seen = stub((_, s) => (s.body.provider === 'gemini'
      ? Response.json({ error: { message: 'provider must be auto, anthropic or openai.' } }, { status: 400 }) : generateStream('A\n')));
    expect((await run()).out).toEqual(['A']);
    expect(seen.map((s) => s.body.provider)).toEqual(['gemini', 'auto']);
  });
});

describe('a phone with its own ChatGPT key', () => {
  it('streams lines straight from OpenAI', async () => {
    settings.provider = 'openai';
    settings.openaiApiKey = FAKE_OPENAI;
    const seen = stub(() => openaiStream('First item\nSecond item\nThird'));
    const r = await run({ maxTokens: 9000 });
    expect(r).toEqual({ out: ['First item', 'Second item', 'Third'], stop: 'done', cut: false });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(OPENAI_CHAT);
    expect(seen[0].headers.get('authorization')).toBe(`Bearer ${FAKE_OPENAI}`);
    expect(seen[0].body).toMatchObject({
      model: 'gpt-5.4', stream: true, max_completion_tokens: 9000, reasoning_effort: 'low',
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'test prompt' }],
    });
  });

  it('uses the fast model for the fast tier, and sends a whole conversation', async () => {
    settings.openaiApiKey = FAKE_OPENAI; // auto, ChatGPT key only
    settings.model = 'claude-sonnet-5-5';
    const seen = stub(() => openaiStream('A\n'));
    await run({ messages: [{ role: 'user', content: 'u1' }, { role: 'assistant', content: 'a1' }, { role: 'user', content: 'u2' }] });
    expect(seen[0].body.model).toBe('gpt-5.4-mini');
    expect((seen[0].body.messages as unknown[]).length).toBe(4);
    await run({ tier: 'thorough' });
    expect(seen[1].body.model).toBe('gpt-5.4');
  });

  it('says a reply was cut, and drops its half line', async () => {
    settings.openaiApiKey = FAKE_OPENAI;
    stub(() => openaiStream('One\nTwo\nThr', 'length'));
    expect(await run()).toEqual({ out: ['One', 'Two'], stop: 'cut', cut: true });
  });

  it('words refusals and HTTP errors in plain words', async () => {
    settings.openaiApiKey = FAKE_OPENAI;
    stub(() => openaiStream('', 'content_filter'));
    await expect(run()).rejects.toThrow('Fizzwick refused that one.');
    const err = (status: number, message: string) => () => Response.json({ error: { message, type: 'x' } }, { status });
    stub(err(401, 'Incorrect API key provided'));
    await expect(run()).rejects.toThrow("ChatGPT turned down this phone's key.");
    expect(settings.openaiApiKey).toBe(FAKE_OPENAI); // never cleared for it
    stub(err(429, 'You exceeded your current quota, please check your plan and billing details.'));
    await expect(run()).rejects.toThrow('This ChatGPT key is out of credit.');
    stub(err(429, 'Rate limit reached'));
    await expect(run()).rejects.toThrow('Fizzwick is swamped.');
    stub(err(503, 'overloaded'));
    await expect(run()).rejects.toThrow("Fizzwick's crystal ball is overloaded.");
  });

  it('rejects a truncated OpenAI stream that ends before [DONE] without flushing a trailing half line', async () => {
    settings.openaiApiKey = FAKE_OPENAI;
    const partial = `data: ${JSON.stringify({ choices: [{ delta: { content: 'First\nHalf' }, finish_reason: null }] })}\n\n`;
    stub(() => sse([partial]));
    const out: string[] = [];
    await expect(run({ onLine: (l) => out.push(l) })).rejects.toThrow();
    expect(out).toEqual(['First']);
  });

  it('stops quietly when cancelled', async () => {
    settings.openaiApiKey = FAKE_OPENAI;
    const ctl = new AbortController();
    stub((_, s) => {
      ctl.abort();
      return openaiStream('Never\n');
    });
    const r = await run({ signal: ctl.signal });
    expect(r.stop).toBe('done');
  });
});

describe('the magic words through /v1/generate', () => {
  it('streams the server’s normalized events with the pass, tier, provider and privacy', async () => {
    settings.wizardPass = FAKE_PASS;
    settings.provider = 'openai'; // no ChatGPT key here: the pass goes, asking for ChatGPT
    const seen = stub(() => generateStream('Alpha\nBeta\n'));
    const r = await run({ maxTokens: 20_000, tier: 'fast', isPrivate: true });
    expect(r).toEqual({ out: ['Alpha', 'Beta'], stop: 'done', cut: false });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`${SERVER}/v1/generate`);
    expect(seen[0].headers.get('x-api-key')).toBe(FAKE_PASS);
    expect(seen[0].body).toEqual({
      tier: 'fast', provider: 'openai', private: true, system: 'sys',
      messages: [{ role: 'user', content: 'test prompt' }], max_tokens: 8000, stream: true,
    });
  });

  it('fails closed to private when omitted, honors explicit false, and takes the tier from the effort choice', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stub(() => generateStream('A\n'));
    await run({ isPrivate: false });
    expect(seen[0].body).toMatchObject({ private: false, tier: 'thorough', provider: 'auto' });
    await run({ isPrivate: undefined as unknown as boolean });
    expect(seen[1].body).toMatchObject({ private: true, tier: 'thorough', provider: 'auto' });
  });

  it('says a reply was cut, refuses stop: refusal, and rejects premature EOF', async () => {
    settings.wizardPass = FAKE_PASS;
    stub(() => generateStream('One\nTw', 'cut'));
    expect(await run()).toEqual({ out: ['One'], stop: 'cut', cut: true });

    stub(() => generateStream('', 'refusal'));
    await expect(run()).rejects.toThrow('Fizzwick refused that one.');

    stub(() => sse(['event: delta\ndata: {"text":"One\\nHalf"}\n\n']));
    const out: string[] = [];
    await expect(run({ onLine: (l) => out.push(l) })).rejects.toThrow();
    expect(out).toEqual(['One']);
  });

  it("words the server's refusals as before, and forgets a revoked pass", async () => {
    settings.wizardPass = FAKE_PASS;
    stub(() => Response.json({ error: { message: 'x' } }, { status: 429, headers: { 'x-wizard-reason': 'phone' } }));
    await expect(run()).rejects.toThrow('this phone has had its share of magic today');
    stub(() => sse(['event: delta\ndata: {"text":"Half"}\n\n', 'event: error\ndata: {"status":401,"reason":"revoked","message":"x"}\n\n']));
    await expect(run()).rejects.toThrow('The magic words have changed.');
    expect(settings.wizardPass).toBe('');
  });

  it('falls back to /v1/messages when the server answers 404, then skips /v1/generate for a while', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stub((url) => (url.endsWith('/v1/generate') ? Response.json({ error: { message: 'Nothing here.' } }, { status: 404 }) : fakeStream('Old one\nOld two\n')));
    expect((await run({ isPrivate: true })).out).toEqual(['Old one', 'Old two']);
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate', '/v1/messages']);
    expect(seen[1].body).toMatchObject({ model: 'claude-opus-5-5', max_tokens: 8000 });
    expect(seen[1].body.fallbacks).toBeUndefined();
    await run();
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate', '/v1/messages', '/v1/messages']);
  });

  it('falls back too when the request to /v1/generate never connects (an old server fails the CORS preflight)', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stub((url) => {
      if (url.endsWith('/v1/generate')) throw new TypeError('Failed to fetch');
      return fakeStream('Still works\n');
    });
    expect((await run()).out).toEqual(['Still works']);
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate', '/v1/messages']);
    // /v1/messages answered, so the server is reachable: skip the failing preflight for a while.
    await run();
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate', '/v1/messages', '/v1/messages']);
  });

  it('never marks /v1/generate missing when the phone is simply offline', async () => {
    settings.wizardPass = FAKE_PASS;
    let online = false;
    const seen = stub((url) => {
      if (!online) throw new TypeError('Failed to fetch');
      return url.endsWith('/v1/generate') ? generateStream('Back\n') : fakeStream('Old\n');
    });
    await expect(run()).rejects.toThrow();
    expect(new URL(seen[0].url).pathname).toBe('/v1/generate');
    expect(seen.slice(1).every((s) => new URL(s.url).pathname === '/v1/messages')).toBe(true);
    online = true;
    const before = seen.length;
    expect((await run()).out).toEqual(['Back']);
    expect(seen.slice(before).map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate']);
  });

  it('asks the fallback for the tier’s Claude model', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stub((url) => (url.endsWith('/v1/generate') ? new Response(null, { status: 404 }) : fakeStream('A\n')));
    await run({ tier: 'fast' });
    expect(seen[1].body.model).toBe('claude-sonnet-5-5');
  });
});

describe('web_verify on the client', () => {
  // A server that cannot search is remembered for 10 minutes: each test starts an hour later.
  let clock = Date.now();
  const later = () => vi.spyOn(Date, 'now').mockReturnValue((clock += 3_600_000));
  const web = { maxSearches: 3 };

  it('hands each safe "event: source" to onSource and sends web.max_searches', async () => {
    later();
    settings.wizardPass = FAKE_PASS;
    const src = (url: string, title: string) => `event: source\ndata: ${JSON.stringify({ url, title })}\n\n`;
    const line = `event: delta\ndata: ${JSON.stringify({ text: '1 | ok | https://www.example.org/mercury | Right.\n' })}\n\n`;
    const body = sse([src('https://www.example.org/mercury#top', 'Mercury\u0007 facts'), src('http://insecure.example.org/', 'Nope'), line, 'event: done\ndata: {"stop":"done"}\n\n']).body;
    const seen = stub(() => new Response(body, { headers: { 'content-type': 'text/event-stream', 'x-wizard-web-left': '41' } }));
    const sources: WebSource[] = [];
    const r = await run({ web, onSource: (s) => sources.push(s) });
    expect(r.out).toEqual(['1 | ok | https://www.example.org/mercury | Right.']);
    expect(sources).toEqual([{ url: 'https://www.example.org/mercury', title: 'Mercury facts', host: 'example.org' }]);
    expect(seen[0].body.web).toEqual({ max_searches: 3 });
    expect(webVerifyLeft()).toBe(41);
  });

  it('takes an old server’s bare 400 as WebVerifyUnavailable, remembers it, and never tries /v1/messages', async () => {
    later();
    settings.wizardPass = FAKE_PASS;
    const seen = stub(() => Response.json({ error: { message: 'Unknown field: web' } }, { status: 400 }));
    await expect(run({ web })).rejects.toBeInstanceOf(WebVerifyUnavailable);
    expect(webVerifyMissing()).toBe(true);
    expect(canWebVerify()).toBe(false);
    await expect(run({ web })).rejects.toBeInstanceOf(WebVerifyUnavailable);
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate']); // the memo answered the second time
  });

  it('takes a 404 (no /v1/generate) as WebVerifyUnavailable, with no /v1/messages fallback', async () => {
    later();
    settings.wizardPass = FAKE_PASS;
    const seen = stub(() => new Response(null, { status: 404 }));
    await expect(run({ web })).rejects.toBeInstanceOf(WebVerifyUnavailable);
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate']);
    expect(webVerifyMissing()).toBe(true);
  });

  it('takes x-wizard-reason web_off as web checking switched off', async () => {
    later();
    settings.wizardPass = FAKE_PASS;
    stub(() => Response.json({ error: { message: 'off' } }, { status: 403, headers: { 'x-wizard-reason': 'web_off' } }));
    const err = await run({ web }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WebVerifyUnavailable);
    expect((err as WebVerifyUnavailable).off).toBe(true);
    expect((err as Error).message).toMatch(/switched off/);
  });

  it('streamOpenAIResponses reads text deltas, url_citation sources, completed and incomplete', async () => {
    type Ev = { type: string; [k: string]: unknown };
    const evt = (data: Ev) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
    const fixture = (end: Ev) => [
      evt({ type: 'response.output_item.done', item: { type: 'web_search_call' } }),
      evt({ type: 'response.output_text.delta', delta: '1 | wrong | https://example.org/a ' }),
      evt({ type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'https://example.org/a', title: 'A page' } }),
      evt({ type: 'response.output_text.annotation.added', annotation: { type: 'url_citation', url: 'javascript:alert(1)', title: 'Bad' } }),
      evt({ type: 'response.output_text.delta', delta: '| Off by one.\n' }),
      evt(end),
    ].join('').match(/[\s\S]{1,29}/g) ?? [];
    const go = async (end: Ev) => {
      const seen = stub(() => sse(fixture(end)));
      let text = '';
      const sources: WebSource[] = [];
      const stop = await streamOpenAIResponses({
        system: 'sys', messages: [{ role: 'user', content: 'q' }], maxTokens: 900, key: FAKE_OPENAI, model: 'gpt-5.4', maxSearches: 2,
        onText: (d) => (text += d), onSource: (s) => sources.push(s),
      });
      return { seen, text, sources, stop };
    };
    const a = await go({ type: 'response.completed', response: { output: [] } });
    expect(a).toMatchObject({ stop: 'done', text: '1 | wrong | https://example.org/a | Off by one.\n' });
    expect(a.sources).toEqual([{ url: 'https://example.org/a', title: 'A page', host: 'example.org' }]);
    expect(a.seen[0].url).toBe(OPENAI_RESPONSES);
    expect(a.seen[0].body).toMatchObject({ model: 'gpt-5.4', stream: true, store: false, max_output_tokens: 900, max_tool_calls: 2, tools: [{ type: OPENAI_WEB_TOOL }], instructions: 'sys' });
    expect((await go({ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } })).stop).toBe('cut');
  });
});

describe('the SSE reader', () => {
  it('joins events split anywhere, with CRLF, comments and multi-line data', async () => {
    const res = sse([': hi\r\nevent: a\r\nda', 'ta: one\r\ndata: two\r\n\r\ndata: three', '\n\ndata: last']);
    const got: { event: string; data: string }[] = [];
    for await (const e of sseEvents(res.body!)) got.push(e);
    expect(got).toEqual([{ event: 'a', data: 'one\ntwo' }, { event: 'message', data: 'three' }, { event: 'message', data: 'last' }]);
  });

  it('does not split a CRLF across chunk boundaries into a spurious blank line', async () => {
    const res = sse(['event: delta\r', '\ndata: one\r', '\ndata: two\r', '\n\r', '\n']);
    const got: { event: string; data: string }[] = [];
    for await (const e of sseEvents(res.body!)) got.push(e);
    expect(got).toEqual([{ event: 'delta', data: 'one\ntwo' }]);
  });
});
