// Fizzwick the Wizard is how players see live generation. How hard he tries picks the model.

export const EFFORTS = [
  // Model-only Fast vs. Thorough toggle. `fallback`: server-side fallback when overloaded.
  { id: 'claude-sonnet-5-5', emoji: '⚡', label: 'Fast', hint: 'Quick ideas, ready in seconds.', fallback: true },
  { id: 'claude-opus-5-5', emoji: '🔮', label: 'Thorough', hint: 'Full beard power — his best ideas, takes a bit longer.', fallback: true },
] as const;

/** Older models still accepted by the worker for cached phones, but no longer shown in the UI. */
export const LEGACY_MODELS = ['claude-haiku-5-5'] as const;

export const DEFAULT_MODEL = 'claude-opus-5-5';

/** The model to use for a stored choice; legacy Haiku maps to Fast, anything unknown gets the default. */
export function modelFor(stored: string): string {
  if (stored === 'claude-haiku-5-5') return 'claude-sonnet-5-5';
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

/** How hard the wizard tries, whichever provider answers: each provider maps it to a model of its own. */
export type WizardTier = 'fast' | 'thorough';

/** The tier behind a stored Claude model choice (legacy Haiku and Sonnet are Fast; anything unknown gets the default's). */
export function tierOf(model: string): WizardTier {
  return modelFor(model) === 'claude-opus-5-5' ? 'thorough' : 'fast';
}
