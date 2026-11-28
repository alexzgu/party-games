// The most items a player lets Fizzwick write ("Up to 60 words"), on every make and Add more
// screen: a whole number, or no cap. Fizzwick is never given a number to hit: he writes as many
// good ones as the request supports, under a soft ceiling (`aboutFor`), and when he writes more
// than the cap the review lets the player choose which to leave out (overCap.ts).

/** A cap: the most items, or null for none. */
export type Cap = number | null;

/** A screen's cap control: where it starts, the least, the most −/+ reach, the step, and the most one run can carry. */
export interface CapRange { start: number; min: number; max: number; step: number; most: number }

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

/** What the control says: "Up to 60 words", or "Up to: any words". */
export const capLabel = (v: Cap, noun: string): string => (v === null ? `Up to: any ${noun}` : `Up to ${v} ${noun}`);

/**
 * The most items a reply can safely carry: `tokens` of output at `perItem` tokens an item (its
 * share of any other lists included), three quarters of it for room, in tens, at most CAP_MAX.
 */
export const mostFor = (tokens: number, perItem: number): number => Math.min(CAP_MAX, Math.floor((tokens * 0.75) / perItem / 10) * 10);

/** The soft ceiling Fizzwick is given: about 1.5 × the cap, up to the next 10; with no cap, the most a reply can carry. */
export const aboutFor = (cap: Cap, most: number): number => (cap === null ? most : Math.min(most, Math.ceil((cap * 1.5) / 10) * 10));

/**
 * The prompt's line on how many: as many good ones as the request supports, best first, under a
 * ceiling that is never a target. `what` names them ("cards"); `ceiling` counts them ("90 cards").
 */
export const amountLine = (what: string, ceiling: string): string =>
  `Write as many good ${what} as the request supports, and only good ones: stop when the quality would drop rather than padding the list. Put your best first. Write no more than about ${ceiling}.`;

/**
 * The least a change request writes back (wizardChange.ts `parts` floor): as many as were on
 * screen, kept and dropped, up to the cap; a list kept past the cap is never shrunk by it.
 */
export const changeFloor = (cap: Cap, onScreen: number): number => (cap === null ? onScreen : Math.min(cap, onScreen));

/** A one-list game's rule for the review (overCap.ts): its cap, or none. */
export const capRule = (cap: Cap): { caps: Record<string, number> } | null => (cap === null ? null : { caps: { all: cap } });
