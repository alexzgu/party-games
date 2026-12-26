import { load, save } from './storage';
import { DEFAULT_MODEL } from './wizard';
import type { PackView } from './packList';
import { farRead } from './farRead';
import { PROVIDER_CHOICES, type WizardProvider } from './providers';

export interface Settings {
  sound: boolean;
  haptics: boolean;
  /** Anthropic API key for live generation, stored by the host's invite link. Stays on this device only. */
  apiKey: string;
  /** Session token from the wizard server after the magic words (wizardServer.ts). Never an API key; never in an invite link. */
  wizardPass: string;
  /** Which provider's key the wizard uses ('auto': a Claude key, then ChatGPT, then Gemini, then the magic words). This device only. */
  provider: WizardProvider;
  /** The player's own OpenAI (ChatGPT) API key, typed in Settings. Stays on this device only; never in an invite link. */
  openaiApiKey: string;
  /** The player's own Google Gemini API key, typed in Settings. Stays on this device only; never in an invite link. */
  geminiApiKey: string;
  /** The model behind the wizard's effort choice (one of `EFFORTS` in wizard.ts). */
  model: string;
  /** Heads Down.: how a scored word shows. 'edge' lights the edge on the side picked; 'screen' flashes the whole screen. */
  headsDownFeedback: 'edge' | 'screen';
  /** Colour scheme; 'system' follows the phone. */
  theme: 'system' | 'light' | 'dark';
  /** How every game's pack list on setup shows its packs. */
  packView: PackView;
  /** "Got it" tapped on the note under Fizzwick's results (wizardNote.ts): it never shows again on this phone. */
  wizardNoteSeen: boolean;
  /** Display: the size of all text (Small/Normal/Large), except text read from across the room. */
  textSize: TextSize;
  /** Display: padding and gaps across the app; 'compact' takes about a third of the height out. */
  spacing: Spacing;
  /** Locally learn frequently used game settings to use as defaults and suggestions. */
  learnPrefs: boolean;
  /** Holiday lights and snow on the main menu, in season (festive.ts). */
  festive: boolean;
  /** Where Fizzwick waits: a bubble to drag around, the top bar, or nowhere (components/fizz/). */
  fizzwick: FizzPlace;
  /** Asks on the main menu when a new version is ready (update.ts). Off: this version stays until "Update" in Settings. */
  updatePrompt: boolean;
}

export const FIZZ_PLACES = ['bubble', 'header', 'off'] as const;
export type FizzPlace = (typeof FIZZ_PLACES)[number];

export const TEXT_SIZES = ['small', 'normal', 'large'] as const;
export const SPACINGS = ['compact', 'normal'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export type Spacing = (typeof SPACINGS)[number];

/** What a player who never chose gets: small text and compact spacing. */
export const DISPLAY_DEFAULT = { textSize: 'small', spacing: 'compact' } as const satisfies { textSize: TextSize; spacing: Spacing };
type DisplayKey = keyof typeof DISPLAY_DEFAULT;

/** A stored value this version does not know (or none) reads as the default. */
const pick = <T extends string>(allowed: readonly T[], v: unknown, fallback: T): T => (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const textSizeOf = (v: unknown): TextSize => pick(TEXT_SIZES, v, DISPLAY_DEFAULT.textSize);
export const spacingOf = (v: unknown): Spacing => pick(SPACINGS, v, DISPLAY_DEFAULT.spacing);

/**
 * Stored settings carry `display: 2` once they hold only display choices the player made. Before,
 * every save wrote both, so an older "normal" (the default then) is no sign of a choice and reads as
 * the default now; any other older value was picked by hand and is kept. index.html repeats this.
 */
const STORES_CHOICES = 2;
/** The display settings the player picked themselves (Settings > Display): the only ones stored. */
const chosen = new Set<DisplayKey>();

const DEFAULTS: Settings = {
  sound: true,
  haptics: true,
  apiKey: '',
  wizardPass: '',
  provider: 'auto',
  openaiApiKey: '',
  geminiApiKey: '',
  model: DEFAULT_MODEL,
  headsDownFeedback: 'edge',
  theme: 'dark',
  packView: 'tiles',
  wizardNoteSeen: false,
  learnPrefs: true,
  festive: true,
  updatePrompt: true,
  fizzwick: 'bubble',
  ...DISPLAY_DEFAULT,
};

function stored(): Settings {
  // Read without the defaults first: a display value missing from storage is no choice.
  const { display, ...raw } = load<Partial<Settings> & { display?: unknown }>('settings', {});
  const read = { textSize: textSizeOf(raw.textSize), spacing: spacingOf(raw.spacing) };
  for (const k of Object.keys(DISPLAY_DEFAULT) as DisplayKey[]) {
    if (read[k] === raw[k] && (display === STORES_CHOICES || read[k] !== 'normal')) chosen.add(k);
  }
  const keys = { apiKey: str(raw.apiKey), wizardPass: str(raw.wizardPass), openaiApiKey: str(raw.openaiApiKey), geminiApiKey: str(raw.geminiApiKey), provider: pick(PROVIDER_CHOICES, raw.provider, DEFAULTS.provider), fizzwick: pick(FIZZ_PLACES, raw.fizzwick, DEFAULTS.fizzwick) };
  return { ...DEFAULTS, ...raw, ...keys, textSize: chosen.has('textSize') ? read.textSize : DISPLAY_DEFAULT.textSize, spacing: chosen.has('spacing') ? read.spacing : DISPLAY_DEFAULT.spacing };
}

export const settings = $state<Settings>(stored());

/** Stores the settings; the display ones only where the player picked them (`choose`), so a new default reaches everyone else. */
export function saveSettings(): void {
  const s: Partial<Settings> & { display: number } = { ...$state.snapshot(settings), display: STORES_CHOICES };
  for (const k of Object.keys(DISPLAY_DEFAULT) as DisplayKey[]) if (!chosen.has(k)) delete s[k];
  save('settings', s);
}

/** The player picked this display setting themselves (Settings > Display): kept from now on, whatever the default becomes. */
export function choose(key: DisplayKey): void {
  chosen.add(key);
  saveSettings();
}

/** Puts the chosen colour scheme on <html data-theme>, following the phone when 'system'. */
export function applyTheme(): void {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#120d24');
}

/** Puts the display choices on <html> (data-text, data-density), where tokens.css turns them into
 *  sizes for every screen at once. On a screen read from across the room (farRead) the text stays
 *  Normal. App.svelte calls it whenever the screen or the settings change; index.html does the same
 *  from storage before the first paint. */
export function applyDisplay(path: string, root: { dataset: DOMStringMap } = document.documentElement): void {
  root.dataset.text = farRead(path) ? 'normal' : textSizeOf(settings.textSize);
  root.dataset.density = spacingOf(settings.spacing);
}
