// Pack shapes and helpers shared without loading the built-in packs.
import { gameName } from '../app.config';
import type { GameId, PackGameId } from '../app.config';
import type { CoverSpec } from './coverShape';
import type { Secret } from '../games/salad/words';

export type PackTransferGameId = PackGameId | 'salad';

/** What a pack saved on this phone carries beside its content; pack files never carry it. */
export interface PackMeta {
  /** The player's own pack, not an edit of a built-in. */
  custom?: boolean;
  /** When the pack was made (ISO date or time); built-ins without one count as the oldest. */
  added?: string;
  /** Shared to the Community library: by the wizard (src/lib/library.ts `markWizardSave`) or with Share. */
  shared?: boolean;
  /** Kept on this phone only: never shared, by the wizard or by hand, and never marked `shared`. */
  private?: boolean;
  /** Imported from the Community library, so it is someone else's shared pack and never shared again from here. */
  fromLibrary?: boolean;
  /** The Community pack it was imported from (packs imported before this was kept have none). */
  communityId?: string;
  /**
   * What the pack is about, kept on this phone for the wizard (Add more, Fix): what the player
   * asked Fizzwick for when he made it, or the description it had before sharing put another in
   * `blurb`. Never shared and never in a pack file; a content save never drops or changes it
   * (`putAll`).
   */
  about?: string;
  /**
   * A designed cover on its way in with a pack read from a file or Community: saving the pack
   * (packfile.ts) moves it to the pictures (packThumbs.svelte.ts); it is never stored here.
   */
  cover?: CoverSpec;
}

/** The description a pack has until the player writes one: the game's name only ("A Heads Down. pack"). */
export const neutralDescription = (game: GameId): string => `A ${gameName(game)} pack`;

/**
 * A description an older version made from the player's request ("Conjured by Fizzwick: …"):
 * never the player's own, so it is never written to a file or shared; the next save moves it to
 * `about` (`putAll`).
 */
export const madeFromRequest = (blurb: string): boolean => /^\s*conjured by fizzwick\b/i.test(blurb);

/** What such a description says the pack is about: the request after "Conjured by Fizzwick:". */
export const requestIn = (blurb: string): string => blurb.trim().replace(/^conjured by fizzwick:?\s*/i, '').trim();

/** A pack's Community marks: Private, or shared, or neither. */
export type Marks = Pick<PackMeta, 'shared' | 'private'>;

/** The marks as stored: a private pack is never marked shared. */
export const marksOf = (x: Marks): Marks => (x.private === true ? { private: true } : x.shared === true ? { shared: true } : {});

/** `x` described as `blurb`, the description it had before kept as `about` the first time it changes. */
export function described<X extends { blurb?: unknown; about?: string }>(x: X, blurb: string): X {
  const was = typeof x.blurb === 'string' ? x.blurb : '';
  const prior = madeFromRequest(was) ? requestIn(was) : was;
  const about = x.about ?? (prior.trim() && prior !== blurb ? prior : undefined);
  return { ...x, blurb, ...(about ? { about } : {}) };
}

/** The description the wizard reads a pack by: what it was about before sharing renamed it, else its description. */
export const aboutText = (p: { blurb: string; about?: string }): string => p.about ?? p.blurb;

export interface WordDeck extends PackMeta { id: string; name: string; emoji: string; blurb: string; words: string[] }
export interface Spectrum { left: string; right: string }
export interface SpectrumPack extends PackMeta { id: string; name: string; blurb: string; cards: Spectrum[] }
export interface GibberishCard { phrase: string; answer: string; hint: string }
export interface GibberishPack extends PackMeta { id: string; name: string; blurb: string; cards: GibberishCard[] }
export interface QuizClue { clue: string; answer: string }
/** One column of a Big Board: its clues run easiest (top row) to hardest. */
export interface QuizCategory { name: string; clues: QuizClue[] }
export interface QuizBoard extends PackMeta { id: string; name: string; blurb: string; categories: QuizCategory[] }

/** Age for sorting packs by Newest/Oldest: ms since epoch, 0 when unknown. */
export const packAge = (p: { added?: string }): number => (p.added ? Date.parse(p.added) || 0 : 0);

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'pack';
}

/** Case- and space-insensitive dedupe that keeps the first spelling seen. */
export function dedupe(words: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of words) {
    const t = w.trim().replace(/\s+/g, ' ');
    const k = t.toLowerCase();
    if (t && !seen.has(k)) { seen.add(k); out.push(t); }
  }
  return out;
}

// Don't Say It (taboo): each card is a word to describe and the five words the describer may not say.
export interface TabooCard { word: string; banned: string[] }
export interface TabooPack extends PackMeta { id: string; name: string; blurb: string; cards: TabooCard[] }

// Brain Freeze: "Name 3 …" prompts, stored without the lead-in ("things you'd find in a fridge").
export interface QuickPack extends PackMeta { id: string; name: string; blurb: string; prompts: string[] }

// Snark Tank: prompts players write funny answers to ("The worst thing to hear from your pilot").
/** A final for three-line duels: a prompt that asks for three things, and the house's own three lines. */
export interface SnarkFinal { prompt: string; house: [string, string, string] }
export interface SnarkPack extends PackMeta {
  id: string; name: string; blurb: string; prompts: string[];
  /** Prompt → a stock answer for "Suggest" (sent untouched, it earns half points). */
  safety?: Record<string, string>;
  /** Finals for three-line duels. */
  finals?: SnarkFinal[];
}

export interface SaladPack extends PackMeta { id: string; name: string; blurb: string; secrets: Secret[] }

// Doodle Brawl: titles for fighters ("World's okayest roommate").
export interface BrawlPack extends PackMeta { id: string; name: string; blurb: string; titles: string[] }

/** Sketchy packs: things to draw (Draw & guess) and lines that can start a chain (Telephone). */
export interface SketchPack extends PackMeta { id: string; name: string; blurb: string; words: string[]; ideas: string[] }

/** Bad Hand packs: prompt cards (each `___` is a blank; none means a question) and answer cards. */
export interface HandPack extends PackMeta { id: string; name: string; blurb: string; prompts: string[]; answers: string[] }

/** Would You Rather packs: what follows "Would you rather", two choices joined by "or" ("be able to fly or be invisible"). */
export interface RatherPack extends PackMeta { id: string; name: string; blurb: string; prompts: string[] }

/** Most Likely To packs: what follows "Who's most likely to", without the "?" ("forget their own birthday"). */
export interface LikelyPack extends PackMeta { id: string; name: string; blurb: string; prompts: string[] }

/**
 * Smarty Pants packs: multiple-choice questions, each one line of six parts split by " | ":
 * category | question | the right answer | three wrong answers (games/trivia/rules.ts).
 */
export interface TriviaPack extends PackMeta { id: string; name: string; blurb: string; questions: string[] }
