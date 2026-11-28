import type { Seat, View } from './view';

/** A player's name in a view. */
export const nameIn = (v: View) => (pid: string) => v.players.find((p) => p.pid === pid)?.name ?? 'A player who left';

/** A name up to its first word with a letter or digit in it: "Maya" for "Maya Lopez", "🤖 Ada" for a bot. */
const firstName = (name: string): string => {
  const words = name.trim().split(/\s+/);
  const i = words.findIndex((w) => /[\p{L}\p{N}]/u.test(w));
  return words.slice(0, i < 0 ? words.length : i + 1).join(' ');
};

/** Each player's name as a vote button shows it: the first name, or the whole name where two players share a first name. */
export function shortNames(players: readonly Seat[]): Map<string, string> {
  const first = players.map((p) => firstName(p.name));
  const key = (s: string) => s.toLowerCase();
  return new Map(players.map((p, i) => [p.pid, first.filter((f) => key(f) === key(first[i])).length > 1 ? p.name : first[i]]));
}

const votes = (n: number) => `${n} ${n === 1 ? 'vote' : 'votes'}`;

/** The reveal's headline: "Maya: 4 votes", "Maya & Sam: 2 votes each", or nobody. */
export function headline(v: View): string {
  const t = v.tally;
  if (!t || !t.top.length) return 'Nobody voted.';
  const n = t.counts[0].votes;
  return `${t.top.map(nameIn(v)).join(' & ')}: ${votes(n)}${t.top.length > 1 ? ' each' : ''}`;
}

/** One player's votes in words: "4 votes". */
export const voteCount = votes;
