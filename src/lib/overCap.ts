// When Fizzwick wrote more than the player's cap: how many to leave out, and "Auto", which keeps
// the first ones of each list as he ordered them (he is asked to put his best first). No model call.

/** The cap of each list ("all" for a one-list game), how items say which list, and how counts read. */
export interface CapRule<T> {
  caps: Record<string, number>;
  kindOf?: (t: T) => string;
  /** "40 prompts and 160 answers"; a one-list game just shows the number. */
  describe?: (counts: Record<string, number>) => string;
}

const ALL = 'all';
const kind = <T>(r: CapRule<T>, t: T) => r.kindOf?.(t) ?? ALL;

/** How many of each list `items` hold. */
export function countsOf<T>(items: readonly T[], r: CapRule<T>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of items) out[kind(r, t)] = (out[kind(r, t)] ?? 0) + 1;
  return out;
}

/** How many kept items are over the cap, summed over the lists. */
export function overBy<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, r: CapRule<T>): number {
  const kept = countsOf(items.filter((t) => !dropped.has(keyOf(t))), r);
  return Object.entries(kept).reduce((n, [k, c]) => n + Math.max(0, c - (r.caps[k] ?? Infinity)), 0);
}

/** "Auto": the dropped marks with every kept item past its list's cap dropped too, the first ones kept. */
export function autoDrop<T>(items: readonly T[], dropped: ReadonlySet<string>, keyOf: (t: T) => string, r: CapRule<T>): Set<string> {
  const next = new Set(dropped);
  const seen: Record<string, number> = {};
  for (const t of items) {
    const k = keyOf(t);
    if (next.has(k)) continue;
    const c = (seen[kind(r, t)] = (seen[kind(r, t)] ?? 0) + 1);
    if (c > (r.caps[kind(r, t)] ?? Infinity)) next.add(k);
  }
  return next;
}

const told = <T>(r: CapRule<T>, counts: Record<string, number>) =>
  r.describe ? r.describe(counts) : String(Object.values(counts).reduce((n, c) => n + c, 0));

/** "Fizzwick made 84. Your cap is 60." */
export const overLine = <T>(items: readonly T[], r: CapRule<T>): string => `Fizzwick made ${told(r, countsOf(items, r))}. Your cap is ${told(r, r.caps)}.`;

/** While choosing: "Leave out 24 more". */
export const leaveOutLine = (n: number): string => `Leave out ${n} more`;

/**
 * Whether the cap holds saving back: items are over it and "Keep all" was not tapped for this list
 * (`keptAllAt`: how many were on screen then; more coming in ends it).
 */
export const capHolds = (over: number, keptAllAt: number, onScreen: number): boolean => over > 0 && keptAllAt !== onScreen;
