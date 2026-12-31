// Direct Anthropic fetch + SSE client tests (src/lib/claude.ts): streaming deltas, web sources,
// stop reasons, HTTP & mid-stream errors, abort handling, and legacy /v1/messages proxy fallback.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANTHROPIC_MESSAGES,
  ANTHROPIC_VERSION,
  ClaudeError,
  streamLines,
  TOO_MUCH,
  WebVerifyUnavailable,
  type StreamOptions,
} from './claude';
import { forgetGenerateMissing } from './providers';
import { settings } from './settings.svelte';
import type { WebSource } from './webSources';
import { ANTHROPIC_WEB_TOOL, SERVER_MAX_TOKENS, WIZARD_BETAS } from './wizard';

const SERVER = 'https://wizard.test';
vi.mock('./wizardServer', async (actual) => ({ ...(await actual<typeof import('./wizardServer')>()), WIZARD_SERVER: 'https://wizard.test' }));

const FAKE_CLAUDE = 'sk-ant-test-fake-key-9999';
const FAKE_PASS = 'fake.pass.8888';

function sse(pieces: string[], status = 200, extraHeaders: Record<string, string> = {}): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of pieces) c.enqueue(enc.encode(p));
      c.close();
    },
  });
  return new Response(body, { status, headers: { 'content-type': 'text/event-stream', ...extraHeaders } });
}

const ev = (type: string, data: object = {}) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

function anthropicStream(text: string, opts: { stopReason?: string; startText?: string; extraEvents?: string[]; omitStop?: boolean } = {}): Response {
  const chunks = (text.match(/[\s\S]{1,5}/g) ?? []).map((d) => ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: d } }));
  const all = [
    ev('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', content: [], stop_reason: null } }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: opts.startText ?? '' } }),
    ...chunks,
    ...(opts.extraEvents ?? []),
    ev('content_block_stop', { index: 0 }),
    ev('message_delta', { delta: { stop_reason: opts.stopReason ?? 'end_turn', stop_sequence: null } }),
    ...(opts.omitStop ? [] : [ev('message_stop')]),
  ].join('');
  // Split mid-event across chunks to verify incremental SSE reassembly.
  return sse(all.match(/[\s\S]{1,29}/g) ?? []);
}

type Seen = { url: string; headers: Headers; body: Record<string, unknown>; signal?: AbortSignal | null };
function stubFetch(reply: (url: string, seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const s: Seen = { url, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? '{}')), signal: init?.signal };
    seen.push(s);
    return reply(url, s);
  }));
  return seen;
}

async function run(extra: Partial<StreamOptions> = {}) {
  const out: string[] = [];
  let cut = false;
  const stop = await streamLines({
    system: 'sys',
    prompt: 'test prompt',
    isPrivate: false,
    onLine: (l) => out.push(l),
    onCut: () => (cut = true),
    ...extra,
  });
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

describe('direct Anthropic fetch + SSE client', () => {
  it('streams lines directly from Anthropic with required browser headers and beta fallback', async () => {
    settings.apiKey = `  ${FAKE_CLAUDE}  `;
    const seen = stubFetch(() => anthropicStream('Item one\nItem two\nItem three', { startText: 'Name: Party Mix\n' }));
    const names: string[] = [];
    const res = await run({ maxTokens: 9500, onName: (n) => names.push(n) });

    expect(res).toEqual({ out: ['Item one', 'Item two', 'Item three'], stop: 'done', cut: false });
    expect(names).toEqual(['Party Mix']);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(ANTHROPIC_MESSAGES);
    expect(seen[0].headers.get('x-api-key')).toBe(FAKE_CLAUDE);
    expect(seen[0].headers.get('authorization')).toBeNull();
    expect(seen[0].headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(seen[0].headers.get('anthropic-version')).toBe(ANTHROPIC_VERSION);
    expect(seen[0].headers.get('anthropic-beta')).toBe(WIZARD_BETAS.join(','));
    expect(seen[0].body).toEqual({
      model: 'claude-opus-5-5',
      max_tokens: 9500,
      output_config: { effort: 'low' },
      fallbacks: 'default',
      system: 'sys',
      messages: [{ role: 'user', content: 'test prompt' }],
      stream: true,
    });
  });

  it('sends web search tool and forwards verified Anthropic web sources', async () => {
    settings.apiKey = FAKE_CLAUDE;
    const extraEvents = [
      ev('content_block_start', {
        index: 1,
        content_block: {
          type: 'web_search_tool_result',
          content: [
            { type: 'web_search_result', url: 'https://www.example.com/fact#sec', title: 'Fact Page' },
            { type: 'web_search_result', url: 'http://insecure.example.com/nope', title: 'Unsafe' },
          ],
        },
      }),
      ev('content_block_delta', {
        index: 2,
        delta: {
          type: 'citations_delta',
          citation: { type: 'web_search_result_location', url: 'https://docs.example.org/ref', title: 'Ref Doc' },
        },
      }),
    ];
    const seen = stubFetch(() => anthropicStream('Verified line\n', { extraEvents }));
    const sources: WebSource[] = [];
    const res = await run({ web: { maxSearches: 2 }, onSource: (s) => sources.push(s) });

    expect(res.out).toEqual(['Verified line']);
    expect(seen[0].body.tools).toEqual([{ type: ANTHROPIC_WEB_TOOL, name: 'web_search', max_uses: 2 }]);
    expect(sources).toEqual([
      { url: 'https://www.example.com/fact', title: 'Fact Page', host: 'example.com' },
      { url: 'https://docs.example.org/ref', title: 'Ref Doc', host: 'docs.example.org' },
    ]);
  });

  it('handles cut stop reasons by dropping the half line and invoking onCut', async () => {
    settings.apiKey = FAKE_CLAUDE;
    for (const stopReason of ['max_tokens', 'model_context_window_exceeded', 'pause_turn']) {
      stubFetch(() => anthropicStream('First\nSecond\nHalf', { stopReason }));
      expect(await run()).toEqual({ out: ['First', 'Second'], stop: 'cut', cut: true });
    }
  });

  it('rejects refusal stop_reason and premature EOF without flushing half lines', async () => {
    settings.apiKey = FAKE_CLAUDE;
    stubFetch(() => anthropicStream('', { stopReason: 'refusal' }));
    await expect(run()).rejects.toThrow('Fizzwick refused that one.');

    stubFetch(() => anthropicStream('Complete\nTruncated', { omitStop: true }));
    const out: string[] = [];
    await expect(run({ onLine: (l) => out.push(l) })).rejects.toThrow("Fizzwick's crystal ball is overloaded.");
    expect(out).toEqual(['Complete']);
  });

  it('maps HTTP errors and mid-stream SSE error events into friendly ClaudeError messages', async () => {
    settings.apiKey = FAKE_CLAUDE;
    vi.stubGlobal('navigator', { onLine: true });
    stubFetch(() => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }, { status: 401 }));
    await expect(run()).rejects.toThrow("Fizzwick's magic stopped working on this phone.");

    stubFetch(() => Response.json({ type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, { status: 429 }));
    await expect(run()).rejects.toThrow('Fizzwick is swamped.');

    stubFetch(() => new Response('Bad gateway', { status: 529 }));
    await expect(run()).rejects.toThrow("Fizzwick's crystal ball is overloaded.");

    stubFetch(() => Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'invalid prompt' } }, { status: 400 }));
    const err = await run().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ClaudeError);
    expect((err as Error).message).toBe('The spell fizzled: invalid prompt');

    vi.stubGlobal('navigator', { onLine: false });
    await expect(run()).rejects.toThrow('No internet, so no magic.');
    vi.stubGlobal('navigator', { onLine: true });

    // Mid-stream SSE error event
    stubFetch(() => sse([ev('message_start', { message: { id: 'm' } }), ev('error', { error: { type: 'overloaded_error', message: 'busy' } })]));
    await expect(run()).rejects.toThrow("Fizzwick's crystal ball is overloaded.");

    stubFetch(() => sse([ev('error', { error: { type: 'rate_limit_error', message: 'too fast' } })]));
    await expect(run()).rejects.toThrow('Fizzwick is swamped.');
  });

  it('cancels cleanly on mid-stream abort without throwing or flushing a trailing partial line', async () => {
    settings.apiKey = FAKE_CLAUDE;
    const ctl = new AbortController();
    const enc = new TextEncoder();
    stubFetch(() => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.encode(ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Done line\nUnfinished' } })));
          c.enqueue(enc.encode(ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: ' after abort\nIgnored\n' } })));
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const out: string[] = [];
    const stop = await streamLines({
      system: 'sys',
      prompt: 'p',
      isPrivate: false,
      signal: ctl.signal,
      onLine: (l) => {
        out.push(l);
        ctl.abort();
      },
    });
    expect(stop).toBe('done');
    expect(out).toEqual(['Done line']);
  });
});

describe('legacy /v1/messages proxy mode', () => {
  it('falls back to /v1/messages with no beta or fallbacks, capped tokens, and Bearer pass', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stubFetch((url) =>
      url.endsWith('/v1/generate') ? new Response(null, { status: 404 }) : anthropicStream('Legacy one\nLegacy two\n'),
    );
    const res = await run({ maxTokens: 15_000, tier: 'fast' });

    expect(res).toEqual({ out: ['Legacy one', 'Legacy two'], stop: 'done', cut: false });
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate', '/v1/messages']);
    expect(seen[1].headers.get('authorization')).toBe(`Bearer ${FAKE_PASS}`);
    expect(seen[1].headers.get('x-api-key')).toBeNull();
    expect(seen[1].headers.get('anthropic-beta')).toBeNull();
    expect(seen[1].headers.get('anthropic-version')).toBe(ANTHROPIC_VERSION);
    expect(seen[1].body).toMatchObject({
      model: 'claude-sonnet-5-5',
      max_tokens: SERVER_MAX_TOKENS,
      stream: true,
    });
    expect(seen[1].body.fallbacks).toBeUndefined();
  });

  it('forgets an expired pass on 401 from /v1/messages and enforces body size limit', async () => {
    settings.wizardPass = FAKE_PASS;
    stubFetch((url) =>
      url.endsWith('/v1/generate')
        ? new Response(null, { status: 404 })
        : Response.json({ error: { message: 'expired' } }, { status: 401, headers: { 'x-wizard-reason': 'expired' } }),
    );
    await expect(run()).rejects.toThrow("Fizzwick's pass expired. Say the magic words again.");
    expect(settings.wizardPass).toBe('');

    settings.wizardPass = FAKE_PASS;
    await expect(run({ prompt: 'a'.repeat(70_000) })).rejects.toThrow(TOO_MUCH);
  });

  it('refuses web verification on legacy /v1/messages without calling /v1/messages', async () => {
    settings.wizardPass = FAKE_PASS;
    const seen = stubFetch(() => new Response(null, { status: 404 }));
    await expect(run({ web: { maxSearches: 2 } })).rejects.toBeInstanceOf(WebVerifyUnavailable);
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/v1/generate']);
  });
});
