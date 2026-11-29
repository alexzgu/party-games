// What a pack is shared to the Community library with, chosen on the screen that saves it, in
// every game: the description (shown and editable, never taken from the request), and Private,
// which keeps the pack out of Community. A review that would publish (library.ts `sharesOnSave`)
// shows it as one line above Save (ShareLine.svelte, rendered by Triage.svelte); the line marks
// the choice as on screen while it shows (`onScreen`) and records, each time it renders, the
// description it shows and the content it shows it for (`seen`), and only a value read then can
// publish (`value`): exactly that description, for exactly that content. The save stamps the
// pack's content with it (`stamp`), then writes its marks and shares it (`saved`), so nothing goes
// out that was not on screen. A choice belongs to one review of one pack: it starts afresh with a
// new review or run (`reset`) and for another destination pack.
import type { PackGameId } from '../app.config';
import { libraryOn, markWizardSave, neutralDescription, ownDescription, passedSoFar, sharesOnSave, shareWizardPack, cleanDescription, type ShareMarks, type ShareValue, type WizardShare } from './library';
import { described } from './content';
import { ownPack } from './packfile';
import { lastShared } from './shareLog.svelte';

/** The pack a save adds to: its marks, and its description (an already shared pack's is its public one). */
export interface ShareTarget extends ShareMarks { blurb: string }

export interface ShareSource {
  /** The pack the save adds to, or null for a new pack; read each time, so a changed pick follows. */
  target?: () => ShareTarget | null;
  /**
   * The content the line describes, as `packPrint` of the pack as saved (a pack editor's Share);
   * read each time the line renders. None: a review, whose save gives the content (`saved`).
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

  /** Saving now would publish the pack: the line shows. */
  get shows(): boolean { return sharesOnSave(this.game, this.byPass, this.target); }

  /** The pack added to was shared before, so the library has a copy a switch to Private cannot take back. */
  get wasShared(): boolean {
    const t = this.target;
    return !!t && (t.shared === true || !!lastShared(this.game, t.id));
  }

  /** The pack added to is shared already, so saving sends all of it, not only what this review adds. */
  get updates(): boolean { return this.target?.shared === true; }

  /**
   * The field's text: what was typed, else the pack's own description (an already shared pack's
   * public one, or one the player wrote: `ownDescription`), else the neutral one; never the request.
   */
  get text(): string {
    const typed = this.#mine()?.typed ?? null;
    if (typed !== null) return typed;
    const t = this.target;
    const own = t ? (t.shared === true ? t.blurb.trim() : ownDescription(t.blurb)) : '';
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
   * `pack`'s content as saved after the review (`made`: a new pack, else the one added to): when
   * saving publishes it and the line is on screen, the description there becomes its own (the one
   * it had is kept as `about`, for the wizard). Its marks are never set here: the save keeps the
   * stored ones, and `saved` writes the review's.
   */
  stamp<P extends ShareTarget>(pack: P, made: boolean): P {
    const v = this.#for(pack.id, made);
    if (v.private || !v.shown || !sharesOnSave(this.game, this.byPass, made ? null : this.#stored(pack))) return pack;
    return described(pack, v.description);
  }

  /**
   * The value for a save of pack `id` (`made`: a new one): the line's own only when the line
   * describes that pack (a new pack while no pack is picked, else the picked one). A save into
   * another pack (Spectrum's "+ pack" beside a line for a new one) gets neither its Private nor
   * its description, and is never published: that pack's own line was never on screen.
   */
  #for(id: string, made: boolean): WizardShare & ShareValue {
    const v = this.value;
    const t = this.#from.target?.() ?? null;
    return (made ? !t : t?.id === id) ? v : { ...v, private: false, shown: false };
  }

  /**
   * Right after the save of `ids` (a pack, or the parts it was split into): writes the marks the
   * review chose (library.ts `markWizardSave`), then shares each when this save publishes it and
   * the line on screen describes it (`shareWizardPack`, `#for`), bound to the content this save
   * wrote (read here, before anything else can change it). A pack whose save failed is not on
   * this phone, so it is neither marked nor sent; only an upload that lands marks one shared.
   */
  saved(ids: string | readonly string[], made: boolean): Promise<boolean[]> {
    const list = [ids].flat();
    // The parts a too-long pack was split into go as the pack does.
    const v = this.#for(list[0] ?? '', made);
    return Promise.all(list.map((id) => {
      const pack = ownPack(this.game, id);
      if (!pack) return false;
      markWizardSave(this.game, id, v);
      return shareWizardPack(this.game, pack, v, made);
    }));
  }
}
