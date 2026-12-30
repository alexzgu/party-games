import type { Env } from './env';
import type { TokenBucket } from './limits';
import type { GenerateBody } from './validate';
import { ANTHROPIC_MODELS, ANTHROPIC_WEB_TOOL, GEMINI_MODELS, OPENAI_MODELS, OPENAI_REASONING, OPENAI_WEB_TOOL } from '../../src/lib/wizard';
import { anthropicSources, openaiResponsesEvent, SOURCE_MAX, type WebSource } from '../../src/lib/webSources';
import { GEMINI_INTERACTIONS, geminiBody, geminiEvent, geminiRefusal, GEMINI_THINKING_ROOM } from '../../src/lib/gemini';

export const ANTHROPIC_MESSAGES = 'https://api.anthropic.com/v1/messages';
const OPENAI_COMPLETIONS = 'https://api.openai.com/v1/chat/completions';
const OPENAI_RESPONSES = 'https://api.openai.com/v1/responses';

const PROVIDERS = ['anthropic', 'openai', 'gemini'] as const;
type Provider = (typeof PROVIDERS)[number];
/** How to read a provider's stream: OpenAI web checks use the Responses API. */
export type StreamMode = Provider | 'openai_responses';
export interface ProviderTarget {
  provider: Provider;
  key: string;
  model: string;
  bucket: TokenBucket;
  /** The provider may learn from what this key is sent: explicitly public requests only, never web checks. */
  shared: boolean;
}

/** Order matters: the default provider first, then Anthropic, OpenAI, Gemini. Within OpenAI,
 * eligible public requests use the shared bucket first, then the regular bucket. Gemini never
 * takes web checks (src/lib/gemini.ts). */
export function providerTargets(env: Env, body: GenerateBody): ProviderTarget[] {
  const anthropic = env.ANTHROPIC_API_KEY?.trim();
  const shared = env.OPENAI_SHARED_API_KEY?.trim();
  const openai = env.OPENAI_API_KEY?.trim();
  const thorough = body.tier === 'thorough';
  const model = thorough
    ? env.OPENAI_MODEL_THOROUGH?.trim() || OPENAI_MODELS.thorough
    : env.OPENAI_MODEL_FAST?.trim() || OPENAI_MODELS.fast;
  // Treat unrecognized model names as flagship, the smaller allowance.
  const mini = /(?:^|-)mini(?:-|$)/.test(model);
  const gemini = env.GEMINI_API_KEY?.trim();
  const billed = env.GEMINI_BILLED?.trim() === 'on';
  const requested = body.provider ?? 'auto';
  const first = PROVIDERS.find((p) => p === env.DEFAULT_PROVIDER?.trim()) ?? 'anthropic';
  const order: Provider[] = requested !== 'auto' ? [requested] : [first, ...PROVIDERS.filter((p) => p !== first)];
  const targets: ProviderTarget[] = [];
  for (const provider of order) {
    if (provider === 'anthropic' && anthropic) {
      targets.push({ provider, key: anthropic, model: ANTHROPIC_MODELS[thorough ? 'thorough' : 'fast'], bucket: 'anthropic', shared: false });
    }
    if (provider === 'openai') {
      if (body.private === false && shared) targets.push({ provider, key: shared, model, bucket: mini ? 'openai_shared_mini' : 'openai_shared_flagship', shared: true });
      if (openai && openai !== shared) targets.push({ provider, key: openai, model, bucket: mini ? 'openai_mini' : 'openai_flagship', shared: false });
    }
    if (provider === 'gemini' && gemini && !body.web && (billed || body.private === false)) {
      // Google keeps its Thorough model for billed keys, so a free one always runs the fast model.
      const model = thorough && billed ? env.GEMINI_MODEL_THOROUGH?.trim() || GEMINI_MODELS.thorough
        : env.GEMINI_MODEL_FAST?.trim() || GEMINI_MODELS.fast;
      targets.push({ provider, key: gemini, model, bucket: 'gemini', shared: !billed });
    }
  }
  // Web searches never go through the shared-traffic key.
  return body.web ? targets.filter((t) => !t.shared) : targets;
}

/** Output tokens a target may spend on top of what was asked for (Gemini's thinking), to reserve with the rest. */
export const extraTokens = (target: ProviderTarget): number => (target.provider === 'gemini' ? GEMINI_THINKING_ROOM : 0);

/**
 * The status a failed reply stands for. Gemini answers 400 for a wrong key and 400 or 402 for
 * missing billing: both are the server's key failing (403, so another provider is tried), not a
 * bad request. Reads or drops the body either way.
 */
export async function failedStatus(target: ProviderTarget, upstream: Response): Promise<number> {
  if (target.provider === 'gemini' && (upstream.status === 400 || upstream.status === 402)) {
    const { why } = geminiRefusal(upstream.status, await upstream.text().catch(() => ''));
    if (why === 'key' || why === 'billing') return 403;
  } else {
    await upstream.body?.cancel().catch(() => {});
  }
  return upstream.status;
}

export function callProvider(target: ProviderTarget, body: GenerateBody, signal: AbortSignal): Promise<Response> {
  if (target.provider === 'gemini') {
    return fetch(GEMINI_INTERACTIONS, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': target.key },
      body: JSON.stringify(geminiBody({ model: target.model, system: body.system, messages: body.messages, maxTokens: body.max_tokens })),
      redirect: 'manual', signal,
    });
  }
  const anthropic = target.provider === 'anthropic';
  const web = body.web;
  const responses = !anthropic && web !== undefined;
  const payload = anthropic ? {
    model: target.model, messages: body.messages, system: body.system, max_tokens: body.max_tokens,
    stream: true, output_config: { effort: 'low' },
    ...(web && { tools: [{ type: ANTHROPIC_WEB_TOOL, name: 'web_search', max_uses: web.max_searches }] }),
  } : responses ? {
    model: target.model, instructions: body.system, input: body.messages,
    tools: [{ type: OPENAI_WEB_TOOL }], max_tool_calls: web?.max_searches,
    max_output_tokens: body.max_tokens, stream: true,
    ...(OPENAI_REASONING.test(target.model) ? { reasoning: { effort: 'low' } } : {}),
  } : {
    model: target.model,
    messages: body.system === undefined ? body.messages : [{ role: 'system', content: body.system }, ...body.messages],
    max_completion_tokens: body.max_tokens, stream: true, stream_options: { include_usage: true },
    ...(OPENAI_REASONING.test(target.model) && { reasoning_effort: 'low' }),
  };
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (anthropic) {
    headers['anthropic-version'] = '2023-06-01';
    headers['x-api-key'] = target.key;
  } else {
    headers.authorization = `Bearer ${target.key}`;
  }
  return fetch(anthropic ? ANTHROPIC_MESSAGES : responses ? OPENAI_RESPONSES : OPENAI_COMPLETIONS, {
    method: 'POST', headers, body: JSON.stringify(payload), redirect: 'manual', signal,
  });
}

type WizardEvent =
  | { event: 'delta'; data: { text: string } }
  | { event: 'source'; data: WebSource }
  | { event: 'done'; data: { stop: 'done' | 'cut' | 'refusal'; searches?: number } }
  | { event: 'error'; data: { message: string } };

const streamError = (): WizardEvent => ({ event: 'error', data: { message: 'The wizard provider stream failed.' } });
const done = (stop: 'done' | 'cut' | 'refusal', searches?: number): WizardEvent =>
  ({ event: 'done', data: searches === undefined ? { stop } : { stop, searches } });
const delta = (text: string): WizardEvent => ({ event: 'delta', data: { text } });

/** Decode provider events incrementally. Only public protocol fields reach the client; web
 * sources are sanitised and deduplicated, at most SOURCE_MAX per request. */
export function normalizeStream(body: ReadableStream<Uint8Array>, provider: StreamMode): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = '';
  let data: string[] = [];
  let event = '';
  let stop: string | undefined;
  let refused = false;
  let eof = false;
  let skipLf = false;
  let frameSize = 0;
  const pending: WizardEvent[] = [];
  const seen = new Set<string>();
  let searches: number | undefined = provider === 'openai_responses' ? 0 : undefined;

  function source(s: WebSource): void {
    if (seen.size >= SOURCE_MAX || seen.has(s.url)) return;
    seen.add(s.url);
    pending.push({ event: 'source', data: s });
  }

  function parse(payload: string): WizardEvent | undefined {
    if (provider === 'gemini') {
      if (!payload || payload === '[DONE]') return payload ? streamError() : undefined; // [DONE] follows the completed event, never replaces it
      const g = geminiEvent(JSON.parse(payload));
      if (g.error) return streamError();
      if (g.stop) return done(g.stop);
      if (event === 'error') return streamError();
      return g.text ? delta(g.text) : undefined;
    }
    if (event === 'error') return streamError();
    if (provider === 'openai' && payload === '[DONE]') {
      if (refused || stop === 'content_filter') return done('refusal');
      return stop ? done(stop === 'stop' ? 'done' : 'cut') : streamError();
    }
    if (!payload) return;
    const parsed = JSON.parse(payload);
    if (provider === 'openai_responses') {
      const r = openaiResponsesEvent(parsed);
      if (r.search) searches = (searches ?? 0) + 1;
      if (r.source) source(r.source);
      if (r.error) return streamError();
      if (r.stop) return done(r.stop, searches);
      return r.text ? delta(r.text) : undefined;
    }
    if (parsed?.error || parsed?.type === 'error') return streamError();
    if (provider === 'anthropic') {
      const type = parsed?.type ?? event;
      const used = (parsed?.usage ?? parsed?.message?.usage)?.server_tool_use?.web_search_requests;
      if (typeof used === 'number') searches = used;
      if (type === 'message_delta' && typeof parsed.delta?.stop_reason === 'string') stop = parsed.delta.stop_reason;
      if (type === 'message_stop') {
        if (!stop) return streamError();
        if (stop === 'refusal') return done('refusal', searches);
        // pause_turn: the server-side search loop stopped mid-answer.
        if (stop === 'pause_turn') return done('cut', searches);
        return done(['end_turn', 'stop_sequence'].includes(stop) ? 'done' : 'cut', searches);
      }
      // server_tool_use blocks (the search query) stay server-side; results and citations become sources.
      if (type === 'content_block_start' && parsed.content_block?.type === 'server_tool_use') return;
      for (const s of anthropicSources(parsed)) source(s);
      const text = type === 'content_block_delta' && parsed.delta?.type === 'text_delta' ? parsed.delta.text
        : type === 'content_block_start' && parsed.content_block?.type === 'text' ? parsed.content_block.text : undefined;
      if (typeof text === 'string' && text) return delta(text);
    } else {
      const choice = parsed?.choices?.[0];
      if (typeof choice?.delta?.refusal === 'string' && choice.delta.refusal) refused = true;
      if (typeof choice?.finish_reason === 'string') stop = choice.finish_reason;
      if (typeof choice?.delta?.content === 'string' && choice.delta.content) return delta(choice.delta.content);
    }
  }

  async function nextEvent(): Promise<WizardEvent> {
    for (;;) {
      if (pending.length) return pending.shift() as WizardEvent;
      if (skipLf && buffer.length) {
        if (buffer.startsWith('\n')) buffer = buffer.slice(1);
        skipLf = false;
      }
      const end = buffer.search(/[\r\n]/);
      if (frameSize + (end < 0 ? buffer.length : end) > 256 * 1024) return streamError();
      if (end < 0) {
        if (eof) return streamError(); // A closed socket is not a provider completion marker.
        const next = await reader.read();
        eof = next.done;
        buffer += decoder.decode(next.value, { stream: !eof });
        continue;
      }
      const line = buffer.slice(0, end);
      skipLf = buffer[end] === '\r';
      buffer = buffer.slice(end + 1);
      frameSize += end + 1;
      if (!line) {
        const result = parse(data.join('\n'));
        data = [];
        event = '';
        frameSize = 0;
        if (result) pending.push(result);
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      } else if (line.startsWith('event:')) {
        event = line.slice(6).replace(/^ /, '');
      }
    }
  }

  return new ReadableStream({
    async pull(controller) {
      const result = await nextEvent().catch(streamError);
      controller.enqueue(encoder.encode(`event: ${result.event}\ndata: ${JSON.stringify(result.data)}\n\n`));
      if (result.event !== 'delta' && result.event !== 'source') {
        controller.close();
        await reader.cancel().catch(() => {});
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}
