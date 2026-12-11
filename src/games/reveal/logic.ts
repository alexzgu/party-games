import { INKS, readDrawing, type Drawing } from '../../lib/ink';
import { seeded } from '../../lib/pictures/seed';
import { REVEAL_STAGES, type PictureItem } from '../../lib/pictures/types';
import { shuffle } from '../../lib/random';
import * as S from '../../lib/room/seating';
import * as T from '../../lib/room/table';
import { isClose, isMatch, normalise } from '../sketch/match';
import {
  DRAW_MS, DRAW_PROMPTS, FEED_MAX, GUESS_MAX, MAX_PLAYERS, MIN_PLAYERS, NAME_MAX, ROUND_END_MS,
  assignedDrawers, newGame, pictureAt, scoredPlayers, stagePoints, type Game, type Phase, type Settings,
} from './state';

export * from './state';
export { quiet, left } from '../../lib/room/table';
export { active, isActive } from '../../lib/room/seating';

const hash = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619), 2166136261) >>> 0;
const finishStage = REVEAL_STAGES - 1;
const syncStage = (g: Game): Game => {
  const stageAt = g.phase === 'reveal' ? g.deadline : null;
  return g.stageAt === stageAt ? g : { ...g, stageAt };
};
const enter = (g: Game, phase: Phase, now: number, ms?: number) => syncStage(T.enter(g, phase, now, ms));
const stepMs = (g: Game) => g.settings.stepSec * 1000;

export function join(g: Game, pid: string, name: string, online: ReadonlySet<string> = new Set()): S.Joined<Game> {
  const joined = S.join<S.Room>(g, pid, name, online, MAX_PLAYERS, NAME_MAX);
  if (!('game' in joined)) return joined;
  const next = joined.game;
  if (next === g) return { pid: joined.pid, game: g };
  const fresh = next.players.length > g.players.length;
  if (fresh && g.phase !== 'lobby') return { error: 'This game has already started.' };
  const players = fresh ? [...g.players, { ...next.players[next.players.length - 1], score: 0 }] : g.players;
  return { pid: joined.pid, game: { ...g, players, kicked: next.kicked, left: next.left } };
}

const validItems = (items: readonly PictureItem[]) => {
  const seen = new Set<string>();
  return items.filter((p) => {
    if (!p.id || !normalise(p.answer) || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });
};

function distinctPrompts(items: readonly PictureItem[]): string[] {
  const words = new Map<string, string>();
  for (const { answer } of items) {
    const key = normalise(answer);
    if (key && !words.has(key)) words.set(key, answer);
  }
  return [...words.values()];
}

const drawers = (g: Game, localPid?: string | null) => S.active(g).filter((p) => p.pid !== localPid);

/** Shared by the TV lobby and both routes for starting the game. */
export function startBlock(g: Game, items?: readonly PictureItem[], localPid?: string | null): string | null {
  if (g.phase !== 'lobby') return 'This game has already started.';
  const need = MIN_PLAYERS - S.active(g).length;
  if (need > 0) return `Need ${need} more ${need === 1 ? 'player' : 'players'}`;
  if (g.settings.source === 'draw') {
    const count = drawers(g, localPid).length;
    if (!count) return 'Need at least one drawer on a phone';
    if (items?.length && distinctPrompts(items).length < count) return 'Not enough distinct drawing prompts';
  } else if (items !== undefined) {
    const count = validItems(items).length;
    if (g.settings.source === 'photos' && !count) return 'Add at least 1 photo to start';
    if (count < g.settings.rounds) return g.settings.source === 'photos'
      ? 'Add more photos to start' : 'Pick more decks in Settings';
  }
  return null;
}

export const canStart = (g: Game, items?: readonly PictureItem[], localPid?: string | null): boolean =>
  startBlock(g, items, localPid) === null;

/** Own-phones rooms may play a shorter photo album without changing the saved settings. */
export function prepareStart(g: Game, items: readonly PictureItem[]): Game {
  if (g.settings.source !== 'photos') return g;
  const rounds = Math.min(g.settings.rounds, validItems(items).length);
  return rounds > 0 && rounds !== g.settings.rounds ? { ...g, settings: { ...g.settings, rounds } } : g;
}

/** The host supplies only the selected pictures. This helper never fills from a different deck. */
export const dealPictures = (items: readonly PictureItem[], rounds: number, seed: number): PictureItem[] =>
  shuffle(validItems(items), seeded(seed)).slice(0, rounds);

export function start(g: Game, items: readonly PictureItem[], now: number, localPid?: string | null): Game {
  if (!canStart(g, items, localPid)) return g;
  const roster = S.active(g).map((p) => p.pid);
  const base = { ...g, roster };
  if (g.settings.source === 'draw') {
    const offered = shuffle(items.length ? distinctPrompts(items) : DRAW_PROMPTS, seeded(hash(g.id)));
    const drawPrompts = Object.fromEntries(drawers(g, localPid).map(({ pid }, i) => [pid, offered[i]]));
    return enter({ ...base, drawPrompts, drawWords: Object.values(drawPrompts) }, 'draw', now, DRAW_MS);
  }
  return startPictures(base, items, now);
}

/** One shared screen, no seats or typed guessing required. Draw mode needs an own-phones room. */
export function startSolo(g: Game, items: readonly PictureItem[], now: number): Game {
  if (g.phase !== 'lobby' || g.players.length || g.settings.source === 'draw' ||
    validItems(items).length < g.settings.rounds) return g;
  return startPictures(g, items, now);
}

function startPictures(g: Game, items: readonly PictureItem[], now: number): Game {
  return nextRound({ ...g, items: dealPictures(items, g.settings.rounds, hash(g.id)) }, now);
}

function nextRound(g: Game, now: number): Game {
  if (g.round >= g.items.length) return enter(g, 'over', now);
  const round = g.round + 1;
  return enter({ ...g, round, roundSeed: hash(JSON.stringify([g.id, round])),
    stage: 0, solved: {}, guesses: [], notes: {} }, 'reveal', now, stepMs(g));
}

function finishDraw(g: Game, now: number): Game {
  const pictures = g.roster.flatMap((pid, i): PictureItem[] => Object.hasOwn(g.drawPrompts, pid) && Object.hasOwn(g.drawings, pid) ? [{
    id: `drawing-${i + 1}`, answer: g.drawPrompts[pid], authorPid: pid,
    ref: { kind: 'ink', drawing: g.drawings[pid] },
  }] : []);
  // There may be fewer submitted drawings than the requested rounds. Never repeat one or borrow.
  return nextRound({ ...g, drawPrompts: {}, drawings: {},
    items: dealPictures(pictures, g.settings.rounds, hash(g.id)) }, now);
}

function drawsDone(g: Game, now: number): Game {
  const pending = assignedDrawers(g).some((pid) => !Object.hasOwn(g.drawings, pid));
  return pending ? g : finishDraw(g, now);
}

export function submitDraw(g: Game, pid: string, drawing: Drawing, now: number): Game {
  if (g.phase !== 'draw' || g.paused !== null || !Object.hasOwn(g.drawPrompts, pid) ||
    !S.isActive(g, pid) || Object.hasOwn(g.drawings, pid)) return g;
  if (g.deadline !== null && now >= g.deadline) return finishDraw(g, now);
  const validated = readDrawing(drawing, INKS.length);
  if (!validated?.length) return g;
  const copy = validated.map((s) => ({ ...s, p: [...s.p] }));
  return drawsDone({ ...g, drawings: { ...g.drawings, [pid]: copy } }, now);
}

function finishRound(g: Game, now: number): Game {
  return enter(g, 'roundEnd', now, ROUND_END_MS);
}

/** The shared-screen host can show the answer as soon as someone shouts it. */
export const revealAnswer = (g: Game, now: number): Game =>
  g.phase === 'reveal' && g.paused === null ? finishRound(g, now) : g;

function eligible(g: Game, online?: ReadonlySet<string>): string[] {
  const author = pictureAt(g)?.authorPid;
  return g.roster.filter((pid) => pid !== author && S.isActive(g, pid) && (!online || online.has(pid)));
}

function checkSolved(g: Game, now: number, online?: ReadonlySet<string>): Game {
  if (g.phase !== 'reveal' || g.paused !== null || T.reconnecting(g, now)) return g;
  const pids = eligible(g, online);
  return pids.length > 0 && pids.every((pid) => Object.hasOwn(g.solved, pid)) ? finishRound(g, now) : g;
}

function containsAny(text: string, secrets: readonly string[]): boolean {
  // Unlike guess matching, keep leading articles in the text so embedded strings are detected.
  const key = normalise(`x ${text}`).slice(1);
  return secrets.some((secret) => {
    const normalized = normalise(secret);
    return !!normalized && key.includes(normalized);
  });
}

/** User-generated text can include a secret verbatim without being an exact guess. */
export function containsSecret(g: Game, text: string): boolean {
  if (containsAny(text, g.drawWords)) return true;
  return g.items.some((item) => {
    const ref = item.ref;
    return containsAny(text, [item.id, item.answer, ...item.also ?? [],
      ...(ref.kind === 'photo' ? [ref.albumId, ref.itemId] : ref.kind === 'builtin' ? [ref.id] : [])]);
  });
}

export type GuessResult = { game: Game; refused: boolean };
export function guess(
  g: Game,
  pid: string,
  text: string,
  now: number,
  online?: ReadonlySet<string>,
  round?: number,
  masked = false,
): GuessResult {
  if (round !== undefined && round !== g.round) return { game: g, refused: false };
  if (g.phase !== 'reveal' || g.paused !== null || !eligible(g, online).includes(pid) ||
    Object.hasOwn(g.solved, pid)) return { game: g, refused: true };
  const line = text.trim().replace(/\s+/g, ' ');
  if (!line || line.length > GUESS_MAX || !normalise(line)) return { game: g, refused: true };
  // Settle any expired stage before scoring, even if the host clock hasn't ticked yet.
  g = advanceClock(g, now);
  if (g.phase !== 'reveal') return { game: g, refused: true };
  const item = pictureAt(g)!;
  const answers = [item.answer, ...item.also ?? []];
  if (answers.some((answer) => isMatch(line, answer))) {
    const points = stagePoints(g.stage, !Object.keys(g.solved).length);
    return { refused: false, game: checkSolved({
      ...g, solved: { ...g.solved, [pid]: { stage: g.stage, points, at: now } },
      notes: { ...g.notes, [pid]: 'solved' },
      players: g.players.map((p) => p.pid === pid ? { ...p, score: p.score + points } : p),
    }, now, online) };
  }
  const close = answers.some((answer) => isClose(line, answer));
  const publicText = masked ? '' : close ? 'Close!' : containsSecret(g, line) ? '' : line;
  return { refused: false, game: {
    ...g, notes: { ...g.notes, [pid]: close ? 'close' : 'miss' },
    guesses: publicText ? [...g.guesses, { pid, text: publicText, close, at: now }].slice(-FEED_MAX) : g.guesses,
  } };
}

export function sharpen(g: Game, now: number): Game {
  if (g.phase !== 'reveal' || g.paused !== null) return g;
  if (g.stage === finishStage) return finishRound(g, now);
  const deadline = now + stepMs(g);
  return { ...g, stage: g.stage + 1, deadline, stageAt: deadline };
}

export function step(g: Game, now: number): Game {
  if (g.paused !== null) return g;
  switch (g.phase) {
    case 'draw': return finishDraw(g, now);
    case 'reveal': return sharpen(g, now);
    case 'roundEnd': return nextRound(g, now);
    default: return g;
  }
}

function advanceClock(g: Game, now: number): Game {
  // Catch up missed stages, but give a new round and its answer screen their full time.
  while (g.phase === 'reveal' && g.deadline !== null && now >= g.deadline) {
    g = sharpen(g, g.stage === finishStage ? now : g.deadline);
  }
  return g;
}

export function tick(g: Game, now: number, online?: ReadonlySet<string>): Game {
  if (g.paused !== null) return g;
  if (g.deadline !== null && now >= g.deadline) {
    if (g.phase !== 'reveal') return step(g, now);
    g = advanceClock(g, now);
  }
  return g.phase === 'draw' ? drawsDone(g, now) : checkSolved(g, now, online);
}

export const pause = (g: Game, now: number) => T.pause(g, now);
export const resume = (g: Game, now: number) => syncStage(T.resume(g, now));
export const afterReload = (g: Game, now: number) => syncStage(T.afterReload(g, now));
const out = (g: Game, now: number, online?: ReadonlySet<string>) =>
  g.phase === 'draw' && g.paused === null ? drawsDone(g, now) : checkSolved(g, now, online);
export const leave = (g: Game, pid: string, now: number, online?: ReadonlySet<string>): Game =>
  S.leave(g, pid, (next) => out(next, now, online));
export const kick = (g: Game, pid: string, now: number, online?: ReadonlySet<string>): Game =>
  !g.players.some((p) => p.pid === pid) || (g.kicked.includes(pid) && !g.left.includes(pid)) ? g :
    S.kick(g, pid, (next) => out(next, now, online));

export function rematch(g: Game, id: string, settings: Settings = g.settings): Game {
  if (g.phase !== 'over') return g;
  return { ...newGame(id, g.code, settings),
    players: scoredPlayers(g).map((p) => ({ ...p, score: 0 })),
    kicked: g.kicked.filter((pid) => !g.left.includes(pid)) };
}
