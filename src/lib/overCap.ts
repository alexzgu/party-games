// The review against the player's cap. Over it: each item that lands past its list's cap (the kept
// ones before it counted) is crossed out as it comes, under a divider "Over your cap of 60", with
// "Top 60" (that state) and "Keep all" (none crossed out). Under it, once the run is done: "Got 14
// of 20" with "Top up", which asks for the missing number. No model call for any of it.

/** The cap of each list ("all" for a one-list game; the first is the main list, the one the player set), how items say which list, and how counts read. */
export interface CapRule<T> {
  caps: Record<string, number>;
  kindOf?: (t: T) => string;
  /** "40 prompts and 160 answers"; a one-list game just shows the number. */
  describe?: (counts: Record<string, number>) => string;
}

const ALL = 'all';
const kind = <T>(r: CapRule<T>, t: T) => r.kindOf?.(t) ?? ALL;
/** The list the player's number counts. */
const main = <T>(r: CapRule<T>) => Object.keys(r.caps)[0] ?? ALL;

/** How many of each list `items` hold. */
export function countsOf<T>(items: readonly T[], r: CapRule<T>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of items) out[kind(r, t)] = (out[kind(r, t)] ?? 0) + 1;
  return out;
}

/**
 * The keys among `fresh` (items just arrived) that land past their list's cap: walking the list in
 * order, each kept item counts, and a fresh one that would take its list past its cap is past it.
 */
export function pastCap<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, r: CapRule<T>, fresh: ReadonlySet<string>): string[] {
  const kept: Record<string, number> = {};
  const out: string[] = [];
  for (const t of items) {
    const k = keyOf(t);
    if (dropped.has(k)) continue;
    const c = kind(r, t);
    if (fresh.has(k) && (kept[c] ?? 0) >= (r.caps[c] ?? Infinity)) out.push(k);
    else kept[c] = (kept[c] ?? 0) + 1;
  }
  return out;
}

/**
 * The review's arrivals against the cap: each key is judged once, the first time it is on screen.
 * Only a first run, More or Top up brings arrivals (`byRun`); what a change or a fix puts on screen
 * replaces cards the player already had, so it is never crossed out for the cap (a fixed card
 * comes back kept, and a list kept past the cap is never shrunk by a change).
 */
export class CapArrivals {
  #judged = new Set<string>();

  /** The keys new on screen that land past the cap and are crossed out now (none without a rule or a run). */
  arrive<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, rule: CapRule<T> | null, byRun: boolean): string[] {
    const fresh = new Set(items.map(keyOf).filter((k) => !this.#judged.has(k)));
    for (const k of fresh) this.#judged.add(k);
    return fresh.size && rule && byRun ? pastCap(items, dropped, keyOf, rule, fresh) : [];
  }
}

/** How many more of the main list the cap has room for, the kept ones counted. */
export function roomLeft<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, r: CapRule<T>): number {
  const m = main(r);
  const kept = items.filter((t) => !dropped.has(keyOf(t)) && kind(r, t) === m).length;
  return Math.max(0, (r.caps[m] ?? 0) - kept);
}

/** The main list's cap: "Top 60". */
export const topLabel = <T>(r: CapRule<T>): string => `Top ${r.caps[main(r)]}`;

/** The divider: "Over your cap of 60" ("of 20 prompts and 80 answers" with several lists). */
export const overLine = <T>(r: CapRule<T>): string => `Over your cap of ${r.describe ? r.describe(r.caps) : r.caps[main(r)]}`;

/** Under the cap: "Got 14 of 20" ("Got 14 of 20 prompts" with several lists). */
export function gotLine<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, r: CapRule<T>): string {
  const m = main(r);
  const cap = r.caps[m] ?? 0;
  return `Got ${cap - roomLeft(items, dropped, keyOf, r)} of ${r.describe ? r.describe({ [m]: cap }) : cap}`;
}
