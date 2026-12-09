// The name of a pack on a make page's review screen, in every game: for Fizzwick's packs it starts
// as the request's first few words, takes the name he suggests, and once the player types in it,
// nothing replaces it while that pack is on screen ("More" and "Try again" included). A typed name
// belongs to the pack it was typed for: a run started in another way (paste, by hand, wizard) or
// with other words is a new pack, and starts afresh. A typed name is never replaced: while Fizzwick
// rewrites the pack the field is read-only, and putting an earlier name back (a failed or stopped
// change, Undo) happens only when the player has not typed since that name was on screen. A name
// seeded from elsewhere (a remade pack's source) counts as typed, on the first run and on changes,
// until the player empties the field; it is seeded once for the pack on screen, so an emptied field
// stays empty through More, Top up and changes; going back to the request lets it go, to be seeded
// again. What is saved is what the field shows: its text, or, emptied, the placeholder it shows
// (`placeholder`), never words taken from the request behind the player's back. A name can also be
// typed on the request screen before Fizzwick is asked (`early`): the next wizard run takes it as a
// typed name, so he is not asked for one; it is taken for a new pack, or for the same pack when the
// player changed it since, and an emptied early field there lets a typed name go again.
import { cleanName, cleanRequest, NAME_MAX, nameFrom } from './wizardAsk';

export interface NameSnapshot { value: string; typed: boolean; suggested: boolean; seeded: boolean; for: string | null; typings: number }

export class PackName {
  value = $state('');
  /** What the empty field shows (PackNameField.svelte), and so the name an emptied field saves under. */
  readonly placeholder: string;
  /** Read-only while Fizzwick rewrites the pack ("Ask for changes"). */
  locked = $state(false);
  /** The name typed on the request screen, before the run (`early`); shown by its field. */
  ahead = $state('');
  #typed = $state(false);
  /** How many times the player has typed in the field. */
  #typings = 0;
  #suggested = $state(false);
  /** The name on screen was seeded (`seed`), and the field has not been emptied since. */
  #seeded = $state(false);
  /** The early name was changed since a run last took it. */
  #early = false;
  /** A name was seeded for the pack on screen (emptied since or not): it is never seeded again for it. */
  #sown = false;
  /** The way and the request of the pack on screen ("wizard\u0000pastries"). */
  #for: string | null = null;

  constructor(placeholder = 'My pack') {
    this.placeholder = placeholder;
  }

  /** Whether the next run should ask Fizzwick for a name: the player has not typed one, none was seeded, and he has not given a good one. */
  get wanted(): boolean {
    return !this.#typed && !this.#seeded && !this.#suggested;
  }

  /** The name on screen is Fizzwick's own pick: nobody typed or seeded one. */
  get suggested(): boolean {
    return this.#suggested && !this.#typed && !this.#seeded;
  }

  /** The player typed a name on the request screen, before the run (blank: let Fizzwick name it). */
  early(v: string): void {
    this.ahead = v;
    this.#early = true;
  }

  /**
   * A run starts (`mode`: how the pack is made, e.g. "wizard" or "paste"). A pack made another way
   * or from other words forgets the name typed or suggested before. A name nobody has set yet
   * shows the request's first few words, else `empty` ("" leaves the field to its placeholder).
   */
  begin(mode: string, request: string, empty: string): void {
    const pack = `${mode}\u0000${cleanRequest(request)}`;
    const fresh = pack !== this.#for;
    if (fresh) {
      this.#for = pack;
      this.#typed = false;
      this.#suggested = false;
      this.#seeded = false;
      this.#sown = false;
    }
    if (mode === 'wizard' && (fresh || this.#early)) this.#takeEarly();
    if (this.wanted) this.value = nameFrom(request, empty);
  }

  /** A run takes the early name as typed; emptied since the last run, it lets a typed name go. */
  #takeEarly(): void {
    const n = this.ahead.trim().slice(0, NAME_MAX).trim();
    const changed = this.#early;
    this.#early = false;
    if (n) {
      this.value = n;
      this.#typed = true;
      this.#seeded = false;
      this.#suggested = false;
      this.#typings++;
    } else if (changed && this.#typed) {
      this.#typed = false;
      this.#typings++;
    }
  }

  /** Fizzwick's suggestion: taken only when it is a good name and the player has not typed one (nor was one seeded). */
  suggest(raw: string): void {
    const n = cleanName(raw);
    if (this.#typed || this.#seeded || !n) return;
    this.value = n;
    this.#suggested = true;
  }

  /**
   * A name to start from that is not Fizzwick's (a remade pack's source name), while nobody has set
   * one yet: shown, and held like a typed name (he is not asked for one, on this run or on changes).
   * Once per pack: every later run on it (More, Top up) leaves the field as the player left it.
   */
  seed(name: string): void {
    const n = name.trim().slice(0, NAME_MAX);
    if (!this.wanted || !n || this.#sown) return;
    this.value = n;
    this.#seeded = true;
    this.#sown = true;
  }

  /** The player typed in the field. Emptying a seeded name lets it go: the field is nobody's again. */
  type(value: string): void {
    if (this.locked) return;
    this.value = value;
    this.#typings++;
    const letGo = this.#seeded && !value.trim();
    this.#seeded = this.#seeded && !letGo;
    this.#typed = !letGo;
  }

  /** Makes the field read-only (`on`) or editable again. */
  hold(on: boolean): void {
    this.locked = on;
  }

  /** Back to the request: a name the player typed stays (for this same pack), and shows in the early field; anything else goes. */
  reset(): void {
    this.#sown = false;
    this.#early = false;
    this.ahead = this.#typed ? this.value : '';
    if (this.#typed) return;
    this.#suggested = false;
    this.#seeded = false;
    this.value = '';
  }

  /** A change is asked for: Fizzwick's own name is asked of him again (the old one may no longer fit); a typed or seeded one stays. */
  askAgain(): void {
    if (!this.#typed) this.#suggested = false;
  }

  /** Everything about the name, to put back on Undo or when a change fails. */
  snapshot(): NameSnapshot {
    return { value: this.value, typed: this.#typed, suggested: this.#suggested, seeded: this.#seeded, for: this.#for, typings: this.#typings };
  }

  /** Puts `s` back, unless the player has typed since it was taken: the field then stays theirs. */
  restore(s: NameSnapshot): void {
    if (s.typings !== this.#typings) return;
    this.value = s.value;
    this.#typed = s.typed;
    this.#suggested = s.suggested;
    this.#seeded = s.seeded;
    this.#for = s.for;
  }

  /** The name to save under: what the field shows, its text or else its placeholder (the caller makes it unique). */
  saved(): string {
    return this.value.trim().slice(0, NAME_MAX).trim() || this.placeholder;
  }
}
