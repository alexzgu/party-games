// Live generation ("Fizzwick the Wizard" to players), straight from the phone. Three ways in: a
// Claude key an invite link (or Settings) stored on the phone, called directly with the SDK; a
// ChatGPT key typed in Settings, called directly (providers.ts); or the session token the magic
// words earned, sent to the wizard server (wizardServer.ts), which holds its own keys: first its
// provider-neutral /v1/generate, and when an older server has none, its /v1/messages.
// The SDK is imported statically so a background PWA deploy never breaks Generate with a missing
// lazy chunk ("Importing a module script failed").
import Anthropic from '@anthropic-ai/sdk';
import { settings, saveSettings } from './settings.svelte';
import { canFallBack, modelFor, SERVER_MAX_TOKENS, tierOf, WIZARD_BETAS, type WizardTier } from './wizard';
import { SERVER_TROUBLE, WIZARD_SERVER } from './wizardServer';
import { liftName } from './wizardAsk';
import { modelOf, ProviderError, streamOpenAI, streamWorkerGenerate, WorkerGenerateUnavailable, type StreamEnd } from './providers';

export class ClaudeError extends Error {}

/** Which way a request goes: a phone's own key (Claude or ChatGPT), or the magic-words pass. */
export type Route = { kind: 'anthropic'; key: string } | { kind: 'openai'; key: string } | { kind: 'pass'; pass: string };

/**
 * The way in for the provider chosen in Settings: its own key on this phone first, then the
 * magic-words pass, then the other provider's key. 'auto' takes a Claude key, then a ChatGPT key,
 * then the pass. Null when the wizard is not on this phone.
 */
export function route(): Route | null {
  const claude = settings.apiKey.trim();
  const openai = settings.openaiApiKey.trim();
  const pass = WIZARD_SERVER ? settings.wizardPass.trim() : '';
  const ways: Record<'anthropic' | 'openai' | 'pass', Route | null> = {
    anthropic: claude ? { kind: 'anthropic', key: claude } : null,
    openai: openai ? { kind: 'openai', key: openai } : null,
    pass: pass ? { kind: 'pass', pass } : null,
  };
  const order = settings.provider === 'openai' ? (['openai', 'pass', 'anthropic'] as const)
    : settings.provider === 'anthropic' ? (['anthropic', 'pass', 'openai'] as const)
    : (['anthropic', 'openai', 'pass'] as const);
  for (const k of order) if (ways[k]) return ways[k];
  return null;
}

/** True when the wizard goes through the server: no key of its own for the chosen provider, but the magic words were said. */
export function viaPass(): boolean {
  return route()?.kind === 'pass';
}

export function hasKey(): boolean {
  return route() !== null;
}

/** What a make page says above the magic words box when the wizard is not on this phone yet. */
export const WANTS = '🧙 Fizzwick the Wizard can make this for you. Say the magic words the host told you:';

/** What a make page says when the wizard is not on this phone. */
export const NOT_HERE = WIZARD_SERVER
  ? "Fizzwick isn't on this phone yet: say the magic words in Settings."
  : "Fizzwick isn't on this phone yet. Ask the host.";

/**
 * The wizard's words for an API status, or null to fall through to the general cases. `reason`
 * is the wizard server's `x-wizard-reason` header (401: expired, revoked, invalid; 429: phone,
 * party, and none when Anthropic itself is busy; 500: server). Only `revoked` means the words
 * changed; any other refused pass (one signed with a replaced server key, say) just needs the
 * words said again.
 */
export function statusMessage(status: number | undefined, pass: boolean, reason: string | null = null): string | null {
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
function friendly(err: unknown, pass: string): ClaudeError {
  if (err instanceof ClaudeError) return err;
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
}

/** Why a reply ended: finished, or cut off by the token limit. */
export type Stop = 'done' | 'cut';

/**
 * Streams a plain one-item-per-line answer and hands each line over the moment it is
 * complete, so results appear within a second or two instead of after the whole list.
 */
export async function streamLines(opts: StreamOptions): Promise<Stop> {
  const way = route();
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
    buffer += delta;
    if (delta.includes('\n')) flush(false);
  };
  try {
    const tier = opts.tier ?? tierOf(settings.model);
    const messages = opts.messages ? opts.messages.map((m) => ({ role: m.role, content: m.content })) : [{ role: 'user' as const, content: opts.prompt }];
    // The wizard server takes at most SERVER_MAX_TOKENS; a phone's own key is not capped.
    const maxTokens = pass ? Math.min(opts.maxTokens ?? 8000, SERVER_MAX_TOKENS) : opts.maxTokens ?? 8000;
    const common = { system: opts.system, messages, maxTokens, onText, signal: opts.signal };
    let end: StreamEnd;
    if (way.kind === 'openai') {
      end = await streamOpenAI({ ...common, key: way.key, model: modelOf('openai', tier) });
    } else if (way.kind === 'pass') {
      try {
        const isPrivate = opts.isPrivate ?? true;
        const body = { tier, provider: settings.provider, private: isPrivate, system: opts.system, messages, max_tokens: maxTokens, stream: true };
        // The wizard server refuses a body over its limit: one that big is never sent.
        if (bytes(body) > WIZARD_BODY_MAX) throw new ClaudeError(TOO_MUCH);
        end = await streamWorkerGenerate({ ...common, pass, tier, provider: settings.provider, isPrivate });
      } catch (err) {
        if (!(err instanceof WorkerGenerateUnavailable)) throw err;
        // An older wizard server: the same request through its Anthropic-only /v1/messages.
        end = await streamAnthropic(opts, common, pass, tier);
      }
    } else {
      end = await streamAnthropic(opts, common, '', tier);
    }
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

/** The Claude Messages API through the SDK: with the phone's own key, or `pass` through the wizard server's /v1/messages. */
async function streamAnthropic(
  opts: StreamOptions,
  common: { system: string; messages: { role: 'user' | 'assistant'; content: string }[]; maxTokens: number; onText: (delta: string) => void },
  pass: string,
  tier: WizardTier,
): Promise<StreamEnd> {
  const anthropic = pass
    ? new Anthropic({ apiKey: pass, baseURL: WIZARD_SERVER, dangerouslyAllowBrowser: true, maxRetries: 1 })
    : new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
  // The stored choice when it is this tier's (so legacy picks keep their model), else the tier's model.
  const stored = modelFor(settings.model);
  const model = tierOf(stored) === tier ? stored : modelOf('anthropic', tier);
  const params = {
    model,
    max_tokens: common.maxTokens,
    // Lists like these need speed more than deep reasoning.
    output_config: { effort: 'low' as const },
    // A phone's own key may fall back to another model; the wizard server allows no
    // fallback, so each request it pays for is one model run.
    // Haiku has no server-side fallback, so it never asks for one.
    ...(pass || !canFallBack(model) ? {} : { betas: [...WIZARD_BETAS], fallbacks: 'default' as const }),
    system: common.system,
    messages: common.messages,
  };
  // The wizard server refuses a body over its limit: one that big is never sent. Every route's
  // own budget keeps well inside it; this holds for any input those budgets let through.
  if (pass && bytes({ ...params, stream: true }) > WIZARD_BODY_MAX) throw new ClaudeError(TOO_MUCH);
  const stream = anthropic.beta.messages.stream(params, { signal: opts.signal });
  stream.on('text', common.onText);
  const message = await stream.finalMessage();
  if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') return 'cut';
  return message.stop_reason === 'refusal' ? 'refusal' : 'done';
}

/** Strips list markers and quotes Claude sometimes adds despite instructions. */
export function cleanItem(line: string): string {
  return line
    .replace(/^\s*(?:[-*•–—]|\d+[.)])\s+/, '')
    .replace(/^["“']|["”']$/g, '')
    .trim();
}
