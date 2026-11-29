// The most items a player lets Fizzwick write ("Up to 60 words"), on every make and Add more
// screen: a whole number, or no cap. With a cap Fizzwick is told to write up to the cap plus a
// small spare for lines that fail the game's rules (`upToFor`), strongest first, stopping early
// rather than padding; the review keeps the first ones up to the cap and shows the rest crossed
// out (overCap.ts). With no cap he is given the game's usual range for one batch (`usualFor`), and
// the review's "More" asks for another.

/** A cap: the most items, or null for none. */
export type Cap = number | null;

/** A screen's cap control: where it starts (the game's default), the least, the most −/+ reach, the step, and the most one run can carry. */
export interface CapRange {
  start: number; min: number; max: number; step: number; most: number;
  /** The range told with no cap, when half to one and a half times `start` is too wide for the game. */
  usual?: { low: number; high: number };
}

/** The most anyone may type: the Community library's limit for one list of a pack (libraryShape.ts `itemsMax`). */
export const CAP_MAX = 400;

/** − : one step down, never below the least; from no cap, the most −/+ reach. */
export const capDown = (v: Cap, r: CapRange): number => (v === null ? r.max : Math.max(r.min, v - r.step));

/** + : one step up; at or past the most −/+ reach, no cap. */
export const capUp = (v: Cap, r: CapRange): Cap => (v === null || v >= r.max ? null : Math.min(r.max, v + r.step));

/** A typed cap: a whole number from the least to CAP_MAX, else `last` as it was. */
export function capTyped(text: string, last: Cap, r: CapRange): Cap {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return last;
  const n = Number(t);
  return n >= r.min && n <= CAP_MAX ? n : last;
}

/** What every make screen's button says: "✨ Make up to 60", or with no cap "✨ Make words". */
export const makeLabel = (v: Cap, noun: string): string => (v === null ? `✨ Make ${noun}` : `✨ Make up to ${v}`);

/** What the control says: "Up to 60 words", or "Up to: any words". */
export const capLabel = (v: Cap, noun: string): string => (v === null ? `Up to: any ${noun}` : `Up to ${v} ${noun}`);

/**
 * The most items a reply can safely carry: `tokens` of output at `perItem` tokens an item (its
 * share of any other lists included), three quarters of it for room, in tens, at most CAP_MAX.
 */
export const mostFor = (tokens: number, perItem: number): number => Math.min(CAP_MAX, Math.floor((tokens * 0.75) / perItem / 10) * 10);

/** With a cap, the most Fizzwick is told to write: the cap and a spare of 15%, at most 8 more, never past what a reply carries. */
export const upToFor = (cap: number, most: number): number => Math.min(most, Math.ceil((cap * 115) / 100), cap + 8);

/** In fives, at least 5. */
const fives = (n: number) => Math.max(5, Math.round(n / 5) * 5);

/** With no cap, the usual range for one batch: about half to one and a half times the game's default, under what a reply carries. */
export function usualFor(start: number, most: number): { low: number; high: number } {
  const high = Math.min(fives(start * 1.5), most);
  return { low: Math.min(fives(start / 2), high), high };
}

/** How many one run asks for: up to `upTo` with a cap, or the usual range with none; `limit` is the most the stream hands over. */
export type Amount =
  | { cap: number; upTo: number; limit: number }
  | { cap: null; low: number; high: number; limit: number };

/** The usual range of a screen: its own `usual` (each end under what a reply carries) or `usualFor`. */
function usualOf(r: CapRange): { low: number; high: number } {
  if (!r.usual) return usualFor(r.start, r.most);
  const high = Math.min(r.usual.high, r.most);
  return { low: Math.min(r.usual.low, high), high };
}

/** The amount for a cap on a screen with range `r`: with no cap the stream takes up to what a reply carries. */
export const amountFor = (cap: Cap, r: CapRange): Amount =>
  cap === null ? { cap: null, ...usualOf(r), limit: r.most } : { cap, upTo: upToFor(cap, r.most), limit: upToFor(cap, r.most) };

/** A fixed amount with no spare: exactly `n` handed over at most (a run with no cap control, or a change's own counts). */
export const exactly = (n: number): Amount => ({ cap: n, upTo: n, limit: n });

/**
 * The prompt's line on how many. `what` names the items ("words"); a game with several lists
 * passes `tell`, which says a main-list count with the others' share ("23 prompts and 92 answers").
 */
export function amountLine(a: Amount, what: string, tell?: (n: number) => string): string {
  if (a.cap !== null) return `Write up to ${tell ? tell(a.upTo) : `${a.upTo} ${what}`}. Put the strongest first. Stop early rather than pad: fewer good ones beat a full list.`;
  const usual = tell ? `from ${tell(a.low)} to ${tell(a.high)}` : `between ${a.low} and ${a.high}`;
  return `Write as many strong ${what} as genuinely fit the request: usually ${usual}. Put the strongest first, and stop before the quality drops.`;
}

/**
 * The least a change request writes back (wizardChange.ts `parts` floor): as many as were on
 * screen, kept and dropped, up to the cap; a list kept past the cap is never shrunk by it.
 */
export const changeFloor = (cap: Cap, onScreen: number): number => (cap === null ? onScreen : Math.min(cap, onScreen));

/** A one-list game's rule for the review (overCap.ts): its cap, or none. */
export const capRule = (cap: Cap): { caps: Record<string, number> } | null => (cap === null ? null : { caps: { all: cap } });
