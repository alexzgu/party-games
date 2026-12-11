// "Fix" on one screen (a wizard review, or a saved pack's fix screen): the marked cards, what is
// wrong, one request for all of them (fixCards.ts), each replacement in place of its card with the
// original kept beside it ("New" / "Old"), and Undo for the whole fix. Nothing is saved here: the
// screen saves as it always does. Rules kept here, so no screen can forget them: one writer at a
// time (`running`), leaving the screen stops a fix, a fix that fails or is stopped changes nothing,
// and Undo is offered only while nothing has been changed by hand since.
import { onDestroy } from 'svelte';
import type { PackGameId } from '../app.config';
import { cleanProblem, fixCards, fixMax, type FixContext, type FixGame } from './fixCards';
import { ownPack } from './packfile';

/**
 * Whether a fix may only go to a private route, read at the moment it is sent: private when the
 * screen says so, and, for a saved pack, when the pack as saved now is private or is gone (another
 * tab may have switched it to Private, or deleted it, while this screen was open). Fails closed.
 */
export function fixIsPrivate(screenPrivate: boolean, pack?: { game: PackGameId; id: string }): boolean {
  if (screenPrivate !== false) return true;
  if (!pack?.id) return false;
  try {
    const saved = ownPack(pack.game, pack.id);
    return !saved || saved.private === true;
  } catch {
    return true;
  }
}

/** What a screen hands its fixer. */
export interface FixTarget<T, A> {
  game: FixGame<T, A>;
  context: () => FixContext;
  /** Other packs' items, for games whose items are unique across packs (none: []). */
  others: () => A[];
  items: () => T[];
  setItems: (items: T[]) => void;
  /** The review's dropped marks (a fix screen of a saved pack has none). */
  dropped?: () => Set<string>;
  setDropped?: (keys: Set<string>) => void;
  /** Whether another run on the screen is writing. */
  running?: () => boolean;
  /** The saved pack being fixed, if any: its live Private mark is re-read when a fix is sent (`fixIsPrivate`). */
  pack?: () => { game: PackGameId; id: string } | undefined;
}

/** A card fixed by the last fix: where it is, the card it replaced and the new one, and which shows. */
export interface Fixed<T> { old: T; neu: T; keepNew: boolean; wasDropped: boolean }

interface Snapshot<T> { items: T[]; dropped: Set<string> }

export class CardFix<T, A = T> {
  /** Fix mode: a tap marks a card instead of dropping it. */
  on = $state(false);
  /** Keys of the marked cards. */
  picked = $state<string[]>([]);
  problem = $state('');
  busy = $state(false);
  error = $state('');
  /** The replacements of the fix Undo puts back, by the new card's key while it shows, else the old one's. */
  fixed = $state<Fixed<T>[]>([]);
  /** How many marked cards of the last fix got no usable replacement. */
  failed = $state(0);
  /** The last fix's reply was cut off by the token limit. */
  cut = $state(false);
  /**
   * The last fix changed nothing, and `fixed` (with Undo) is still the fix before it: a fix that
   * brings nothing usable never takes the place of the one Undo puts back.
   */
  earlier = $state(false);
  #t: FixTarget<T, A>;
  #ctrl: AbortController | null = null;
  #before: Snapshot<T> | null = null;
  #after = $state.raw<string | null>(null);

  constructor(target: FixTarget<T, A>) {
    this.#t = target;
    try {
      onDestroy(() => this.stop());
    } catch {
      /* not made inside a component */
    }
  }

  #keyOf = (t: T): string => this.#t.game.keyOf(t);
  #dropped(): Set<string> { return this.#t.dropped?.() ?? new Set(); }
  /** The list as written and its dropped marks, to tell whether anything was changed since a fix. */
  #state(): string { return JSON.stringify([this.#t.items().map((t) => this.#t.game.line(t)), [...this.#dropped()].sort()]); }

  /** The most cards one fix may carry. */
  get max(): number { return fixMax(this.#t.game); }

  get writing(): boolean { return this.busy || !!this.#t.running?.(); }

  get canUndo(): boolean { return !!this.#before && !this.busy && this.#after === this.#state(); }

  /** The fix showing on card `t`, if any (by its key as it stands). */
  fixOf(t: T): Fixed<T> | undefined {
    const k = this.#keyOf(t);
    return this.fixed.find((f) => this.#keyOf(f.keepNew ? f.neu : f.old) === k);
  }

  isPicked(t: T): boolean { return this.picked.includes(this.#keyOf(t)); }

  /** Fix mode on or off; off clears the marks. */
  toggleMode(): void {
    this.on = !this.on;
    if (!this.on) this.picked = [];
  }

  /** Marks or unmarks a card (never past `max`, never while writing). */
  toggle(t: T): void {
    if (this.writing) return;
    const k = this.#keyOf(t);
    if (this.picked.includes(k)) this.picked = this.picked.filter((p) => p !== k);
    else if (this.picked.length < this.max) this.picked = [...this.picked, k];
  }

  /** Pre-selects existing cards by key (preserving order, unique, capped by `max`) and sets `problem`. */
  prefill(keys?: readonly string[], problem?: string): void {
    if (this.writing) return;
    if (keys?.length) {
      const have = new Set(this.#t.items().map((t) => this.#keyOf(t)));
      const seen = new Set<string>();
      const picked: string[] = [];
      for (const k of keys) {
        if (!have.has(k) || seen.has(k)) continue;
        seen.add(k);
        picked.push(k);
        if (picked.length >= this.max) break;
      }
      this.picked = picked;
    }
    if (problem !== undefined) this.problem = cleanProblem(problem);
  }

  /** Sends the marked cards in one request; resolves once the replacements are in place or nothing changed. */
  async send(): Promise<void> {
    if (this.writing || !this.picked.length) return;
    const t = this.#t;
    const items = t.items();
    const dropped = this.#dropped();
    const marks = new Set(this.picked);
    const picked = items.filter((i) => marks.has(this.#keyOf(i)));
    if (!picked.length) { this.picked = []; return; }
    const rest = items.filter((i) => !marks.has(this.#keyOf(i)));
    const kept = rest.filter((i) => !dropped.has(this.#keyOf(i)));
    const off = rest.filter((i) => dropped.has(this.#keyOf(i)));
    const before: Snapshot<T> = { items: $state.snapshot(items) as T[], dropped: new Set(dropped) };
    this.error = '';
    this.cut = false;
    this.busy = true;
    const ctrl = (this.#ctrl = new AbortController());
    try {
      const ctx = t.context();
      const isPrivate = fixIsPrivate(ctx.isPrivate, t.pack?.());
      const got = await fixCards(t.game, { ...ctx, isPrivate, picked, problem: this.problem, kept, dropped: off, others: t.others(), signal: ctrl.signal, onCut: () => (this.cut = true) });
      if (ctrl.signal.aborted) return;
      this.#apply(before, picked, got);
    } catch (e) {
      this.error = (e as Error).message;
    } finally {
      if (this.#ctrl === ctrl) this.#ctrl = null;
      this.busy = false;
    }
  }

  #apply(before: Snapshot<T>, picked: T[], got: (T | null)[]): void {
    const t = this.#t;
    const fixed: Fixed<T>[] = [];
    const byKey = new Map(picked.map((p, i) => [this.#keyOf(p), got[i]]));
    const dropped = new Set(before.dropped);
    const items = before.items.map((i) => {
      const k = this.#keyOf(i);
      const neu = byKey.get(k);
      if (!neu) return i;
      fixed.push({ old: i, neu, keepNew: true, wasDropped: dropped.delete(k) });
      return neu;
    });
    this.failed = got.filter((g) => !g).length;
    this.picked = [];
    this.earlier = !fixed.length && this.fixed.length > 0;
    if (!fixed.length) return;
    this.#before = before;
    this.fixed = fixed;
    t.setItems(items);
    t.setDropped?.(dropped);
    this.#after = this.#state();
  }

  /** "New" or "Old" on a fixed card. */
  keep(f: Fixed<T>, neu: boolean): void {
    if (f.keepNew === neu || this.busy) return;
    const t = this.#t;
    const from = this.#keyOf(f.keepNew ? f.neu : f.old);
    const to = neu ? f.neu : f.old;
    const undoable = this.canUndo;
    t.setItems(t.items().map((i) => (this.#keyOf(i) === from ? to : i)));
    if (f.wasDropped && t.setDropped) {
      const d = new Set(this.#dropped());
      if (neu) d.delete(this.#keyOf(f.old)); else d.add(this.#keyOf(f.old));
      t.setDropped(d);
    }
    this.fixed = this.fixed.map((x) => (x === f ? { ...x, keepNew: neu } : x));
    if (undoable) this.#after = this.#state();
  }

  /** Puts back every card the last fix replaced, as it was. */
  undo(): void {
    if (!this.canUndo || !this.#before) return;
    this.#t.setItems(this.#before.items);
    this.#t.setDropped?.(this.#before.dropped);
    this.#clearFix();
  }

  #clearFix(): void {
    this.#before = null;
    this.#after = null;
    this.fixed = [];
    this.failed = 0;
    this.cut = false;
    this.earlier = false;
  }

  stop(): void { this.#ctrl?.abort(); }

  /** The list was replaced another way (a change, More, Discard): the last fix is settled. */
  settle(): void {
    this.stop();
    this.#clearFix();
    this.picked = [];
    this.error = '';
  }

  /** The problem as it will be sent. */
  get problemSent(): string { return cleanProblem(this.problem); }
}
