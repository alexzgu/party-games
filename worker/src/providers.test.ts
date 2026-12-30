import { afterEach, describe, expect, it, vi } from 'vitest';
import { callProvider, failedStatus, normalizeStream, providerTargets } from './providers';
import { FAKE_KEY, fakeEnv, fakeStream } from './testing';
import type { GenerateBody } from './validate';
import { ANTHROPIC_MODELS, GEMINI_MODELS, OPENAI_MODELS } from '../../src/lib/wizard';
import { GEMINI_INTERACTIONS, GEMINI_THINKING_ROOM } from '../../src/lib/gemini';

const BODY: GenerateBody = { tier: 'fast', private: false, system: 'system', messages: [{ role: 'user', content: 'prompt' }], max_tokens: 80, stream: true };
const OPENAI_FAKE = 'fake-openai-key';
const SHARED_FAKE = 'fake-openai-shared-key';

afterEach(() => vi.unstubAllGlobals());

describe('provider routing', () => {
  it('orders eligible keys deterministically and honors explicit provider choices', () => {
    const env = fakeEnv({ OPENAI_API_KEY: OPENAI_FAKE, OPENAI_SHARED_API_KEY: SHARED_FAKE });
    const buckets = (body: GenerateBody) => providerTargets(env, body).map((t) => t.bucket);
    expect(buckets(BODY)).toEqual(['anthropic', 'openai_shared_mini', 'openai_mini']);
    expect(buckets({ ...BODY, provider: 'openai', tier: 'thorough' })).toEqual(['openai_shared_flagship', 'openai_flagship']);
    expect(buckets({ ...BODY, provider: 'anthropic' })).toEqual(['anthropic']);
    expect(buckets({ ...BODY, private: true })).toEqual(['anthropic', 'openai_mini']);
    // Even if a caller somehow bypassed checkGenerateBody and left private undefined, fail closed.
    expect(buckets({ ...BODY, private: undefined as unknown as boolean })).toEqual(['anthropic', 'openai_mini']);
    const preferred = { ...env, DEFAULT_PROVIDER: 'openai' };
    expect(providerTargets(preferred, { ...BODY, private: true }).map((t) => t.key)).toEqual([OPENAI_FAKE, FAKE_KEY]);
    expect(providerTargets({ ...preferred, OPENAI_API_KEY: SHARED_FAKE }, { ...BODY, private: true }).map((t) => t.key)).toEqual([FAKE_KEY]);
    expect(providerTargets({ ...preferred, OPENAI_API_KEY: undefined }, { ...BODY, private: true })[0].key).toBe(FAKE_KEY);
    // Empty or whitespace-only model overrides fall back to defaults instead of sending model: "".
    expect(providerTargets({ ...env, OPENAI_MODEL_FAST: '   ', OPENAI_MODEL_THOROUGH: '' }, { ...BODY, provider: 'openai' })[0].model).toBe('gpt-5.4-mini');
    expect(providerTargets({ ...env, OPENAI_MODEL_FAST: '   ', OPENAI_MODEL_THOROUGH: '' }, { ...BODY, provider: 'openai', tier: 'thorough' })[0].model).toBe('gpt-5.4');
  });

  it('uses a Gemini key for private packs and the Thorough model only when the owner says it has billing', () => {
    const env = fakeEnv({ GEMINI_API_KEY: 'fake-gemini' });
    const gemini = (e: typeof env, body: Partial<GenerateBody>) => providerTargets(e, { ...BODY, provider: 'gemini', ...body }).map((t) => [t.model, t.bucket, t.shared]);
    expect(gemini(env, { private: true })).toEqual([]);
    expect(gemini(env, { private: undefined })).toEqual([]);
    expect(gemini(env, { tier: 'thorough' })).toEqual([[GEMINI_MODELS.fast, 'gemini', true]]);
    const billed = { ...env, GEMINI_BILLED: 'on' };
    expect(gemini(billed, { private: true, tier: 'thorough' })).toEqual([[GEMINI_MODELS.thorough, 'gemini', false]]);
    expect(gemini({ ...billed, GEMINI_MODEL_THOROUGH: 'gemini-4-carbon' }, { tier: 'thorough' })[0][0]).toBe('gemini-4-carbon');
    // Only exact "on" counts as billed; blank model overrides fall back to defaults.
    expect(gemini({ ...env, GEMINI_BILLED: 'true' }, { private: true })).toEqual([]);
    expect(gemini({ ...billed, GEMINI_MODEL_FAST: '   ', GEMINI_MODEL_THOROUGH: '' }, { tier: 'fast' })[0][0]).toBe(GEMINI_MODELS.fast);
    expect(gemini({ ...billed, GEMINI_MODEL_FAST: '   ', GEMINI_MODEL_THOROUGH: '' }, { tier: 'thorough' })[0][0]).toBe(GEMINI_MODELS.thorough);
    // Never web checks, billed or not.
    expect(gemini(billed, { web: { max_searches: 1 } })).toEqual([]);
    // Auto: last unless it is the default.
    const auto = (e: typeof env) => providerTargets(e, BODY).map((t) => t.provider);
    expect(auto(billed)).toEqual(['anthropic', 'gemini']);
    expect(auto({ ...billed, DEFAULT_PROVIDER: 'gemini' })).toEqual(['gemini', 'anthropic']);
  });

  it("runs the same default models per tier as the phone (shared constants, so they never drift)", () => {
    const env = fakeEnv({ OPENAI_API_KEY: OPENAI_FAKE });
    for (const tier of ['fast', 'thorough'] as const) {
      const models = providerTargets(env, { ...BODY, tier }).map((t) => [t.provider, t.model]);
      expect(models).toEqual([['anthropic', ANTHROPIC_MODELS[tier]], ['openai', OPENAI_MODELS[tier]]]);
    }
  });

  it('asks only reasoning OpenAI models for low reasoning effort', async () => {
    const upstream = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal('fetch', upstream);
    const signal = new AbortController().signal;
    const models = ['o1', 'o3-mini', 'o4-mini', 'gpt-5.4', 'gpt-4o', 'gpt-4.1-mini'];
    for (const m of models) {
      await callProvider(providerTargets(fakeEnv({ OPENAI_API_KEY: OPENAI_FAKE, OPENAI_MODEL_FAST: m }), { ...BODY, provider: 'openai', private: true })[0], BODY, signal);
    }
    const efforts = upstream.mock.calls.map(([, init]) => JSON.parse(String(init.body)).reasoning_effort);
    expect(efforts).toEqual(['low', 'low', 'low', 'low', undefined, undefined]);
  });

  it('posts only adapter-owned fields and credentials and never follows redirects', async () => {
    const signal = new AbortController().signal;
    const upstream = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal('fetch', upstream);
    const env = fakeEnv({ OPENAI_API_KEY: OPENAI_FAKE });
    for (const tier of ['fast', 'thorough'] as const) {
      const body = { ...BODY, tier };
      for (const target of providerTargets(env, body)) await callProvider(target, body, signal);
    }
    await callProvider(providerTargets({ ...env, OPENAI_MODEL_FAST: 'gpt-4.1' }, { ...BODY, provider: 'openai' })[0], BODY, signal);
    const [[anthUrl, anth], [oaUrl, oa], [, opus], [, flagship], [, custom]] = upstream.mock.calls;
    expect(anthUrl).toBe('https://api.anthropic.com/v1/messages');
    expect(oaUrl).toBe('https://api.openai.com/v1/chat/completions');
    expect(anth.headers).toMatchObject({ 'x-api-key': FAKE_KEY, 'anthropic-version': '2023-06-01' });
    expect(oa.headers).toMatchObject({ authorization: `Bearer ${OPENAI_FAKE}` });
    for (const [, init] of upstream.mock.calls) expect(init).toMatchObject({ method: 'POST', redirect: 'manual', signal });
    const payload = (init: RequestInit) => JSON.parse(String(init.body));
    expect(payload(anth)).toEqual({
      model: 'claude-sonnet-5-5', system: 'system', messages: BODY.messages, max_tokens: 80,
      stream: true, output_config: { effort: 'low' },
    });
    expect(payload(oa)).toEqual({
      model: 'gpt-5.4-mini', messages: [{ role: 'system', content: 'system' }, ...BODY.messages],
      max_completion_tokens: 80, stream: true, stream_options: { include_usage: true }, reasoning_effort: 'low',
    });
    expect(payload(opus).model).toBe('claude-opus-5-5');
    expect(payload(flagship).model).toBe('gpt-5.4');
    expect(payload(custom)).toMatchObject({ model: 'gpt-4.1' });
    expect(payload(custom)).not.toHaveProperty('reasoning_effort');
  });

  it('posts Gemini Interactions requests with store: false, thinking room and manual redirect, and maps key/billing errors to 403', async () => {
    const signal = new AbortController().signal;
    const upstream = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal('fetch', upstream);
    const env = fakeEnv({ GEMINI_API_KEY: 'fake-gemini', GEMINI_BILLED: 'on' });
    for (const tier of ['fast', 'thorough'] as const) {
      const target = providerTargets(env, { ...BODY, provider: 'gemini', tier })[0];
      await callProvider(target, { ...BODY, tier }, signal);
    }
    const [[fastUrl, fast], [thoroughUrl, thorough]] = upstream.mock.calls;
    expect(fastUrl).toBe(GEMINI_INTERACTIONS);
    expect(thoroughUrl).toBe(GEMINI_INTERACTIONS);
    for (const [, init] of upstream.mock.calls) {
      expect(init).toMatchObject({ method: 'POST', redirect: 'manual', signal });
      expect(init.headers).toMatchObject({ 'content-type': 'application/json', 'x-goog-api-key': 'fake-gemini' });
    }
    expect(JSON.parse(String(fast.body))).toEqual({
      model: GEMINI_MODELS.fast, stream: true, store: false, system_instruction: 'system',
      input: [{ type: 'user_input', content: [{ type: 'text', text: 'prompt' }] }],
      generation_config: { max_output_tokens: BODY.max_tokens + GEMINI_THINKING_ROOM, thinking_level: 'minimal' },
    });
    expect(JSON.parse(String(thorough.body))).toMatchObject({
      model: GEMINI_MODELS.thorough, store: false,
      generation_config: { max_output_tokens: BODY.max_tokens + GEMINI_THINKING_ROOM, thinking_level: 'low' },
    });

    const target = providerTargets(env, { ...BODY, provider: 'gemini' })[0];
    expect(await failedStatus(target, Response.json([{ error: { code: 400, details: [{ reason: 'API_KEY_INVALID' }] } }], { status: 400 }))).toBe(403);
    expect(await failedStatus(target, Response.json({ error: { code: 'failed_precondition', status: 'FAILED_PRECONDITION' } }, { status: 400 }))).toBe(403);
    expect(await failedStatus(target, Response.json({ error: { code: 'payment_required' } }, { status: 402 }))).toBe(403);
    expect(await failedStatus(target, Response.json({ error: { code: 'invalid_request' } }, { status: 400 }))).toBe(400);
  });
});

const anth = (type: string, fields: object = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...fields })}\n\n`;
const oa = (value: object) => `data: ${JSON.stringify(value)}\r\n\r\n`;
const result = (event: string, value: object) => `event: ${event}\ndata: ${JSON.stringify(value)}\n\n`;
function normalize(input: string, provider: 'anthropic' | 'openai' | 'gemini') {
  const bytes = new TextEncoder().encode(input);
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (at === bytes.length) ctrl.close();
      else ctrl.enqueue(bytes.slice(at, ++at));
    },
  });
  return new Response(normalizeStream(stream, provider)).text();
}

describe('normalized provider streams', () => {
  it('normalizes Anthropic text, stop and token cuts across arbitrary byte boundaries', async () => {
    expect(await new Response(normalizeStream(fakeStream('hello').body!, 'anthropic')).text())
      .toBe(result('delta', { text: 'hello' }) + result('done', { stop: 'done' }));
    expect(await normalize(
      anth('content_block_start', { content_block: { type: 'text', text: '🎈' } }) +
      anth('content_block_delta', { delta: { type: 'thinking_delta', thinking: 'ignore' } }) +
      anth('message_delta', { delta: { stop_reason: 'max_tokens' } }) + anth('message_stop'), 'anthropic',
    )).toBe(result('delta', { text: '🎈' }) + result('done', { stop: 'cut' }));
    expect(await normalize(
      anth('message_delta', { delta: { stop_reason: 'refusal' } }) + anth('message_stop'), 'anthropic',
    )).toBe(result('done', { stop: 'refusal' }));
  });

  it.each([['stop', 'done'], ['length', 'cut'], ['content_filter', 'refusal']])(
    'normalizes OpenAI %s and skips reasoning and usage frames', async (finish_reason, stop) => {
      expect(await normalize(
        ': keepalive\r\n\r\ndata: {"choices":\r\ndata: [{"delta":{"content":"café"}}]}\r\n\r\n' +
        oa({ choices: [{ delta: { reasoning_content: 'ignore' }, finish_reason }] }) +
        oa({ choices: [], usage: { total_tokens: 123 } }) + 'data: [DONE]\r\n\r\n', 'openai',
      )).toBe(result('delta', { text: 'café' }) + result('done', { stop }));
    },
  );

  it('normalizes OpenAI delta.refusal to stop: refusal even with finish_reason stop', async () => {
    expect(await normalize(
      oa({ choices: [{ delta: { refusal: 'Cannot help with that.' } }] }) +
      oa({ choices: [{ finish_reason: 'stop' }] }) + 'data: [DONE]\r\n\r\n', 'openai',
    )).toBe(result('done', { stop: 'refusal' }));
  });

  it.each([
    ['anthropic', anth('error', { error: { message: 'sensitive upstream detail' } })],
    ['openai', oa({ error: { message: 'sensitive upstream detail' } })],
    ['openai', 'data: not json\n\n'],
    ['openai', 'data: [DONE]\n\n'],
    ['anthropic', anth('message_delta', { delta: { stop_reason: 'end_turn' } })],
    ['openai', oa({ choices: [{ finish_reason: 'stop' }] })],
  ] as const)('redacts errors and rejects broken or truncated %s streams', async (provider, input) => {
    expect(await normalize(input, provider)).toBe(result('error', { message: 'The wizard provider stream failed.' }));
  });

  it('normalizes Gemini text and endings, and rejects a stream that never completed', async () => {
    const ge = (o: { event_type: string } & Record<string, unknown>) => `event: ${o.event_type}\ndata: ${JSON.stringify(o)}\n\n`;
    const start = ge({ event_type: 'step.start', step: { type: 'model_output', content: [{ type: 'text', text: 'caf' }] } }) + ge({ event_type: 'step.delta', delta: { type: 'text', text: 'é' } });
    const end = (status: string) => ge({ event_type: 'interaction.completed', interaction: { status } }) + 'event: done\ndata: [DONE]\n\n';
    const text = result('delta', { text: 'caf' }) + result('delta', { text: 'é' });
    const broken = result('error', { message: 'The wizard provider stream failed.' });
    expect(await normalize(start + end('completed'), 'gemini')).toBe(text + result('done', { stop: 'done' }));
    expect(await normalize(start + end('incomplete'), 'gemini')).toBe(text + result('done', { stop: 'cut' }));
    expect(await normalize(start + end('requires_continuation'), 'gemini')).toBe(text + result('done', { stop: 'cut' }));
    expect(await normalize(ge({ event_type: 'interaction.completed', interaction: { status: 'failed', errors: [{ code: 'safety' }] } }), 'gemini')).toBe(result('done', { stop: 'refusal' }));
    expect(await normalize(ge({ event_type: 'error', error: { code: 'safety', message: 'x' } }), 'gemini')).toBe(result('done', { stop: 'refusal' }));
    expect(await normalize(ge({ event_type: 'error', error: { code: 'api_error', message: 'sensitive upstream detail' } }), 'gemini')).toBe(broken);
    expect(await normalize('event: error\ndata: {"event_type":"error"}\n\n', 'gemini')).toBe(broken);
    expect(await normalize(start, 'gemini')).toBe(text + broken);
    expect(await normalize(start + 'event: done\ndata: [DONE]\n\n', 'gemini')).toBe(text + broken);
  });

  it('delivers text while the upstream stream is still open', async () => {
    const encoder = new TextEncoder();
    let upstream!: ReadableStreamDefaultController<Uint8Array>;
    const source = new ReadableStream<Uint8Array>({ start: (ctrl) => { upstream = ctrl; } });
    const reader = normalizeStream(source, 'openai').getReader();
    upstream.enqueue(encoder.encode(oa({ choices: [{ delta: { content: 'first' } }] })));
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toBe(result('delta', { text: 'first' }));
    upstream.enqueue(encoder.encode(oa({ choices: [{ finish_reason: 'stop' }] }) + 'data: [DONE]\n\n'));
    expect(decoder.decode((await reader.read()).value)).toBe(result('done', { stop: 'done' }));
    expect((await reader.read()).done).toBe(true);
  });

  it('cancels the upstream reader when the client cancels', async () => {
    const cancel = vi.fn();
    const source = new ReadableStream<Uint8Array>({ cancel });
    await normalizeStream(source, 'openai').cancel('client disconnected');
    expect(cancel).toHaveBeenCalledWith('client disconnected');
  });
});

describe('web provider requests and streams', () => {
  it('uses only dedicated keys and sends the exact search tool contract', async () => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response());
    vi.stubGlobal('fetch', fetch);
    const body = { ...BODY, web: { max_searches: 2 } };
    const env = fakeEnv({ OPENAI_API_KEY: OPENAI_FAKE, OPENAI_SHARED_API_KEY: SHARED_FAKE });
    const targets = providerTargets(env, body);
    expect(targets.map((target) => target.key)).toEqual([FAKE_KEY, OPENAI_FAKE]);
    for (const target of targets) await callProvider(target, body, new AbortController().signal);
    expect(fetch.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body))])).toEqual([
      ['https://api.anthropic.com/v1/messages', {
        model: ANTHROPIC_MODELS.fast, messages: BODY.messages, system: 'system', max_tokens: 80,
        stream: true, output_config: { effort: 'low' },
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 }],
      }],
      ['https://api.openai.com/v1/responses', {
        model: OPENAI_MODELS.fast, instructions: 'system', input: BODY.messages,
        tools: [{ type: 'web_search' }], max_tool_calls: 2, max_output_tokens: 80,
        stream: true, reasoning: { effort: 'low' },
      }],
    ]);
  });

  const source = { url: 'https://example.org/fact', title: 'Fact', host: 'example.org' };
  const expected = result('delta', { text: 'Verified' }) + result('source', source) +
    result('done', { stop: 'done', searches: 2 });

  it('normalizes the Anthropic citation and final server tool usage', async () => {
    const fixture = [
      anth('content_block_delta', { delta: { type: 'text_delta', text: 'Verified' } }),
      anth('content_block_delta', { delta: { type: 'citations_delta', citation: {
        type: 'web_search_result_location', url: source.url + '#p', title: 'Fact',
      } } }),
      anth('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { server_tool_use: { web_search_requests: 2 } } }),
      anth('message_stop'),
    ].join('');
    expect(await normalize(fixture, 'anthropic')).toBe(expected);
  });

  const annotation = (url: string) => oa({ type: 'response.output_text.annotation.added',
    annotation: { type: 'url_citation', url, title: 'Fact' } });
  const completed = oa({ type: 'response.completed', response: { output: [] } });
  const responses = (fixture: string) => new Response(normalizeStream(new Response(fixture).body!, 'openai_responses')).text();

  it('normalizes Responses text, citations and search call completions', async () => {
    const search = (id: string) => oa({ type: 'response.output_item.done', item: { type: 'web_search_call', id } });
    const fixture = search('ws_1') + search('ws_2') + oa({ type: 'response.output_text.delta', delta: 'Verified' }) +
      annotation(source.url) + completed;
    expect(await responses(fixture)).toBe(expected);
  });

  it('emits the first ten distinct safe URLs across annotation events', async () => {
    const urls = Array.from({ length: 12 }, (_, i) => source.url + i);
    const fixture = annotation('https://[::1]') + annotation(urls[0] + '#fragment') + urls.map(annotation).join('') + completed;
    expect(await responses(fixture)).toBe(urls.slice(0, 10).map((url) => result('source', { ...source, url })).join('') +
      result('done', { stop: 'done', searches: 0 }));
  });

  it('reports paused Anthropic and incomplete Responses streams as cut', async () => {
    expect(await normalize(anth('message_delta', { delta: { stop_reason: 'pause_turn' },
      usage: { server_tool_use: { web_search_requests: 1 } } }) + anth('message_stop'), 'anthropic'))
      .toBe(result('done', { stop: 'cut', searches: 1 }));
    expect(await responses(oa({ type: 'response.incomplete' }))).toBe(result('done', { stop: 'cut', searches: 0 }));
  });
});
