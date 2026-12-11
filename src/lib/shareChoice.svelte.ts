// What a pack is shared to the Community library with, chosen on the screen that saves it, in
// every game: the description (shown and editable, never taken from the request), and Private,
// which keeps the pack out of Community. Only a new pack is published by its save: a review that
// would publish one (library.ts `sharesOnSave`) shows it as one line above Save (ShareLine.svelte,
// rendered by Triage.svelte); the line marks the choice as on screen while it shows (`onScreen`)
// and records, each time it renders, the description it shows and the content it shows it for
// (`seen`), and only a value read then can publish (`value`): exactly that description, for
// exactly that content. The save stamps the new pack with it (`stamp`), then writes its marks and
// shares it (`saved`), so nothing goes out that was not on screen. A save that adds to one of the
// player's saved packs (Add more, "Save to", Spectrum's "+ pack", Snark Tank's stock answers)
// never sends anything, whatever the pack's marks (`added`): its editor's "Share changes" sends the
// whole pack, with all of it on screen. A pack editor's own line (SharePack.svelte) is bound to the
// pack as that editor shows it (`editorChoice`), which must be the pack as saved. A choice
// belongs to one review of one pack: it starts afresh with a new review or run (`reset`) and for
// another destination pack.
import type { PackGameId } from '../app.config';
import { libraryNote, libraryOn, markWizardSave, neutralDescription, ownDescription, packPrint, passedSoFar, sharesOnSave, shareWizardPack, cleanDescription, type ShareMarks, type ShareValue, type WizardShare } from './library';
import { described, madeFromRequest } from './packTypes';
import { ownPack, type AnyPack } from './packfile';
import { lastShared } from './shareLog.svelte';

/** What a save that added to a pack already shared says: nothing was sent, and how to send it. */
export const SHARE_CHANGES_NOTE = 'Saved. Share changes to update Community.';

/** The pack a save adds to: its marks, and its description (an already shared pack's is its public one). */
export interface ShareTarget extends ShareMarks { blurb: string }

export interface ShareSource {
  /** The pack the save adds to (never published by it), or null for a new pack; read each time, so a changed pick follows. */
  target?: () => ShareTarget | null;
  /**
   * The content the line describes, as `packPrint` of the pack its editor shows (a pack editor's
   * Share: `editorChoice`); read each time the line renders. None: a review, whose save gives the
   * content (`saved`).
   */
  print?: () => string | null;
  /** Whether everything behind the items on screen went through a pass, when the screen keeps that itself (a Big Board draft's mark). */
  passed?: () => boolean;
  /** False while the items on screen are not Fizzwick's (a pasted list): nothing is shared then. */
  wizard?: () => boolean;
}

/** What the player chose on the line, and for which pack (`key`: its id, '' for a new pack). */
interface Chosen { key: string; typed: string | null; private: boolean }

export class ShareChoice {
  readonly game: PackGameId;
  /** What the player typed in the description field (null until they type) and Private, for the pack they chose it for. */
  #chosen = $state<Chosen>({ key: '', typed: null, private: false });
  /** Whether every wizard run behind the items on screen went through a pass (`runStarts`). */
  #passed = $state(false);
  /** How many lines show this choice right now (`onScreen`). */
  #lines = 0;
  /** What the line last rendered: its description, and the content it showed it for (`seen`). */
  #seen = $state<{ text: string; print: string | null } | null>(null);
  readonly #from: ShareSource;

  constructor(game: PackGameId, from: ShareSource = {}) {
    this.game = game;
    this.#from = from;
  }

  /** The pack the line describes: its id, or '' for a new pack. */
  #key(): string { return this.#from.target?.()?.id ?? ''; }

  /** What was chosen, when it was chosen for the pack the line describes now; else nothing (a new destination starts afresh). */
  #mine(): Chosen | null {
    const c = this.#chosen;
    return c.key === this.#key() ? c : null;
  }

  /** A new review starts: nothing typed, Private off, nothing seen (Triage.svelte as it opens, and a fresh run). */
  reset(): void {
    this.#chosen = { key: this.#key(), typed: null, private: false };
    this.#seen = null;
  }

  /** A wizard run starts with this many items on screen (none: a fresh start, so a new review: `reset`). */
  runStarts(onScreen: number): void {
    if (onScreen === 0) this.reset();
    this.#passed = passedSoFar(this.#passed, onScreen);
  }

  /** Private: the pack stays out of Community. */
  get isPrivate(): boolean { return this.#mine()?.private === true; }
  set isPrivate(on: boolean) { this.#chosen = { key: this.#key(), typed: this.#mine()?.typed ?? null, private: on }; }

  /**
   * The line rendered `text` as the description for the content `print` (ShareLine.svelte, each
   * time it renders): what a share then sends, and the content it must still be.
   */
  seen(text: string, print: string | null): void {
    this.#seen = { text, print };
  }

  /** The content the line describes (`ShareSource.print`), or null for a review's. */
  get print(): string | null { return this.#from.print?.() ?? null; }

  /** A line showing this choice is on screen (ShareLine.svelte); call what this returns when it goes. */
  onScreen(): () => void {
    this.#lines++;
    let gone = false;
    return () => {
      if (!gone) this.#lines--;
      gone = true;
    };
  }

  /**
   * The pack the save adds to, with the marks and description it has stored on this phone right
   * now (the screen's copy may be stale: another tab may have shared it or made it private).
   */
  get target(): ShareTarget | null {
    const t = this.#from.target?.() ?? null;
    return t && this.#stored(t);
  }

  /** `t` as stored on this phone now: its marks and description (one not saved here has no marks). */
  #stored(t: ShareTarget): ShareTarget {
    const now = ownPack(this.game, t.id);
    return now ? { id: t.id, blurb: now.blurb, ...(now.shared === true ? { shared: true } : {}), ...(now.private === true ? { private: true } : {}) } : { id: t.id, blurb: t.blurb };
  }

  get byPass(): boolean {
    if (this.#from.wizard && !this.#from.wizard()) return false;
    return libraryOn(this.game) && (this.#from.passed ? this.#from.passed() : this.#passed);
  }

  /** Saving now would publish the pack: a new one through a pass, so the line shows (never on a review that adds to a saved pack). */
  get shows(): boolean { return !this.#from.target?.() && sharesOnSave(this.game, this.byPass); }

  /** The pack the line describes (a pack editor's) was shared before, so the library has a copy a switch to Private cannot take back. */
  get wasShared(): boolean {
    const t = this.target;
    return !!t && (t.shared === true || !!lastShared(this.game, t.id));
  }

  /**
   * The field's text: what was typed, else the pack's own description (an already shared pack's
   * public one, or one the player wrote: `ownDescription`), else the neutral one; never the request.
   */
  get text(): string {
    const typed = this.#mine()?.typed ?? null;
    if (typed !== null) return typed;
    const t = this.target;
    const own = t ? (t.shared === true && !madeFromRequest(t.blurb) ? t.blurb.trim() : ownDescription(t.blurb)) : '';
    return own ? t!.blurb : neutralDescription(this.game);
  }
  set text(v: string) { this.#chosen = { key: this.#key(), typed: v, private: this.isPrivate }; }

  /** The field follows the pack again (after a share took what was typed). */
  untype(): void { this.#chosen = { key: this.#key(), typed: null, private: this.isPrivate }; }

  /**
   * What the share sends: the description the line on screen rendered, as cleaned (an emptied one
   * is the neutral description), and the content it rendered it for (`seen`); Private, the pass
   * rule, and whether a line shows it now.
   */
  get value(): WizardShare & ShareValue {
    const seen = this.#lines > 0 ? this.#seen : null;
    return { description: cleanDescription(this.game, seen?.text ?? this.text), private: this.isPrivate, byPass: this.byPass, shown: this.#lines > 0, print: seen ? seen.print : this.print };
  }

  /**
   * A new pack's content as saved after the review: when saving publishes it and the line is on
   * screen, the description there becomes its own (the one it had is kept as `about`, for the
   * wizard). Its marks are never set here: `saved` writes the review's.
   */
  stamp<P extends ShareTarget>(pack: P): P {
    const v = this.#forNew();
    if (v.private || !v.shown || !sharesOnSave(this.game, this.byPass)) return pack;
    return described(pack, v.description);
  }

  /**
   * The value a new pack's save goes with: the line's own only while the line describes a new pack
   * (no pack picked). A line beside a choice of packs (Spectrum's save step) gives a pack picked
   * instead neither its Private nor its description, and nothing is published for it.
   */
  #forNew(): WizardShare & ShareValue {
    const v = this.value;
    return this.#from.target?.() ? { ...v, private: false, shown: false } : v;
  }

  /**
   * Right after the save of a new pack (`ids`: the pack, or the parts it was split into): writes the
   * marks the review chose (library.ts `markWizardSave`) on every part, then shares the pack when
   * this save publishes it and the line on screen describes it (`shareWizardPack`), bound to the
   * content this save wrote (read here, before anything else can change it). A pack split into
   * parts is never sent by this save, none of it: the line on screen did not describe any one part
   * (each part's editor offers Share). A pack whose save failed is not on this phone, so it is
   * neither marked nor sent; only an upload that lands marks one shared.
   */
  async saved(ids: string | readonly string[]): Promise<boolean[]> {
    const all = [ids].flat();
    const v = this.#forNew();
    for (const id of all) if (ownPack(this.game, id)) markWizardSave(this.game, id, v);
    const pack = all.length === 1 ? ownPack(this.game, all[0]) : undefined;
    return [pack ? await shareWizardPack(this.game, pack, v, true) : false, ...all.slice(1).map(() => false)];
  }

  /**
   * Right after a save that added Fizzwick's items to the player's saved pack `id` (every Add more,
   * "Save to", Spectrum's "+ pack", Snark Tank's stock answers): sends nothing, whatever the pack's
   * marks; it only applies the pass rule (a run not through a pass takes the shared mark off:
   * `markWizardSave`, never Private, which no line here set). A pack still marked shared keeps its
   * mark, now "changed since", and one quiet note says how to send it: its editor's "Share
   * changes", where the whole pack is on screen with its line.
   */
  added(id: string): void {
    if (!ownPack(this.game, id)) return;
    markWizardSave(this.game, id, { description: '', private: false, shown: false, byPass: this.byPass });
    if (ownPack(this.game, id)?.shared === true) libraryNote(SHARE_CHANGES_NOTE);
  }
}

/**
 * A pack editor's Share (SharePack.svelte): the line describes the pack as saved on this phone
 * (`saved`: its marks and description), for the content the editor shows (`shown`, as
 * `packPrint`), which is what a share then checks the saved pack against (library.ts
 * `publishPack`). A save that failed, or a change in another tab the editor has not shown, makes
 * the two differ, and nothing is sent.
 */
export function editorChoice(game: PackGameId, saved: () => AnyPack | undefined, shown: () => AnyPack): ShareChoice {
  return new ShareChoice(game, { target: () => saved() ?? null, print: () => packPrint(game, shown()) });
}
