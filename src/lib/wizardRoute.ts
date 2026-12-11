import { settings } from './settings.svelte';
import { WIZARD_SERVER } from './wizardServer';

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
