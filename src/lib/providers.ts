// Who answers for Fizzwick, besides the Anthropic SDK in claude.ts: a phone's own ChatGPT or
// Gemini key (called straight from the phone), and the wizard server's provider-neutral /v1/generate. Both
// are plain fetch + a tiny SSE reader, so no SDK is added. Adding a provider later is one entry
// in PROVIDERS plus, if it has a key of its own on the phone, one adapter here.
import { WIZARD_SERVER } from './wizardServer';
import { ANTHROPIC_MODELS, GEMINI_MODELS, OPENAI_MODELS, OPENAI_REASONING, OPENAI_WEB_TOOL, tierOf, type WizardTier } from './wizard';
import { cleanTitle, openaiResponsesEvent, safeSourceUrl, type WebSource } from './webSources';
import { GEMINI_INTERACTIONS, geminiBody, geminiEvent, geminiRefusal } from './gemini';

export { tierOf, type WizardTier };

/** The provider chosen in Settings; 'auto' takes whichever key the phone has (Claude, then ChatGPT, then Gemini). */
export type WizardProvider = 'auto' | 'anthropic' | 'openai' | 'gemini';
export type KeyedProvider = Exclude<WizardProvider, 'auto'>;

export interface ProviderInfo {
  /** What Settings calls it. */
  label: string;
  /** Short name for the provider picker. */
  short: string;
  fast: string;
  thorough: string;
  /** What a key of its own looks like, for the key box. */
  placeholder: string;
}

export const PROVIDERS: Record<KeyedProvider, ProviderInfo> = {
  anthropic: { label: 'Claude (Anthropic)', short: 'Claude', ...ANTHROPIC_MODELS, placeholder: 'sk-ant-…' },
  openai: { label: 'ChatGPT (OpenAI)', short: 'ChatGPT', ...OPENAI_MODELS, placeholder: 'sk-…' },
  gemini: { label: 'Gemini (Google)', short: 'Gemini', ...GEMINI_MODELS, placeholder: 'Key from Google AI Studio' },
};

export const PROVIDER_CHOICES = ['auto', ...(Object.keys(PROVIDERS) as KeyedProvider[])] as const satisfies readonly WizardProvider[];

/** The model `provider` runs for `tier`. */
export const modelOf = (provider: KeyedProvider, tier: WizardTier): string => PROVIDERS[provider][tier];

/** How a streamed reply ended: finished, cut off by the token limit, or refused. */
export type StreamEnd = 'done' | 'cut' | 'refusal';

/**
 * A refused or failed request, shaped like the SDK's errors (`status`, `headers`) so claude.ts
 * words it the same way. `friendly`, when set, is already in the wizard's words.
 */
export class ProviderError extends Error {
  constructor(message: string, readonly status?: number, readonly headers: Headers = new Headers(), readonly friendly?: string) {
    super(message);
  }
}

/**
 * The wizard server has no /v1/generate yet (an older deploy answers 404, and a browser's CORS
 * preflight to it fails outright). claude.ts then sends the request to /v1/messages instead.
 */
export class WorkerGenerateUnavailable extends Error {
  /**
   * `unreachable`: the request never got an answer (a failed CORS preflight looks like no
   * connection). That alone does not prove the path is missing: the phone may be offline. Only a
   * /v1/messages fallback that then answers does (`markGenerateMissing`).
   */
  constructor(readonly unreachable = false) {
    super('The wizard server has no /v1/generate.');
  }
}

/** Web checking cannot run: an older wizard server (no /v1/generate, or a bare 400 for `web`), or web search switched off. */
export class WebVerifyUnavailable extends Error {
  constructor(readonly off = false) {
    super(off ? 'Web checking is switched off on this wizard server.' : 'This wizard server cannot check the web yet.');
  }
}

let webMissingUntil = 0;
let webLeft: number | null = null;
export const webVerifyMissing = (): boolean => Date.now() < webMissingUntil;
/** The last `x-wizard-web-left` header, or null. */
export const lastWebLeft = (): number | null => webLeft;
export function markWebMissing(): void {
  webMissingUntil = Date.now() + RECHECK_MS;
}

/** One message of the conversation. */
export interface ChatTurn { role: 'user' | 'assistant'; content: string }

interface Common {
  system: string;
  messages: readonly ChatTurn[];
  maxTokens: number;
  /** Each piece of text as it arrives. */
  onText: (delta: string) => void;
  signal?: AbortSignal;
  web?: { maxSearches: number };
  onSource?: (s: WebSource) => void;
}

/** Reads a Server-Sent Events body, yielding each event's name ('message' when unnamed) and data. */
export async function* sseEvents(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<{ event: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const stop = () => void reader.cancel().catch(() => {});
  signal?.addEventListener('abort', stop, { once: true });
  let buffer = '';
  let event = '';
  let data: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      // Hold a trailing \r until the next chunk arrives so a split \r\n is never read as two line endings.
      const holdCr = !done && buffer.endsWith('\r');
      const ready = holdCr ? buffer.slice(0, -1) : buffer;
      const lines = ready.split(/\r\n|\r|\n/);
      buffer = done ? '' : (lines.pop() ?? '') + (holdCr ? '\r' : '');
      if (done) lines.push(''); // a last event with no blank line after it still counts
      for (const line of lines) {
        if (line === '') {
          if (data.length) yield { event: event || 'message', data: data.join('\n') };
          event = '';
          data = [];
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':');
          const field = colon < 0 ? line : line.slice(0, colon);
          const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
          if (field === 'event') event = value;
          else if (field === 'data') data.push(value);
        }
      }
      if (done) return;
    }
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
  }
}

const parse = (s: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(s);
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
};

/** The `error.message` (or `message`) of a JSON error body, if there is one. */
async function errorText(res: Response): Promise<string> {
  const body = parse(await res.text().catch(() => ''));
  const err = body?.error as { message?: unknown } | string | undefined;
  const msg = typeof err === 'string' ? err : err?.message ?? body?.message;
  return typeof msg === 'string' && msg ? msg : `HTTP ${res.status}`;
}

export const OPENAI_CHAT = 'https://api.openai.com/v1/chat/completions';
export const OPENAI_RESPONSES = 'https://api.openai.com/v1/responses';

/** A refused ChatGPT request, in the wizard's words where they are known. */
async function openaiError(res: Response): Promise<ProviderError> {
  const msg = await errorText(res);
  if (res.status === 401) return new ProviderError(msg, 401, res.headers, "ChatGPT turned down this phone's key. Check it in Settings, under Own API key.");
  if (res.status === 429 && /quota|billing|credit/i.test(msg)) return new ProviderError(msg, 429, res.headers, "This ChatGPT key is out of credit. Check billing on OpenAI's dashboard.");
  return new ProviderError(msg, res.status, res.headers);
}

/** Streams a reply from OpenAI's Chat Completions with the phone's own key. */
export async function streamOpenAI(opts: Common & { key: string; model: string }): Promise<StreamEnd> {
  const res = await fetch(OPENAI_CHAT, {
    method: 'POST',
    signal: opts.signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.key}` },
    body: JSON.stringify({
      model: opts.model,
      stream: true,
      max_completion_tokens: opts.maxTokens,
      // Lists like these need speed more than deep reasoning (the Claude route asks for low effort too).
      // Only reasoning models take the field (as on the wizard server); others refuse the request.
      ...(OPENAI_REASONING.test(opts.model) && { reasoning_effort: 'low' }),
      messages: [{ role: 'system', content: opts.system }, ...opts.messages.map((m) => ({ role: m.role, content: m.content }))],
    }),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok || !res.body) throw await openaiError(res);
  let end: StreamEnd = 'done';
  let sawDone = false;
  for await (const { data } of sseEvents(res.body, opts.signal)) {
    if (data === '[DONE]') {
      sawDone = true;
      break;
    }
    const chunk = parse(data);
    if (!chunk) continue;
    const err = chunk.error as { message?: string } | undefined;
    if (err) throw new ProviderError(err.message ?? 'ChatGPT stopped with an error.', 500, res.headers);
    const choice = (chunk.choices as { delta?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }[] | undefined)?.[0];
    const text = choice?.delta?.content;
    if (typeof text === 'string' && text) opts.onText(text);
    if (choice?.delta?.refusal || choice?.finish_reason === 'content_filter') end = 'refusal';
    else if (choice?.finish_reason === 'length') end = 'cut';
  }
  if (!sawDone && !opts.signal?.aborted) {
    throw new ProviderError('The stream ended before finishing.', 502, res.headers);
  }
  return end;
}

/** OpenAI's Responses API with the phone's own key and its web search tool (web_verify). */
export async function streamOpenAIResponses(opts: Common & { key: string; model: string; maxSearches: number }): Promise<StreamEnd> {
  const res = await fetch(OPENAI_RESPONSES, {
    method: 'POST',
    signal: opts.signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.key}` },
    body: JSON.stringify({
      model: opts.model,
      stream: true,
      store: false,
      max_output_tokens: opts.maxTokens,
      ...(OPENAI_REASONING.test(opts.model) && { reasoning: { effort: 'low' } }),
      tools: [{ type: OPENAI_WEB_TOOL }],
      max_tool_calls: opts.maxSearches,
      instructions: opts.system,
      input: opts.messages.map((m) => ({ role: m.role, content: m.content })),
    }),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok || !res.body) throw await openaiError(res);
  let end: StreamEnd | null = null;
  for await (const { data } of sseEvents(res.body, opts.signal)) {
    const evt = openaiResponsesEvent(parse(data));
    if (evt.error) throw new ProviderError(evt.error, 500, res.headers);
    if (evt.text) opts.onText(evt.text);
    if (evt.source) opts.onSource?.(evt.source);
    if (evt.stop) { end = evt.stop; break; }
  }
  if (!end && !opts.signal?.aborted) throw new ProviderError('The stream ended before finishing.', 502, res.headers);
  return end ?? 'done';
}

/** A refused Gemini request, in the wizard's words where they are known. */
function geminiError(res: Response, body: string, model: string): ProviderError {
  const { why, message } = geminiRefusal(res.status, body);
  // Google's free keys cannot run the Thorough model at all; which status says so is not documented.
  const paidOnly = model === GEMINI_MODELS.thorough && (why === 'billing' || res.status === 403 || res.status === 404 || res.status === 429);
  const friendly = paidOnly ? "Gemini turned Thorough away. It needs billing on your Google key. If that's on, give him a moment, or try Fast."
    : why === 'key' ? "Gemini turned down this phone's key. Check it in Settings, under Own API key."
    : why === 'billing' ? 'Google wants billing sorted out for this Gemini key. Check it in Google AI Studio.'
    : why === 'quota' ? "This Gemini key has used up today's share. Try again tomorrow."
    : undefined;
  return new ProviderError(message, res.status, res.headers, friendly);
}

/** Streams a reply from Google Gemini with the phone's own key. */
export async function streamGemini(opts: Common & { key: string; model: string }): Promise<StreamEnd> {
  const res = await fetch(GEMINI_INTERACTIONS, {
    method: 'POST',
    signal: opts.signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.key },
    body: JSON.stringify(geminiBody(opts)),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    if (geminiRefusal(res.status, body).why === 'blocked') return 'refusal';
    throw geminiError(res, body, opts.model);
  }
  for await (const { data } of sseEvents(res.body, opts.signal)) {
    const evt = geminiEvent(parse(data));
    if (evt.error) throw new ProviderError(evt.error, 500, res.headers);
    if (evt.text) opts.onText(evt.text);
    if (evt.stop) return evt.stop;
  }
  if (!opts.signal?.aborted) throw new ProviderError('The stream ended before finishing.', 502, res.headers);
  return 'done';
}

/** A phone's /v1/generate is known missing until this time: no request goes there before it. */
let missingUntil = 0;
/** How long a missing /v1/generate is believed before it is tried again (a redeploy adds it). */
const RECHECK_MS = 10 * 60_000;

/**
 * /v1/generate failed like no connection, but the same server's /v1/messages then answered: the
 * server is reachable and only that path is not (an older deploy fails its CORS preflight). Skip
 * it for a while so each request does not pay a failed preflight first.
 */
export function markGenerateMissing(): void {
  missingUntil = Date.now() + RECHECK_MS;
}

/** Forgets that /v1/generate was missing (tests). */
export function forgetGenerateMissing(): void {
  missingUntil = 0;
}

/**
 * Streams a reply through the wizard server's /v1/generate with the magic-words pass. The server
 * picks the provider and model from `tier` and `provider`, and keeps a `private` request off any
 * key whose traffic may be shared. Throws `WorkerGenerateUnavailable` when the server has no
 * /v1/generate, before anything was spent.
 */
export async function streamWorkerGenerate(
  opts: Common & { pass: string; tier: WizardTier; provider: WizardProvider; isPrivate: boolean; server?: string },
): Promise<StreamEnd> {
  if (Date.now() < missingUntil) throw new WorkerGenerateUnavailable();
  if (opts.web && webVerifyMissing()) throw new WebVerifyUnavailable();
  let res: Response;
  try {
    res = await fetch(`${opts.server ?? WIZARD_SERVER}/v1/generate`, {
      method: 'POST',
      signal: opts.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': opts.pass },
      body: JSON.stringify({
        tier: opts.tier,
        provider: opts.provider,
        private: opts.isPrivate,
        system: opts.system,
        messages: opts.messages.map((m) => ({ role: m.role, content: m.content })),
        max_tokens: opts.maxTokens,
        stream: true,
        ...(opts.web && { web: { max_searches: opts.web.maxSearches } }),
      }),
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    // An older server fails the browser's CORS preflight for this path, which looks like no
    // connection at all. /v1/messages is tried next: offline, it fails there too and says so;
    // if it answers, claude.ts marks /v1/generate missing (never here, so offline never does).
    throw new WorkerGenerateUnavailable(true);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => {});
    markGenerateMissing();
    if (opts.web) markWebMissing();
    throw new WorkerGenerateUnavailable();
  }
  const reason = res.headers.get('x-wizard-reason');
  if (opts.provider === 'gemini' && res.status === 400 && !reason) {
    // A wizard server from before Gemini refuses the word itself: let it pick instead.
    const msg = await errorText(res);
    if (/^provider must be/.test(msg)) return streamWorkerGenerate({ ...opts, provider: 'auto' });
    throw new ProviderError(msg, 400, res.headers);
  }
  if (opts.web && ((res.status === 400 && !reason) || reason === 'web_off')) {
    await res.body?.cancel().catch(() => {});
    markWebMissing();
    throw new WebVerifyUnavailable(reason === 'web_off');
  }
  if (!res.ok || !res.body) throw new ProviderError(await errorText(res), res.status, res.headers);
  const left = res.headers.get('x-wizard-web-left');
  if (opts.web && left !== null && /^\d+$/.test(left.trim())) webLeft = Number(left.trim());
  let end: StreamEnd = 'done';
  let sawDone = false;
  for await (const { event, data } of sseEvents(res.body, opts.signal)) {
    const body = parse(data);
    if (event === 'delta') {
      let text: unknown = body ? body.text ?? body.delta : undefined;
      if (text === undefined) {
        try {
          text = JSON.parse(data); // a bare JSON string
        } catch {
          text = data; // plain text
        }
      }
      if (typeof text === 'string' && text) opts.onText(text);
    } else if (event === 'source') {
      const url = safeSourceUrl(body?.url);
      if (url && opts.onSource) {
        const host = new URL(url).hostname.replace(/^www\./, '');
        opts.onSource({ url, title: cleanTitle(body?.title, host), host });
      }
    } else if (event === 'done') {
      sawDone = true;
      const stop = body?.stop ?? body?.stop_reason ?? body?.reason;
      if (stop === 'refusal') end = 'refusal';
      else if (stop === 'cut' || stop === 'max_tokens' || stop === 'length' || stop === 'model_context_window_exceeded') end = 'cut';
      break;
    } else if (event === 'error') {
      // The server's words for a failure after the stream began: a status and its x-wizard-reason.
      const status = typeof body?.status === 'number' ? body.status : 500;
      const headers = new Headers(typeof body?.reason === 'string' ? { 'x-wizard-reason': body.reason } : {});
      throw new ProviderError(typeof body?.message === 'string' ? body.message : 'The wizard server stopped with an error.', status, headers);
    }
  }
  if (!sawDone && !opts.signal?.aborted) {
    throw new ProviderError('The stream ended before finishing.', 502, res.headers);
  }
  return end;
}
