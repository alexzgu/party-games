// A room's next game of questions or prompts (Would You Rather, Most Likely To), pure.

/**
 * A game's items from `pool` (the picked packs' items as they are now, shuffled): ones this room
 * has not asked yet; when fewer are left than the game needs, the room forgets what it asked and
 * carries on with the rest of the picks (*house*). None twice in one game, by `key`; as many as
 * the picks hold, up to `count`. Returns the asked keys still in the picks (none, after
 * forgetting), so the list never outgrows the picks.
 */
export function freshDeal(pool: readonly string[], asked: readonly string[], count: number, key: (s: string) => string): { items: string[]; asked: string[] } {
  const byKey = new Map<string, string>();
  for (const q of pool) if (!byKey.has(key(q))) byKey.set(key(q), q);
  const before = asked.filter((k) => byKey.has(k));
  const fresh = [...byKey.keys()].filter((k) => !before.includes(k)).slice(0, count);
  const forget = fresh.length < count;
  const rest = forget ? [...byKey.keys()].filter((k) => !fresh.includes(k)).slice(0, count - fresh.length) : [];
  return { items: [...fresh, ...rest].map((k) => byKey.get(k)!), asked: forget ? [] : before };
}
