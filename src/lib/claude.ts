// Live generation ("Fizzwick the Wizard" to players), straight from the phone. Three ways in: a
// Claude key an invite link (or Settings) stored on the phone, called directly over fetch + SSE; a
// ChatGPT or Gemini key typed in Settings, called directly (providers.ts); or the session token the magic
// words earned, sent to the wizard server (wizardServer.ts), which holds its own keys: first its
// provider-neutral /v1/generate, and when an older server has none, its /v1/messages.
import { settings, saveSettings } from './settings.svelte';
import { ANTHROPIC_WEB_TOOL, canFallBack, modelFor, SERVER_MAX_TOKENS, tierOf, WIZARD_BETAS, type WizardTier } from './wizard';
import { SERVER_TROUBLE, WIZARD_SERVER } from './wizardServer';
import { liftName } from './wizardAsk';
import {
  lastWebLeft, markGenerateMissing, markWebMissing, modelOf, ProviderError, sseEvents, streamGemini, streamOpenAI, streamOpenAIResponses, streamWorkerGenerate,
  WebVerifyUnavailable, webVerifyMissing, WorkerGenerateUnavailable, type StreamEnd,
} from './providers';
import { anthropicSources, type WebSource } from './webSources';
import { NOT_HERE, route } from './wizardRoute';

export const ANTHROPIC_MESSAGES = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01';

export class ClaudeError extends Error {}

export { route, viaPass, hasKey, WANTS, NOT_HERE } from './wizardRoute';
export type { Route } from './wizardRoute';
export { cleanItem } from './cleanItem';
export { WebVerifyUnavailable } from './providers';

/** False while the wizard server is known unable to check the web (re-tried after 10 minutes); a phone's own Claude or ChatGPT key always can, a Gemini key never. */
export function canWebVerify(): boolean {
  const way = route(true);
  return way ? way.kind !== 'pass' || !webVerifyMissing() : !route();
}
/** Web searches the wizard server last said are left (x-wizard-web-left), or null. */
export const webVerifyLeft = (): number | null => lastWebLeft();

/**
 * The wizard's words for an API status, or null to fall through to the general cases. `reason`
 * is the wizard server's `x-wizard-reason` header (401: expired, revoked, invalid; 429: phone,
 * party, and none when Anthropic itself is busy; 500: server). Only `revoked` means the words
 * changed; any other refused pass (one signed with a replaced server key, say) just needs the
 * words said again.
 */
export function statusMessage(status: number | undefined, pass: boolean, reason: string | null = null): string | null {
  if (pass && reason === 'web_off') return 'Web checking is switched off on this wizard server.';
  if (pass && reason === 'web_private') return 'Private packs never go to web search.';
  if (pass && reason === 'web') return "Fizzwick's web searches are used up for now. Try again later.";
  if (pass && reason === 'provider') return "The AI picked in Settings can't do this one here. Pick Auto in Settings, under Wizard.";
  if (pass && status === 401 && reason === 'expired') return "Fizzwick's pass expired. Say the magic words again.";
  if (pass && status === 401 && reason === 'revoked') return 'The magic words have changed. Ask the host for the new ones.';
  if (pass && status === 401) return 'Fizzwick forgot this phone. Say the magic words again.';
  if (pass && status === 500 && reason === 'server') return SERVER_TROUBLE;
  if (pass && status === 429 && reason === 'phone') return 'Fizzwick needs a nap: this phone has had its share of magic today. Try again tomorrow.';
  // Only the server's own `party` reason means the allowance is used up; any other 429 is Anthropic busy.
  if (pass && status === 429 && reason === 'party') return "Fizzwick needs a nap: the party's wizard allowance is used up for now. Try again later.";
  if (status === 401) return "Fizzwick's magic stopped working on this phone. In Settings, send him away, then say the magic words again.";
  if (status === 429) return 'Fizzwick is swamped. Give him a moment, then try again.';
  if (status === 529 || (status && status >= 500)) return "Fizzwick's crystal ball is overloaded. Try again shortly.";
  return null;
}

/** `pass` is the pass the failed request used ('' for the phone's own key). */
function friendly(err: unknown, pass: string): ClaudeError | WebVerifyUnavailable {
  if (err instanceof ClaudeError || err instanceof WebVerifyUnavailable) return err;
  if (err instanceof ProviderError && err.friendly) return new ClaudeError(err.friendly);
  const status = (err as { status?: number })?.status;
  const reason = (err as { headers?: Headers })?.headers?.get?.('x-wizard-reason') ?? null;
  // The server no longer takes this pass (words changed or removed, or it expired). A newer pass,
  // saved while this request was out, stays.
  if (pass && status === 401 && settings.wizardPass.trim() === pass) {
    settings.wizardPass = '';
    saveSettings();
  }
  const known = statusMessage(status, !!pass, reason);
  if (known) return new ClaudeError(known);
  if (!navigator.onLine) return new ClaudeError('No internet, so no magic. The built-in packs still work offline.');
  const msg = (err as Error)?.message ?? String(err);
  return new ClaudeError('The spell fizzled: ' + (msg.length > 160 ? msg.slice(0, 160) + '…' : msg));
}

/** The most bytes a request body may have on its way to the wizard server (worker/src/validate.ts, MAX_BODY_BYTES). */
export const WIZARD_BODY_MAX = 64 * 1024;

/** What a request too big for the wizard server says, sending nothing. */
export const TOO_MUCH = 'That is too much for one request. Try fewer cards.';

/** One message of a conversation sent to the wizard. */
export interface Turn { role: 'user' | 'assistant'; content: string }

export interface StreamOptions {
  system: string;
  prompt: string;
  /**
   * The whole conversation, in place of the one `prompt` message ("Ask for changes": the first
   * prompt, the list as kept, the change). It always ends with a user message.
   */
  messages?: readonly Turn[];
  /** Called once per completed line of output, as it arrives. */
  onLine: (line: string) => void;
  /** When given, a "Name: …" line (the pack name the prompt asked for) comes here and never to `onLine`. */
  onName?: (name: string) => void;
  signal?: AbortSignal;
  maxTokens?: number;
  /** Called when the reply was cut off by the token limit (its unfinished last line is never handed over). */
  onCut?: () => void;
  /** How hard to try; the stored effort choice (`settings.model`) when not given. */
  tier?: WizardTier;
  /**
   * The request holds a private pack's text. The wizard server then keeps it off any key whose
   * traffic may be shared (a ChatGPT key with data sharing on, say).
   */
  isPrivate: boolean;
  /** Search the web (fact-check web_verify); never falls back to /v1/messages. */
  web?: { maxSearches: number };
  onSource?: (s: WebSource) => void;
}

/** Why a reply ended: finished, or cut off by the token limit. */
export type Stop = 'done' | 'cut';

/**
 * Streams a plain one-item-per-line answer and hands each line over the moment it is
 * complete, so results appear within a second or two instead of after the whole list.
 */
export async function streamLines(opts: StreamOptions): Promise<Stop> {
  const way = route(!!opts.web);
  if (!way && opts.web && route()) throw new WebVerifyUnavailable();
  if (!way) throw new ClaudeError(NOT_HERE);
  const pass = way.kind === 'pass' ? way.pass : '';
  let buffer = '';
  const onLine = opts.onName ? liftName(opts.onLine, opts.onName) : opts.onLine;
  const flush = (final: boolean) => {
    const parts = buffer.split('\n');
    buffer = final ? '' : parts.pop() ?? '';
    for (const p of parts) {
      const line = p.trim();
      if (line) onLine(line);
    }
  };
  const onText = (delta: string) => {
    if (opts.signal?.aborted) return;
    buffer += delta;
    if (delta.includes('\n')) flush(false);
  };
  try {
    const tier = opts.tier ?? tierOf(settings.model);
    const messages = opts.messages ? opts.messages.map((m) => ({ role: m.role, content: m.content })) : [{ role: 'user' as const, content: opts.prompt }];
    // The wizard server takes at most SERVER_MAX_TOKENS; a phone's own key is not capped.
    const maxTokens = pass ? Math.min(opts.maxTokens ?? 8000, SERVER_MAX_TOKENS) : opts.maxTokens ?? 8000;
    const common = { system: opts.system, messages, maxTokens, onText, signal: opts.signal };
    const web = opts.web ? { web: { max_searches: opts.web.maxSearches } } : {};
    let end: StreamEnd;
    if (way.kind === 'openai' && opts.web) {
      end = await streamOpenAIResponses({ ...common, key: way.key, model: modelOf('openai', tier), maxSearches: opts.web.maxSearches, onSource: opts.onSource });
    } else if (way.kind === 'openai') {
      end = await streamOpenAI({ ...common, key: way.key, model: modelOf('openai', tier) });
    } else if (way.kind === 'gemini') {
      end = await streamGemini({ ...common, key: way.key, model: modelOf('gemini', tier) });
    } else if (way.kind === 'pass') {
      try {
        const isPrivate = opts.isPrivate ?? true;
        // Gemini never searches the web, so the server picks who does.
        const provider = opts.web && settings.provider === 'gemini' ? 'auto' : settings.provider;
        const body = { tier, provider, private: isPrivate, system: opts.system, messages, max_tokens: maxTokens, stream: true, ...web };
        // The wizard server refuses a body over its limit: one that big is never sent.
        if (bytes(body) > WIZARD_BODY_MAX) throw new ClaudeError(TOO_MUCH);
        end = await streamWorkerGenerate({ ...common, pass, tier, provider, isPrivate, web: opts.web, onSource: opts.onSource });
      } catch (err) {
        if (!(err instanceof WorkerGenerateUnavailable)) throw err;
        // A web check never falls back to /v1/messages, which cannot search.
        if (opts.web) {
          if (err.unreachable && !navigator.onLine) throw err;
          markWebMissing();
          throw new WebVerifyUnavailable();
        }
        // An older wizard server: the same request through its Anthropic-only /v1/messages.
        end = await streamAnthropic(opts, common, pass, tier);
        // /v1/generate never connected, yet /v1/messages on the same server answered: it is the
        // path that is missing, not the network. Offline, the fallback throws first and nothing is marked.
        if (err.unreachable && !opts.signal?.aborted) markGenerateMissing();
      }
    } else {
      end = await streamAnthropic(opts, common, '', tier);
    }
    if (opts.signal?.aborted) return 'done';
    // A reply cut off by a limit ends mid-line: that half line is never an item.
    if (end === 'cut') buffer = '';
    flush(true);
    if (end === 'refusal') throw new ClaudeError('Fizzwick refused that one. Try asking for something else.');
    if (end === 'cut') opts.onCut?.();
    return end;
  } catch (err) {
    if (opts.signal?.aborted) return 'done';
    throw friendly(err, pass);
  }
}

const bytes = (body: unknown) => new TextEncoder().encode(JSON.stringify(body)).length;

/** Maps an Anthropic mid-stream error type to an HTTP status so `statusMessage` words it consistently. */
function anthropicStreamStatus(type: unknown): number {
  if (type === 'authentication_error') return 401;
  if (type === 'rate_limit_error') return 429;
  if (type === 'overloaded_error') return 529;
  return 500;
}

/** Extracts an error message from an Anthropic JSON error body, falling back to `HTTP <status>`. */
async function anthropicErrorText(res: Response): Promise<string> {
  try {
    const parsed = JSON.parse(await res.text());
    const err = parsed?.error as { message?: unknown } | string | undefined;
    const msg = typeof err === 'string' ? err : err?.message ?? parsed?.message;
    if (typeof msg === 'string' && msg) return msg;
  } catch {
    /* non-JSON error body */
  }
  return `HTTP ${res.status}`;
}

/** The Claude Messages API over plain fetch + SSE: with the phone's own key, or `pass` through the wizard server's /v1/messages. */
async function streamAnthropic(
  opts: StreamOptions,
  common: { system: string; messages: { role: 'user' | 'assistant'; content: string }[]; maxTokens: number; onText: (delta: string) => void },
  pass: string,
  tier: WizardTier,
): Promise<StreamEnd> {
  if (pass && opts.web) throw new WebVerifyUnavailable();
  // The stored choice when it is this tier's (so legacy picks keep their model), else the tier's model.
  const stored = modelFor(settings.model);
  const model = tierOf(stored) === tier ? stored : modelOf('anthropic', tier);
  const useFallback = !pass && canFallBack(model);
  const body = {
    model,
    max_tokens: common.maxTokens,
    // Lists like these need speed more than deep reasoning.
    output_config: { effort: 'low' as const },
    // A phone's own key may fall back to another model; the wizard server allows no
    // fallback, so each request it pays for is one model run.
    // Haiku has no server-side fallback, so it never asks for one.
    ...(useFallback ? { fallbacks: 'default' as const } : {}),
    system: common.system,
    messages: common.messages,
    stream: true as const,
    ...(opts.web && { tools: [{ type: ANTHROPIC_WEB_TOOL, name: 'web_search', max_uses: opts.web.maxSearches } as const] }),
  };
  // The wizard server refuses a body over its limit: one that big is never sent. Every route's
  // own budget keeps well inside it; this holds for any input those budgets let through.
  if (pass && bytes(body) > WIZARD_BODY_MAX) throw new ClaudeError(TOO_MUCH);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
    ...(pass ? { authorization: `Bearer ${pass}` } : { 'x-api-key': settings.apiKey.trim() }),
    ...(useFallback ? { 'anthropic-beta': WIZARD_BETAS.join(',') } : {}),
  };
  const res = await fetch(pass ? `${WIZARD_SERVER}/v1/messages` : ANTHROPIC_MESSAGES, {
    method: 'POST',
    signal: opts.signal,
    headers,
    body: JSON.stringify(body),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  });
  if (opts.signal?.aborted) {
    await res.body?.cancel().catch(() => {});
    return 'done';
  }
  if (!res.ok || !res.body) throw new ProviderError(await anthropicErrorText(res), res.status, res.headers);
  let stopReason: string | null = null;
  let sawStop = false;
  for await (const { event, data } of sseEvents(res.body, opts.signal)) {
    if (opts.signal?.aborted) break;
    if (!data) continue;
    let parsed: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(data);
      if (v && typeof v === 'object') parsed = v as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!parsed) continue;
    const type = typeof parsed.type === 'string' ? parsed.type : event;
    if (type === 'error' || parsed.error) {
      const err = parsed.error as { type?: unknown; message?: unknown } | undefined;
      const msg = typeof err?.message === 'string' ? err.message : typeof parsed.message === 'string' ? parsed.message : 'Anthropic stopped with an error.';
      throw new ProviderError(msg, anthropicStreamStatus(err?.type), res.headers);
    }
    if (opts.onSource) {
      for (const s of anthropicSources(parsed)) opts.onSource(s);
    }
    if (type === 'content_block_delta') {
      const delta = parsed.delta as { type?: unknown; text?: unknown } | undefined;
      if (delta?.type === 'text_delta' && typeof delta.text === 'string' && delta.text) common.onText(delta.text);
    } else if (type === 'content_block_start') {
      const block = parsed.content_block as { type?: unknown; text?: unknown } | undefined;
      if (block?.type === 'text' && typeof block.text === 'string' && block.text) common.onText(block.text);
    } else if (type === 'message_delta') {
      const delta = parsed.delta as { stop_reason?: unknown } | undefined;
      if (typeof delta?.stop_reason === 'string') stopReason = delta.stop_reason;
    } else if (type === 'message_stop') {
      sawStop = true;
      break;
    }
  }
  if (!sawStop && !opts.signal?.aborted) {
    throw new ProviderError('The stream ended before finishing.', 502, res.headers);
  }
  if (stopReason === 'max_tokens' || stopReason === 'model_context_window_exceeded' || stopReason === 'pause_turn') return 'cut';
  return stopReason === 'refusal' ? 'refusal' : 'done';
}
