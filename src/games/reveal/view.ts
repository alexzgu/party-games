import { seeded } from '../../lib/pictures/seed';
import { REVEAL_STAGES, type PictureItem, type RevealStyle } from '../../lib/pictures/types';
import { leaderPid } from '../../lib/room/roles';
import { left } from '../../lib/room/table';
import { hintPlaces, shape } from '../sketch/hint';
import { containsSecret } from './logic';
import { onlyHere, stageNow } from './picture';
import {
  DRAW_MS, ROUND_END_MS, assignedDrawers, pictureAt, scoredPlayers,
  type Game, type Note, type PublicGuess, type ScoredPlayer, type Solve,
} from './state';

export type PlayerView = ScoredPlayer & { solved: boolean };
type Summary = {
  at: number;
  left: number | null;
  total: number;
  paused: boolean;
  round: number;
  rounds: number;
  players: PlayerView[];
  timeLeft: number | null;
  leader: PlayerView | null;
  hostPid?: string;
  spectator?: true;
  spectators?: number;
  /** The picture shows on the host's device alone (their own photos, not shared). */
  onHost?: true;
};
type You = { solved: boolean; points: number; isAuthor: boolean; lastNote: Note | null };

export type PhoneView = Summary & (
  | { phase: 'lobby' }
  | { phase: 'draw'; drawPrompt?: string; drawnCount: number }
  | { phase: 'reveal'; stage: number; totalStages: number; hint?: string; wordShape: string;
    you: You; solvedPids: string[]; feed: PublicGuess[] }
  | { phase: 'roundEnd' | 'over'; answer?: string; standings: PlayerView[]; solved: Record<string, Solve> }
);

export type HostView = PhoneView & {
  /** Host-local only. Never use this as a WebRTC payload. */
  picture?: PictureItem;
  style: RevealStyle;
  roundSeed: number;
  paused: boolean;
  stageAt: number | null;
  drawerPids: string[];
  drawnPids: string[];
};

export type ViewOpts = { spectator?: boolean; spectators?: number; online?: ReadonlySet<string>; /** This device runs the room, or plays on it. */ here?: boolean };

export const phoneLeader = (g: Game, online?: ReadonlySet<string>) =>
  leaderPid(g.players, g.kicked, undefined, online);

export function phoneView(g: Game, now: number, pid?: string, opts?: ViewOpts): PhoneView {
  const item = pictureAt(g);
  const protectedText = (text: string) => containsSecret(g, text);
  const maskNames = g.phase === 'draw' || g.phase === 'reveal' || g.phase === 'roundEnd';
  const players = scoredPlayers(g).map(({ pid, name, score }) => ({
    pid, name: maskNames && protectedText(name) ? 'Player' : name,
    score, solved: Object.hasOwn(g.solved, pid),
  }));
  const ranked = [...players].sort((a, b) => b.score - a.score);
  const remaining = left(g, now);
  const total = g.phase === 'draw' ? DRAW_MS
    : g.phase === 'reveal' ? g.settings.stepSec * 1000
    : g.phase === 'roundEnd' ? ROUND_END_MS : 0;
  const hostPid = phoneLeader(g, opts?.online);
  const base: Summary = {
    at: g.at,
    left: remaining,
    total,
    paused: g.paused !== null,
    round: g.round,
    rounds: g.phase === 'lobby' || g.phase === 'draw' ? g.settings.rounds : g.items.length,
    players,
    leader: ranked[0] ?? null,
    timeLeft: remaining,
    ...(hostPid ? { hostPid } : {}),
    ...(opts?.spectator ? { spectator: true as const } : {}),
    ...(stageNow(g) !== null && onlyHere(g) && !opts?.here ? { onHost: true as const } : {}),
    ...(opts?.spectators ? { spectators: opts.spectators } : {}),
  };
  const me = !opts?.spectator && players.some((p) => p.pid === pid) ? pid : undefined;
  switch (g.phase) {
    case 'lobby': return { ...base, phase: g.phase };
    case 'draw': {
      const prompt = me && Object.hasOwn(g.drawPrompts, me) && !Object.hasOwn(g.drawings, me) ? g.drawPrompts[me] : undefined;
      return { ...base, phase: g.phase, drawnCount: Object.keys(g.drawings).length, ...(prompt ? { drawPrompt: prompt } : {}) };
    }
    case 'roundEnd':
    case 'over':
      return { ...base, phase: g.phase, answer: item?.answer, standings: ranked, solved: g.solved };
    case 'reveal': {
      const answer = item!.answer.replace(/[^\p{L}\d '\-]/gu, '_');
      const shown = hintPlaces(answer, seeded(g.roundSeed)).slice(0, Math.max(0, g.stage - 1));
      const own = me && Object.hasOwn(g.solved, me) ? g.solved[me] : undefined;
      const hint = item!.hint;
      return {
        ...base, phase: g.phase, stage: g.stage, totalStages: REVEAL_STAGES,
        ...(g.stage >= 1 && hint && !protectedText(hint) ? { hint } : {}),
        wordShape: shape(answer, shown),
        you: { solved: !!own, points: own?.points ?? 0, isAuthor: me !== undefined && me === item!.authorPid,
          lastNote: me && Object.hasOwn(g.notes, me) ? g.notes[me] : null },
        solvedPids: Object.keys(g.solved),
        feed: g.guesses.filter((entry) => !protectedText(entry.text)),
      };
    }
  }
}

export function hostView(g: Game, now: number, online?: ReadonlySet<string>): HostView {
  const drawerPids = assignedDrawers(g);
  return { ...phoneView(g, now, undefined, { online, here: true }), picture: pictureAt(g), style: g.settings.style,
    roundSeed: g.roundSeed, paused: g.paused !== null, stageAt: g.stageAt, drawerPids,
    drawnPids: drawerPids.filter((pid) => Object.hasOwn(g.drawings, pid)) };
}
