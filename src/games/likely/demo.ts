// Fixed screens for `#/likely/host?demo=<key>` and `#/likely/join?demo=<key>`: every phase without a room.
// `vote-long` and `reveal-full` show the longest a prompt may be (80 characters) and a full room of
// twelve with 20-character names; `tie` a shared top.
import type { Past, Phase, Scored, Tally } from './logic';
import type { View } from './view';

const prompt = 'become a cult leader completely by accident';
const longest = 'accidentally start a ten-year feud with the neighbors over a misdelivered pizza';
const full: Scored[] = ['Christopher Halloway', 'Jacqueline Westbrook', 'Kensington Blackwood', 'Bartholomew Winthrop',
  'Alexandria Fairbanks', 'Dominique Ashborough', 'Evangeline Pemberton', 'Fitzgerald Thornbury', 'Gwendolyn Rutherford',
  'Maximilian Blackmore', 'Penelope Fitzwilliam', 'Constantine Ashworth'].map((name, i) => ({ pid: `f${i}`, name, score: 12 - i }));
const five: Scored[] = [['a', 'Jules'], ['b', 'Cam'], ['c', 'Rae'], ['d', 'Sage'], ['e', 'Theo']].map(([pid, name], i) => ({ pid, name, score: [7, 6, 6, 4, 3][i] }));
const results: Past[] = [
  { prompt: 'forget their own birthday', top: ['Cam'], votes: 3 },
  { prompt: 'text the wrong person', top: ['Jules', 'Rae'], votes: 2 },
  { prompt, top: ['Sage'], votes: 4 },
];
const counts = (ps: Scored[], vs: number[]) => ps.map((p, i) => ({ pid: p.pid, votes: vs[i] ?? 0 }));
const tallies: Record<string, Tally> = {
  reveal: { counts: counts(five, [3, 1, 1, 0, 0]), top: ['a'] },
  tie: { counts: counts(five, [2, 2, 1, 0, 0]), top: ['a', 'b'] },
  'reveal-full': { counts: counts(full, [4, 2, 2, 1, 1, 1, 1]), top: ['f0'] },
};
const phases: Phase[] = ['lobby', 'vote', 'reveal', 'over'];
const aliases: Record<string, Phase> = { 'lobby-empty': 'lobby', wait: 'lobby', voted: 'vote', paused: 'vote', tie: 'reveal', 'vote-long': 'vote', 'reveal-full': 'reveal' };
const big = (key: string) => key === 'vote-long' || key === 'reveal-full';

export function demo(key: string, phone: boolean): View {
  const phase = phases.find((p) => p === key) ?? aliases[key] ?? 'lobby';
  const over = phase === 'over';
  const people = big(key) ? full : five;
  const v: View = {
    phase, at: 3, n: over ? 10 : 3, count: 10, paused: key === 'paused',
    left: phase === 'vote' ? 14_000 : phase === 'reveal' ? 7_000 : null, total: phase === 'vote' ? 20_000 : 10_000,
    players: key === 'lobby-empty' ? [] : people.map(({ pid, name }) => ({ pid, name })),
  };
  if (phone) v.score = 2;
  if (over) return { ...v, standings: five, results };
  if (phase === 'lobby') return v;
  v.prompt = big(key) ? longest : prompt;
  if (phase === 'vote') v.voted = big(key) ? ['f2', 'f3', 'f7'] : key === 'voted' ? ['a', 'c', 'd'] : ['c', 'd'];
  if (phase === 'reveal') v.tally = tallies[key] ?? tallies.reveal;
  if (phone && (key === 'voted' || phase === 'reveal')) v.mine = key === 'reveal-full' ? 'f0' : 'a';
  return v;
}
