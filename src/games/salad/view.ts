import { canStart, choicesFor, currentTurn, held, timeLeft, timerLength, type Game } from './logic';
import type { Secret } from './words';

const label = ({ answer, category, level }: Secret) => ({ answer, category, level });

/** Keep other players' offers, drafts and answers on the host. */
export function publicView(g: Game, pid: string, now: number, hostPid: string | null = null, spectators = 0) {
  const active = new Set(g.players.filter((p) => !p.kicked).map((p) => p.pid));
  const current = currentTurn(g);
  const onStage = (g.phase === 'present' || g.phase === 'reveal') && current;
  return {
    code: g.code, phase: g.phase, round: g.round, at: g.at, you: pid, serial: g.serial,
    players: g.players, presenter: onStage ? current.pid : undefined,
    // `paused` stops every phone's countdown: the host paused, or the presenter's turn is on hold (`held`).
    deadline: g.deadline, left: timeLeft(g, now), span: timerLength(g), paused: g.paused !== null || held(g),
    hostPaused: g.paused !== null, held: held(g),
    solved: g.solved, total: g.total,
    progress: g.turns.filter((t) => active.has(t.pid) && (g.phase === 'pick' ? t.secret : t.first)).map((t) => t.pid),
    sentences: g.sentences, guesses: g.guesses.map(({ id, pid, text }) => ({ id, pid, text })),
    result: g.phase === 'reveal' ? g.result : null,
    awayMs: g.awayMs, canStart: canStart(g), roundSize: g.order.filter((id) => active.has(id)).length,
    hostPid, spectators,
  };
}

export function spectatorView(...args: Parameters<typeof publicView>) {
  return { ...publicView(...args), spectator: true as const };
}

export function playerView(g: Game, pid: string, now: number, hostPid: string | null = null, spectators = 0) {
  const current = currentTurn(g);
  const turn = g.players.some((p) => p.pid === pid && !p.kicked) ? g.turns.find((t) => t.pid === pid) : undefined;
  const composing = g.phase === 'prepare' || (g.phase === 'present' && current === turn);
  const draft = composing && turn?.draft
    ? { ...turn.draft, choices: choicesFor(g, turn.draft) } : null;
  return {
    ...publicView(g, pid, now, hostPid, spectators), spectator: false as const,
    acknowledged: g.guesses.filter((guess) => guess.pid === pid).map((guess) => guess.request),
    offers: g.phase === 'pick' ? turn?.offers.map(label) ?? [] : [],
    reshuffled: turn?.reshuffled ?? false,
    selected: g.phase === 'pick' ? turn?.selected ?? null : null,
    secret: turn?.secret && (composing || g.phase === 'pick') ? label(turn.secret) : null,
    draft,
    ready: !!(g.phase === 'pick' ? turn?.secret : turn?.first),
  };
}

export type PhoneView = ReturnType<typeof spectatorView> | PlayerView;
export type PlayerView = ReturnType<typeof playerView>;

/** The presenter wait said in words: "30 seconds", "a minute", "5 minutes". */
export const awayWords = (ms: number) =>
  ms < 60_000 ? `${Math.round(ms / 1000)} seconds` : ms === 60_000 ? 'a minute' : `${Math.round(ms / 60_000)} minutes`;
