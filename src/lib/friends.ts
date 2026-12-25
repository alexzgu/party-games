// The friends playing on this phone: one list for every game that passes it round (Inn Co Hear Ant,
// Brain Freeze, Odd One Out, Copycat), so a name typed once is in all of them. Names taken off the
// list are kept a while ("away"), to bring back with one tap. The state is in friends.svelte.ts.

export interface Friends {
  /** Playing now, in the order the phone goes round. */
  now: string[];
  /** Taken off the list, the latest first. */
  away: string[];
}

/** The most any of the games seats. */
export const FRIENDS_MAX = 12;
/** Names remembered after they were taken off, the oldest forgotten first. */
export const AWAY_MAX = 16;
const NAME_MAX = 18;
/** The lists the games kept apart before there was one. */
export const OLD_LISTS = ['quick:players', 'odd:players', 'gibberish:players', 'copycat:players'] as const;

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const has = (list: readonly string[], n: string): boolean => list.some((x) => same(x, n));
/** A name nobody typed ("Player 3"): not worth bringing back. */
const unnamed = (n: string): boolean => /^player \d+$/i.test(n);

/** A stored list: real names only, each once. */
export function readNames(x: unknown, max = FRIENDS_MAX): string[] {
  const out: string[] = [];
  for (const n of Array.isArray(x) ? x : []) {
    if (typeof n === 'string' && n.trim() !== '' && n.length <= NAME_MAX && !has(out, n) && out.length < max) out.push(n);
  }
  return out;
}

/** The stored list; the first time, the longest of the games' old ones, with everyone else from them a tap away. */
export function readFriends(raw: unknown, old: readonly unknown[] = []): Friends {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const now = readNames((raw as Friends).now);
    return { now, away: readNames((raw as Friends).away, AWAY_MAX).filter((n) => !has(now, n)) };
  }
  const lists = old.map((l) => readNames(l));
  const now = lists.reduce((best, l) => (l.length > best.length ? l : best), []);
  return { now, away: readNames(lists.flat().filter((n) => !has(now, n) && !unnamed(n)), AWAY_MAX) };
}

/**
 * The list after a game's own went from `before` to `after`. A game carrying on with the players it
 * started with may list others, so only what changed there counts: names added, taken off or corrected.
 */
export function follow(f: Friends, before: readonly string[], after: readonly string[]): Friends {
  const gone = before.filter((n) => !after.includes(n));
  const came = after.filter((n) => !before.includes(n));
  let now = [...f.now];
  let away = [...f.away];
  // One name for another in the same place: the same person, spelled differently.
  const renamed = gone.length === 1 && came.length === 1 && before.indexOf(gone[0]) === after.indexOf(came[0]);
  const at = renamed ? now.findIndex((n) => same(n, gone[0])) : -1;
  if (at >= 0) {
    now = now.filter((n, i) => i === at || !same(n, came[0])).map((n) => (same(n, gone[0]) ? came[0] : n));
  } else {
    if (!renamed) {
      now = now.filter((n) => !has(gone, n));
      away = [...gone.filter((n) => !unnamed(n)), ...away.filter((n) => !has(gone, n))];
    }
    now = [...now, ...came.filter((n) => !has(now, n))].slice(0, FRIENDS_MAX);
  }
  return { now, away: readNames(away.filter((n) => !has(now, n)), AWAY_MAX) };
}

/** Who can join `names` with a tap: friends playing in the other games, then those taken off. */
export const missing = (f: Friends, names: readonly string[]): string[] =>
  [...f.now.filter((n) => !unnamed(n)), ...f.away].filter((n) => !has(names, n));
