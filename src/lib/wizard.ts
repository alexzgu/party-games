// Fizzwick the Wizard is how players see live generation. How hard he tries picks the model.
// Imported by the wizard server too (worker/src), so it stays free of browser-only imports.

/** How hard the wizard tries, whichever provider answers: each provider maps it to a model of its own. */
export type WizardTier = 'fast' | 'thorough';

/** The Claude model behind each tier, shared by the phone and the wizard server so they never drift. */
export const ANTHROPIC_MODELS = { fast: 'claude-sonnet-5-5', thorough: 'claude-opus-5-5' } as const satisfies Record<WizardTier, string>;

/** The ChatGPT model behind each tier by default (the wizard server's OPENAI_MODEL_* vars may override it). */
export const OPENAI_MODELS = { fast: 'gpt-5.4-mini', thorough: 'gpt-5.4' } as const satisfies Record<WizardTier, string>;

/**
 * The Gemini model behind each tier by default (the wizard server's GEMINI_MODEL_* vars may
 * override it). The Thorough one works only with a Google key that has billing on.
 */
export const GEMINI_MODELS = { fast: 'gemini-helium', thorough: 'gemini-4-neon' } as const satisfies Record<WizardTier, string>;

/** OpenAI models that take `reasoning_effort`: the o-series reasoners and GPT-5. */
export const OPENAI_REASONING = /^(?:o[134]|gpt-5)/;

/** Server-side web search tools for fact-checks (web_verify), shared by the phone and the wizard server. */
export const ANTHROPIC_WEB_TOOL = 'web_search_20250305';
export const OPENAI_WEB_TOOL = 'web_search';

export const EFFORTS = [
  // Model-only Fast vs. Thorough toggle. `fallback`: server-side fallback when overloaded.
  { id: ANTHROPIC_MODELS.fast, emoji: '⚡', label: 'Fast', hint: 'Quick ideas, ready in seconds.', fallback: true },
  { id: ANTHROPIC_MODELS.thorough, emoji: '🔮', label: 'Thorough', hint: 'Full beard power — his best ideas, takes a bit longer.', fallback: true },
] as const;

/** Older models still accepted by the worker for cached phones, but no longer shown in the UI. */
export const LEGACY_MODELS = ['claude-haiku-5-5'] as const;

export const DEFAULT_MODEL = ANTHROPIC_MODELS.thorough;

/** The model to use for a stored choice; legacy Haiku maps to Fast, anything unknown gets the default. */
export function modelFor(stored: string): string {
  if (stored === 'claude-haiku-5-5') return ANTHROPIC_MODELS.fast;
  return EFFORTS.some((e) => e.id === stored) ? stored : DEFAULT_MODEL;
}

/** Whether a request for `model` may ask for server-side fallback. */
export function canFallBack(model: string): boolean {
  return EFFORTS.some((e) => e.id === model && e.fallback);
}

/** The API betas `streamLines` turns on with a phone's own key (the wizard server takes none). */
export const WIZARD_BETAS = ['server-side-fallback-2026-07-01'] as const;

/** The most output tokens the wizard server lets one request ask for. */
export const SERVER_MAX_TOKENS = 8000;

/** The tier behind a stored Claude model choice (legacy Haiku and Sonnet are Fast; anything unknown gets the default's). */
export function tierOf(model: string): WizardTier {
  return modelFor(model) === ANTHROPIC_MODELS.thorough ? 'thorough' : 'fast';
}
