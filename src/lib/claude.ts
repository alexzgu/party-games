// Live generation with Claude ("Fizzwick the Wizard" to players), straight from the phone. Two
// ways in: the key an invite link stored on the phone (called directly), or the session token
// the magic words earned, sent to the wizard server (wizardServer.ts), which holds its own key.
// The SDK is imported statically so a background PWA deploy never breaks Generate with a missing
// lazy chunk ("Importing a module script failed").
import Anthropic from '@anthropic-ai/sdk';
import { settings, saveSettings } from './settings.svelte';
import { canFallBack, modelFor, SERVER_MAX_TOKENS, WIZARD_BETAS } from './wizard';
import { SERVER_TROUBLE, WIZARD_SERVER } from './wizardServer';
import { liftName } from './wizardAsk';

export class ClaudeError extends Error {}

/** True when the wizard goes through the server: no key of its own, but the magic words were said. */
export function viaPass(): boolean {
  return !settings.apiKey.trim() && !!WIZARD_SERVER && settings.wizardPass.trim().length > 0;
}

export function hasKey(): boolean {
  return settings.apiKey.trim().length > 0 || viaPass();
}

/** What a make page says above the magic words box when the wizard is not on this phone yet. */
export const WANTS = '🧙 Fizzwick the Wizard can make this for you. Say the magic words the host told you:';

/** What a make page says when the wizard is not on this phone. */
export const NOT_HERE = WIZARD_SERVER
  ? "Fizzwick isn't on this phone yet: say the magic words in Settings."
  : "Fizzwick isn't on this phone yet. Ask the host.";

/** `pass` is the magic-words pass to send to the wizard server, or '' for the phone's own key. */
function client(pass: string) {
  if (!hasKey()) throw new ClaudeError(NOT_HERE);
  if (!pass) return new Anthropic({ apiKey: settings.apiKey.trim(), dangerouslyAllowBrowser: true, maxRetries: 1 });
  return new Anthropic({ apiKey: pass, baseURL: WIZARD_SERVER, dangerouslyAllowBrowser: true, maxRetries: 1 });
}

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
}

/** Why a reply ended: finished, or cut off by the token limit. */
export type Stop = 'done' | 'cut';

/**
 * Streams a plain one-item-per-line answer and hands each line over the moment it is
 * complete, so results appear within a second or two instead of after the whole list.
 */
export async function streamLines(opts: StreamOptions): Promise<Stop> {
  const pass = viaPass() ? settings.wizardPass.trim() : '';
  const anthropic = client(pass);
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
  try {
    const model = modelFor(settings.model);
    const params = {
        model,
        // The wizard server takes at most SERVER_MAX_TOKENS; a phone's own key is not capped.
        max_tokens: pass ? Math.min(opts.maxTokens ?? 8000, SERVER_MAX_TOKENS) : opts.maxTokens ?? 8000,
        // Lists like these need speed more than deep reasoning.
        output_config: { effort: 'low' as const },
        // A phone's own key may fall back to another model; the wizard server allows no
        // fallback, so each request it pays for is one model run.
        // Haiku has no server-side fallback, so it never asks for one.
        ...(pass || !canFallBack(model) ? {} : { betas: [...WIZARD_BETAS], fallbacks: 'default' as const }),
        system: opts.system,
        messages: opts.messages ? opts.messages.map((m) => ({ role: m.role, content: m.content })) : [{ role: 'user' as const, content: opts.prompt }],
      };
    // The wizard server refuses a body over its limit: one that big is never sent. Every route's
    // own budget keeps well inside it; this holds for any input those budgets let through.
    if (pass && new TextEncoder().encode(JSON.stringify({ ...params, stream: true })).length > WIZARD_BODY_MAX) throw new ClaudeError(TOO_MUCH);
    const stream = anthropic.beta.messages.stream(params, { signal: opts.signal });
    stream.on('text', (delta) => {
      buffer += delta;
      if (delta.includes('\n')) flush(false);
    });
    const message = await stream.finalMessage();
    // A reply cut off by a limit ends mid-line: that half line is never an item.
    const cut = message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded';
    if (cut) buffer = '';
    flush(true);
    if (message.stop_reason === 'refusal') throw new ClaudeError('Fizzwick refused that one. Try asking for something else.');
    if (cut) opts.onCut?.();
    return cut ? 'cut' : 'done';
  } catch (err) {
    if (opts.signal?.aborted) return 'done';
    throw friendly(err, pass);
  }
}

/** Strips list markers and quotes Claude sometimes adds despite instructions. */
export function cleanItem(line: string): string {
  return line
    .replace(/^\s*(?:[-*•–—]|\d+[.)])\s+/, '')
    .replace(/^["“']|["”']$/g, '')
    .trim();
}
