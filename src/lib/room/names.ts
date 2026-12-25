// How the own-phones games tell players' names apart. Two names with the same key look the same on
// a screen, so no two players who may still play (present, or gone and free to come back) hold them.

/** A name as it looks: compatibility forms folded, invisible characters dropped, spaces trimmed and collapsed, case ignored. */
export const nameKey = (name: string): string =>
  name.normalize('NFKC').replace(/\p{Cf}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** The player among `held` whose name looks the same as `name`, if any. */
export const sameName = <P extends { name: string }>(held: readonly P[], name: string): P | undefined => {
  const key = nameKey(name);
  return held.find((p) => nameKey(p.name) === key);
};

/** A name up to its first word with a letter or digit in it: "Maya" for "Maya Lopez", "🤖 Ada" for a bot. */
const firstName = (name: string): string => {
  const words = name.trim().split(/\s+/);
  const i = words.findIndex((w) => /[\p{L}\p{N}]/u.test(w));
  return words.slice(0, i < 0 ? words.length : i + 1).join(' ');
};

/** Each player's name as a vote button or a card table's seat shows it: the first name, or the whole name where two players share a first name. */
export function shortNames(players: readonly { pid: string; name: string }[]): Map<string, string> {
  const first = players.map((p) => firstName(p.name));
  const key = (s: string) => s.toLowerCase();
  return new Map(players.map((p, i) => [p.pid, first.filter((f) => key(f) === key(first[i])).length > 1 ? p.name : first[i]]));
}
