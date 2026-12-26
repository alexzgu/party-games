// Google Gemini's Interactions API, for the phone (providers.ts) and the wizard server
// (worker/src/providers.ts) alike: what a request looks like and how to read what comes back.
// Pure TS with no browser-only imports. Format: https://aistudio.google.com/docs/streaming.md
//
// Gemini never does web checks here: Google's terms let results from its search be shown only to
// the person who asked, and packs are saved and shared.

/** The stable v1 address. (Google calls the older generateContent one legacy.) */
export const GEMINI_INTERACTIONS = 'https://generativelanguage.googleapis.com/v1/interactions';

/**
 * Thinking counts against the reply limit, and some requests allow only 128 tokens, so every
 * request gets this much on top. The wizard server reserves it too.
 */
export const GEMINI_THINKING_ROOM = 2048;

export interface GeminiAsk {
  model: string;
  system?: string;
  messages: readonly { role: 'user' | 'assistant'; content: string }[];
  maxTokens: number;
}

/** The body of a streamed request. */
export function geminiBody(ask: GeminiAsk): Record<string, unknown> {
  return {
    model: ask.model,
    stream: true,
    store: false, // Google keeps every request for days unless told not to
    ...(ask.system !== undefined && { system_instruction: ask.system }),
    input: ask.messages.map((m) => ({ type: m.role === 'user' ? 'user_input' : 'model_output', content: [{ type: 'text', text: m.content }] })),
    generation_config: {
      max_output_tokens: ask.maxTokens + GEMINI_THINKING_ROOM,
      // Lists like these need speed more than deep reasoning. Only Helium goes below low.
      thinking_level: /^gemini-helium/.test(ask.model) ? 'minimal' : 'low',
    },
  };
}

/** Error codes that mean "I won't answer that", not "something broke". */
const BLOCKED = new Set(['safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked']);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface GeminiEvent { text?: string; stop?: 'done' | 'cut' | 'refusal'; error?: string }

/** One event of the stream. A stream that ends with no `stop` was broken off. */
export function geminiEvent(evt: unknown): GeminiEvent {
  if (!isObject(evt)) return {};
  if (isObject(evt.error)) {
    if (BLOCKED.has(String(evt.error.code))) return { stop: 'refusal' };
    return { error: typeof evt.error.message === 'string' && evt.error.message ? evt.error.message : 'Gemini stopped with an error.' };
  }
  switch (evt.event_type) {
    case 'step.start': {
      // The first words may already be here, before any delta. Thoughts are other step types.
      const step = evt.step;
      if (!isObject(step) || step.type !== 'model_output' || !Array.isArray(step.content)) return {};
      return { text: step.content.map((c) => (isObject(c) && c.type === 'text' && typeof c.text === 'string' ? c.text : '')).join('') };
    }
    case 'step.delta':
      return isObject(evt.delta) && evt.delta.type === 'text' && typeof evt.delta.text === 'string' ? { text: evt.delta.text } : {};
    case 'interaction.completed': {
      const it = isObject(evt.interaction) ? evt.interaction : {};
      if (it.status === 'completed') return { stop: 'done' };
      if (it.status === 'incomplete' || it.status === 'requires_continuation') return { stop: 'cut' };
      const errors = Array.isArray(it.errors) ? it.errors.filter(isObject) : [];
      if (errors.some((e) => BLOCKED.has(String(e.code)))) return { stop: 'refusal' };
      return { error: 'Gemini stopped with an error.' };
    }
    default:
      return {};
  }
}

/** Why a request was refused: a bad key, no billing or credit, quota used up, or the content itself. */
export type GeminiRefusal = 'key' | 'billing' | 'quota' | 'blocked' | null;

/**
 * Reads a failed response. The error body is an object, or a list holding one; a wrong key is
 * documented as 401 but really answers 400 with the reason API_KEY_INVALID (checked 2026-12-25).
 */
export function geminiRefusal(status: number, body: string): { why: GeminiRefusal; message: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch { /* no JSON: the status alone decides */ }
  const holder = Array.isArray(parsed) ? parsed[0] : parsed;
  const err = isObject(holder) && isObject(holder.error) ? holder.error : {};
  const message = typeof err.message === 'string' && err.message ? err.message : `HTTP ${status}`;
  const code = String(err.code ?? '');
  const reasons = Array.isArray(err.details) ? err.details.filter(isObject).map((d) => d.reason) : [];
  const why: GeminiRefusal =
    status === 401 || reasons.includes('API_KEY_INVALID') ? 'key'
    : status === 402 || code === 'failed_precondition' || err.status === 'FAILED_PRECONDITION' ? 'billing'
    : status === 403 ? 'key'
    : status === 429 && code === 'quota_exceeded' ? 'quota'
    : BLOCKED.has(code) ? 'blocked'
    : null;
  return { why, message };
}
