// What a pack is shared to the Community library with, chosen on the screen that saves it, in
// every game: the description (shown and editable, never taken from the request), and Private,
// which keeps the pack on this phone. A review that would publish (library.ts `sharesOnSave`)
// shows it as one line above Save (ShareLine.svelte, rendered by Triage.svelte); the save stamps
// the pack with it (`stamp`) and hands its plain value to the share (`value`), so nothing goes out
// that was not on screen.
import type { PackGameId } from '../app.config';
import { afterRun, cleanDescription, libraryOn, neutralDescription, passedSoFar, sharesOnSave, type ShareMarks, type WizardShare } from './library';
import { lastShared } from './shareLog.svelte';

/** The pack a save adds to: its marks, and its description (an already shared pack's is its public one). */
export interface ShareTarget extends ShareMarks { blurb: string }

export interface ShareSource {
  /** The pack the save adds to, or null for a new pack; read each time, so a changed pick follows. */
  target?: () => ShareTarget | null;
  /** Whether everything behind the items on screen went through a pass, when the screen keeps that itself (a Big Board draft's mark). */
  passed?: () => boolean;
  /** False while the items on screen are not Fizzwick's (a pasted list): nothing is shared then. */
  wizard?: () => boolean;
}

export class ShareChoice {
  readonly game: PackGameId;
  /** What the player typed in the description field; null until they type. */
  #typed = $state<string | null>(null);
  /** Private: the pack stays on this phone. */
  isPrivate = $state(false);
  /** Whether every wizard run behind the items on screen went through a pass (`runStarts`). */
  #passed = $state(false);
  readonly #from: ShareSource;

  constructor(game: PackGameId, from: ShareSource = {}) {
    this.game = game;
    this.#from = from;
  }

  /** A wizard run starts with this many items on screen (none: a fresh start). */
  runStarts(onScreen: number): void {
    this.#passed = passedSoFar(this.#passed, onScreen);
  }

  get target(): ShareTarget | null { return this.#from.target?.() ?? null; }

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

  /** The field's text: what was typed, else an already shared pack's own description, else the neutral one. */
  get text(): string {
    if (this.#typed !== null) return this.#typed;
    const t = this.target;
    return t?.shared === true && t.blurb.trim() ? t.blurb : neutralDescription(this.game);
  }
  set text(v: string) { this.#typed = v; }

  /** The field follows the pack again (after a share took what was typed). */
  untype(): void { this.#typed = null; }

  /** What the share sends: the field as cleaned (an emptied one is the neutral description), Private, and the pass rule. */
  get value(): WizardShare {
    return { description: cleanDescription(this.game, this.text), private: this.isPrivate, byPass: this.byPass };
  }

  /**
   * `pack` as saved after the review: its share mark by the pass rule (`afterRun`; `made`: a new
   * pack, else the one added to, with its own marks), then, when saving publishes it, the description
   * on screen as its own, or with Private on, private and unmarked.
   */
  stamp<P extends ShareTarget>(pack: P, made: boolean): P {
    const marked = afterRun(pack, this.byPass, made);
    if (!sharesOnSave(this.game, this.byPass, made ? null : pack)) return marked;
    if (this.isPrivate) {
      const { shared: _, ...rest } = marked;
      return { ...rest, private: true } as P;
    }
    return { ...marked, blurb: this.value.description };
  }
}
