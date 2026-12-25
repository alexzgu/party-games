// Copycat's rules. Every function is pure and returns a new Game; the screen does the timing.
// Passed round: repeat the whole pattern, then add one tap; the pads are the only memory aid.
// Solo: the phone adds the taps and plays the pattern before each go.
export const PADS = 4;
export type Pad = 0 | 1 | 2 | 3;
export const MAX_PLAYERS = 12;
export const MIN_PLAYERS = 2;
export const LIVES = [1, 2, 3] as const;

/**
 * gate: waiting for the player to say they are ready · show: the phone plays the pattern ·
 * repeat: the player taps it back · add: they tap one more · missed: a wrong pad, the right one shown · over.
 */
export type Phase = 'gate' | 'show' | 'repeat' | 'add' | 'missed' | 'over';

export interface Player { name: string; lives: number; /** The longest pattern they repeated. */ best: number }

export interface Game {
  solo: boolean;
  /** The phone plays the pattern before every turn, not only after a miss. */
  remind: boolean;
  players: Player[];
  /** How many lives everyone started with. */
  lives: number;
  /** Whose turn it is. */
  turn: number;
  pattern: Pad[];
  /** How many of the pattern's taps they have repeated. */
  at: number;
  phase: Phase;
  /** The phone plays the pattern once "ready" is tapped. */
  replay: boolean;
  /** The pad tapped by mistake. */
  wrong: Pad | null;
  /** Players out, first out first. */
  out: number[];
}

export interface Options { lives: number; remind: boolean }

const blank = { turn: 0, pattern: [], at: 0, phase: 'gate' as Phase, wrong: null, out: [] };

/** A game for `names`, or a solo one when there are none. */
export function newGame(names: readonly string[], { lives, remind }: Options): Game {
  const solo = names.length === 0;
  const players = (solo ? ['You'] : names).map((name) => ({ name, lives: solo ? 1 : lives, best: 0 }));
  return { ...blank, solo, remind: solo || remind, replay: false, players, lives: solo ? 1 : lives };
}

const anyPad = (rand: () => number): Pad => Math.min(PADS - 1, Math.floor(rand() * PADS)) as Pad;

/** The player is ready. */
export function ready(g: Game, rand: () => number = Math.random): Game {
  if (g.phase !== 'gate') return g;
  const pattern = g.solo && !g.pattern.length ? [anyPad(rand)] : g.pattern;
  const phase: Phase = !pattern.length ? 'add' : g.replay || g.remind ? 'show' : 'repeat';
  return { ...g, pattern, at: 0, phase, replay: false };
}

/** The phone has played the pattern. */
export const shown = (g: Game): Game => (g.phase === 'show' ? { ...g, phase: 'repeat', at: 0 } : g);

export const standing = (g: Game): number[] => g.players.flatMap((p, i) => (p.lives > 0 ? [i] : []));

function after(g: Game): number {
  for (let k = 1; k <= g.players.length; k++) {
    const i = (g.turn + k) % g.players.length;
    if (g.players[i].lives > 0) return i;
  }
  return g.turn;
}

const edit = (g: Game, change: (p: Player) => Player): Player[] => g.players.map((p, i) => (i === g.turn ? change(p) : p));

/** A pad tapped. */
export function tap(g: Game, pad: Pad, rand: () => number = Math.random): Game {
  if (g.phase === 'add') return { ...g, pattern: [...g.pattern, pad], turn: after(g), at: 0, phase: 'gate' };
  if (g.phase !== 'repeat') return g;
  if (pad !== g.pattern[g.at]) {
    const players = edit(g, (p) => ({ ...p, lives: p.lives - 1 }));
    return { ...g, players, phase: 'missed', wrong: pad, out: players[g.turn].lives ? g.out : [...g.out, g.turn] };
  }
  const at = g.at + 1;
  if (at < g.pattern.length) return { ...g, at };
  const players = edit(g, (p) => ({ ...p, best: Math.max(p.best, at) }));
  if (g.solo) return { ...g, players, pattern: [...g.pattern, anyPad(rand)], at: 0, phase: 'show' };
  return { ...g, players, at, phase: 'add' };
}

/** On from a miss: the next player faces the same pattern, played to them once; or it is over. */
export function carryOn(g: Game): Game {
  if (g.phase !== 'missed') return g;
  if (standing(g).length <= (g.solo ? 0 : 1)) return { ...g, phase: 'over' };
  return { ...g, turn: after(g), at: 0, wrong: null, replay: true, phase: 'gate' };
}

/** Who won, once over; null solo. */
export const winner = (g: Game): number | null => (g.phase === 'over' && !g.solo ? standing(g)[0] ?? null : null);

/** Every player, winner first, then the last out before the first out. */
export const places = (g: Game): number[] => [...standing(g), ...[...g.out].reverse()];

/** How long each pad lights while the phone plays the pattern, and the gap after it, in ms: quicker as it grows. */
export function pace(length: number): { lit: number; gap: number } {
  const lit = Math.max(200, 460 - 18 * length);
  return { lit, gap: Math.round(lit * 0.38) };
}

/** A saved game, if it really is one that can go on. */
export function valid(x: unknown): Game | null {
  const g = x as Game | null;
  const int = (n: unknown, min: number, max: number) => Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
  if (!g || typeof g !== 'object' || typeof g.solo !== 'boolean' || typeof g.remind !== 'boolean' || typeof g.replay !== 'boolean' || !int(g.lives, 1, 3)) return null;
  if (!['gate', 'show', 'repeat', 'add', 'missed'].includes(g.phase) || !Array.isArray(g.players) || !Array.isArray(g.pattern) || !Array.isArray(g.out)) return null;
  const n = g.players.length;
  if (g.solo ? n !== 1 : n < MIN_PLAYERS || n > MAX_PLAYERS) return null;
  if (!g.players.every((p) => p && typeof p.name === 'string' && int(p.lives, 0, 3) && int(p.best, 0, 9999)) || !int(g.turn, 0, n - 1)) return null;
  if (!g.pattern.every((p) => int(p, 0, PADS - 1)) || !g.out.every((i) => int(i, 0, n - 1)) || !(g.wrong === null || int(g.wrong, 0, PADS - 1))) return null;
  const inside = g.phase === 'repeat' || g.phase === 'missed';
  return int(g.at, 0, g.pattern.length) && (!inside || g.at < g.pattern.length) && (g.phase !== 'show' || g.pattern.length > 0) && (g.phase !== 'missed' || g.wrong !== null) ? g : null;
}

/** Cleans a typed name and says why it cannot be used, if it cannot. */
export function checkName(raw: string, existing: string[]): { name: string; error: string } {
  const name = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  if (!name) return { name, error: 'Type a name first.' };
  if (existing.some((n) => n.toLowerCase() === name.toLowerCase())) return { name, error: `${name} is already playing.` };
  return { name, error: '' };
}
