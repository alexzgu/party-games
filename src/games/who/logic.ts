// Pure game logic, bot AI, deck building, and 2-phone protocol validation for "Who's That?".
// Zero DOM imports so every rule and edge case is directly unit-testable.
import type { PhotoAlbum } from '../../lib/pictures/albums.svelte';
import { pick, shuffle } from '../../lib/random';
import { parseSyncPhotoTile, SYNC_NAME_MAX, type SyncPhotoTile } from './photoSync';
import { QUESTION_BY_ID, QUESTIONS, ROSTER, ROSTER_BY_ID, type Character, type Question } from './roster';

export const MIN_ALBUM_PHOTOS = 12;
export const MAX_BOARD_FACES = 24;
export const MAX_UNDO = 40;

export type LocalMode = 'bot' | 'pass';
export type BotDifficulty = 'easy' | 'hard';
export type StrikeRule = 1 | 2;

export interface BoardFace {
  readonly id: string;
  readonly name: string;
  readonly char?: Character;
  readonly photoUrl?: string;
}

export interface AskedQA {
  readonly questionId: string;
  readonly answer: boolean;
}

export interface TurnLogEntry {
  readonly actor: 'player' | 'bot' | 'p1' | 'p2';
  readonly kind: 'ask' | 'guess';
  readonly text: string;
  readonly answer?: boolean;
  readonly hit?: boolean;
}

/** Deterministic PRNG (mulberry32) so two phones deal the exact same built-in board from one seed. */
export function seededRand(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Builds the 24-face built-in board (deterministic order when `seed` is given). */
export function builtinFaces(seed?: number): BoardFace[] {
  const list = seed === undefined ? [...ROSTER] : shuffle(ROSTER, seededRand(seed));
  return list.map((char) => ({ id: char.id, name: char.name, char }));
}

/** Picks 12–24 shuffled item IDs from a My Photos album, or [] if the album has too few photos. */
export function selectAlbumFaceIds(album: PhotoAlbum, rand: () => number = Math.random): string[] {
  if (album.items.length < MIN_ALBUM_PHOTOS) return [];
  return shuffle(album.items, rand)
    .slice(0, MAX_BOARD_FACES)
    .map((item) => item.id);
}

/** Builds a photo board from selected album item IDs and resolved photo data URLs. */
export function buildAlbumFaces(
  album: PhotoAlbum,
  itemIds: readonly string[],
  photos: ReadonlyMap<string, string>,
): BoardFace[] {
  const byId = new Map(album.items.map((item) => [item.id, item]));
  const faces: BoardFace[] = [];
  for (const itemId of itemIds) {
    const item = byId.get(itemId);
    const photoUrl = photos.get(itemId);
    if (!item || !photoUrl) continue;
    faces.push({ id: item.id, name: item.answer, photoUrl });
  }
  return faces;
}

/** True when an album has enough photos to play Who's That?. */
export const isEligibleAlbum = (album: PhotoAlbum): boolean => album.items.length >= MIN_ALBUM_PHOTOS;

/** Toggles one face's flipped-down status. */
export function toggleFlip(flipped: readonly string[], id: string): string[] {
  return flipped.includes(id) ? flipped.filter((x) => x !== id) : [...flipped, id];
}

/** Faces still standing (not flipped down). */
export function remainingFaces(faces: readonly BoardFace[], flipped: readonly string[]): BoardFace[] {
  const down = new Set(flipped);
  return faces.filter((f) => !down.has(f.id));
}

/**
 * Flips down all currently-up built-in faces that disagree with `(question, answer)`.
 * Returns the updated flipped IDs and the list of newly flipped IDs.
 */
export function applyAutoFlip(
  faces: readonly BoardFace[],
  flipped: readonly string[],
  question: Question,
  answer: boolean,
): { nextFlipped: string[]; newlyFlipped: string[] } {
  const down = new Set(flipped);
  const newlyFlipped: string[] = [];
  for (const f of faces) {
    if (down.has(f.id) || !f.char) continue;
    if (question.matches(f.char) !== answer) newlyFlipped.push(f.id);
  }
  if (!newlyFlipped.length) return { nextFlipped: [...flipped], newlyFlipped };
  return { nextFlipped: [...flipped, ...newlyFlipped], newlyFlipped };
}

/** Checks whether the player's Yes/No reply honestly matches their secret built-in character. */
export function checkHonestAnswer(secret: Character, question: Question, claimed: boolean): boolean {
  return question.matches(secret) === claimed;
}

/** Evaluates a final guess against a secret face ID. */
export const evaluateGuess = (secretId: string, guessId: string): boolean => secretId === guessId;

/** Pushes a board snapshot onto a bounded undo stack. */
export function pushUndo(stack: readonly (readonly string[])[], snapshot: readonly string[]): string[][] {
  const next = [...stack.map((s) => [...s]), [...snapshot]];
  return next.length > MAX_UNDO ? next.slice(next.length - MAX_UNDO) : next;
}

/** Pops the most recent board snapshot from an undo stack. */
export function popUndo(stack: readonly (readonly string[])[]): { prev: string[] | null; stack: string[][] } {
  if (!stack.length) return { prev: null, stack: [] };
  const copy = stack.map((s) => [...s]);
  const prev = copy.pop() ?? null;
  return { prev, stack: copy };
}

// ---------------------------------------------------------------------------------------------
// Bot AI (Solo vs Bot, built-in 24-character roster)

/** Filters the built-in roster down to characters consistent with every Q&A the bot has asked (excluding prior wrong guesses). */
export function remainingCandidates(asked: readonly AskedQA[], excluded: readonly string[] = []): Character[] {
  const skip = excluded.length ? new Set(excluded) : null;
  return ROSTER.filter((c) => {
    if (skip?.has(c.id)) return false;
    return asked.every(({ questionId, answer }) => {
      const q = QUESTION_BY_ID.get(questionId);
      return !q || q.matches(c) === answer;
    });
  });
}

/**
 * Picks the next question for the bot to ask:
 * - Hard: splits remaining candidates closest to 50/50 (minimizes worst-case remaining count).
 * - Easy: picks randomly among questions that still eliminate at least one candidate.
 */
export function pickBotQuestion(
  candidates: readonly Character[],
  askedIds: ReadonlySet<string>,
  difficulty: BotDifficulty,
  rand: () => number = Math.random,
): Question | null {
  if (candidates.length <= 1) return null;
  const useful: { q: Question; worst: number }[] = [];
  for (const q of QUESTIONS) {
    if (askedIds.has(q.id)) continue;
    let yes = 0;
    for (const c of candidates) if (q.matches(c)) yes++;
    const no = candidates.length - yes;
    if (yes === 0 || no === 0) continue;
    useful.push({ q, worst: Math.max(yes, no) });
  }
  if (!useful.length) return null;
  if (difficulty === 'easy') return pick(useful, rand).q;
  const bestWorst = Math.min(...useful.map((u) => u.worst));
  const tied = useful.filter((u) => u.worst === bestWorst);
  return pick(tied, rand).q;
}

/** Whether the bot is ready to make a final guess instead of asking another question. */
export function shouldBotGuess(
  candidates: readonly Character[],
  difficulty: BotDifficulty,
  rand: () => number = Math.random,
): boolean {
  if (candidates.length <= 1) return true;
  if (difficulty === 'easy' && candidates.length === 2) return rand() < 0.5;
  return false;
}

/** Picks the bot's final guess from its remaining candidates. */
export function botGuess(candidates: readonly Character[], rand: () => number = Math.random): Character {
  return candidates.length ? pick(candidates, rand) : pick(ROSTER, rand);
}

/** Returns the bot's truthful answer to a player's question about `botSecretId`. */
export function answerAsBot(botSecretId: string, questionId: string): boolean | null {
  const secret = ROSTER_BY_ID.get(botSecretId);
  const question = QUESTION_BY_ID.get(questionId);
  if (!secret || !question) return null;
  return question.matches(secret);
}

// ---------------------------------------------------------------------------------------------
// Local game state (Solo vs Bot & 2P Pass-and-Play)

export interface BotGameState {
  readonly mode: 'bot';
  readonly phase: 'pick' | 'play' | 'over';
  readonly difficulty: BotDifficulty;
  readonly strikes: StrikeRule;
  readonly seed: number;
  readonly playerSecretId: string;
  readonly botSecretId: string;
  readonly flipped: readonly string[];
  readonly undoStack: readonly (readonly string[])[];
  readonly playerAsked: readonly AskedQA[];
  readonly botAsked: readonly AskedQA[];
  /** Character IDs the bot already guessed wrong on an earlier strike (2-strike mode). */
  readonly botExcluded?: readonly string[];
  /** Currently active turn: player asks/flips/guesses, or bot asks a question waiting for player's answer. */
  readonly turn: 'player' | 'bot';
  /** Set right after the player asks a question so they can 1-tap auto-flip before ending their turn. */
  readonly pendingAnswer: { questionId: string; answer: boolean; flippedYet: boolean } | null;
  /** Set when it's the bot's turn to ask a question. */
  readonly botPromptId: string | null;
  readonly playerMisses: number;
  readonly botMisses: number;
  readonly turns: number;
  readonly winner: 'player' | 'bot' | null;
  readonly endReason: string;
  readonly log: readonly TurnLogEntry[];
}

export interface PassGameState {
  readonly mode: 'pass';
  readonly phase: 'pick' | 'handoff' | 'play' | 'over';
  readonly strikes: StrikeRule;
  readonly names: readonly [string, string];
  /** 'builtin' or an albumId from albums.svelte.ts (never raw photo bytes). */
  readonly deck: 'builtin' | string;
  readonly deckName: string;
  readonly seed: number;
  /** Ordered face IDs for photo decks (empty for builtin, which uses seed). */
  readonly faceIds: readonly string[];
  /** Active player index (0 or 1). */
  readonly active: 0 | 1;
  /** What phase follows the privacy handoff screen. */
  readonly afterHandoff: 'pick' | 'play';
  readonly secrets: readonly [string, string];
  readonly flipped: readonly [readonly string[], readonly string[]];
  readonly undoStacks: readonly [readonly (readonly string[])[], readonly (readonly string[])[]];
  readonly misses: readonly [number, number];
  readonly turns: number;
  readonly winner: 0 | 1 | null;
  readonly endReason: string;
  readonly log: readonly TurnLogEntry[];
}

export type LocalGameState = BotGameState | PassGameState;

export function createBotGame(
  difficulty: BotDifficulty,
  strikes: StrikeRule,
  rand: () => number = Math.random,
): BotGameState {
  const seed = Math.floor(rand() * 0x7fffffff) + 1;
  const botSecret = pick(ROSTER, rand);
  return {
    mode: 'bot',
    phase: 'pick',
    difficulty,
    strikes,
    seed,
    playerSecretId: '',
    botSecretId: botSecret.id,
    flipped: [],
    undoStack: [],
    playerAsked: [],
    botAsked: [],
    botExcluded: [],
    turn: 'player',
    pendingAnswer: null,
    botPromptId: null,
    playerMisses: 0,
    botMisses: 0,
    turns: 0,
    winner: null,
    endReason: '',
    log: [],
  };
}

export function createPassGame(opts: {
  names: readonly [string, string];
  strikes: StrikeRule;
  deck: 'builtin' | string;
  deckName: string;
  faceIds?: readonly string[];
  rand?: () => number;
}): PassGameState {
  const rand = opts.rand ?? Math.random;
  const seed = Math.floor(rand() * 0x7fffffff) + 1;
  return {
    mode: 'pass',
    phase: 'pick',
    strikes: opts.strikes,
    names: [opts.names[0].trim() || 'Player 1', opts.names[1].trim() || 'Player 2'],
    deck: opts.deck,
    deckName: opts.deckName,
    seed,
    faceIds: opts.faceIds ? [...opts.faceIds] : [],
    active: 0,
    afterHandoff: 'pick',
    secrets: ['', ''],
    flipped: [[], []],
    undoStacks: [[], []],
    misses: [0, 0],
    turns: 0,
    winner: null,
    endReason: '',
    log: [],
  };
}

/** Transitions Pass-and-Play after the active player confirms their secret face. */
export function confirmPassSecret(state: PassGameState, secretId: string): PassGameState {
  const secrets: [string, string] = [state.secrets[0], state.secrets[1]];
  secrets[state.active] = secretId;
  if (state.active === 0) {
    return { ...state, secrets, active: 1, phase: 'handoff', afterHandoff: 'pick' };
  }
  return { ...state, secrets, active: 0, phase: 'handoff', afterHandoff: 'play' };
}

/** Transitions Pass-and-Play when the active player ends their turn. */
export function endPassTurn(state: PassGameState): PassGameState {
  const nextActive: 0 | 1 = state.active === 0 ? 1 : 0;
  return {
    ...state,
    active: nextActive,
    phase: 'handoff',
    afterHandoff: 'play',
    turns: state.turns + 1,
  };
}

/** Resolves a final guess in Pass-and-Play mode. */
export function guessInPass(state: PassGameState, guessId: string, guessName: string): { state: PassGameState; hit: boolean } {
  const me = state.active;
  const opp: 0 | 1 = me === 0 ? 1 : 0;
  const hit = evaluateGuess(state.secrets[opp], guessId);
  const actor = me === 0 ? 'p1' : 'p2';
  const entry: TurnLogEntry = {
    actor,
    kind: 'guess',
    text: `${state.names[me]} guessed ${guessName}`,
    hit,
  };
  if (hit) {
    return {
      hit: true,
      state: {
        ...state,
        phase: 'over',
        winner: me,
        turns: state.turns + 1,
        endReason: `${state.names[me]} guessed ${guessName}!`,
        log: [...state.log, entry],
      },
    };
  }
  const misses: [number, number] = [state.misses[0], state.misses[1]];
  misses[me] += 1;
  if (misses[me] >= state.strikes) {
    return {
      hit: false,
      state: {
        ...state,
        misses,
        phase: 'over',
        winner: opp,
        turns: state.turns + 1,
        endReason: `${state.names[me]} guessed ${guessName} — wrong!`,
        log: [...state.log, entry],
      },
    };
  }
  // 2-strikes rule: flip the wrong guess down, record undo, pass turn.
  const flipped: [readonly string[], readonly string[]] = [state.flipped[0], state.flipped[1]];
  const undoStacks: [readonly (readonly string[])[], readonly (readonly string[])[]] = [state.undoStacks[0], state.undoStacks[1]];
  if (!flipped[me].includes(guessId)) {
    undoStacks[me] = pushUndo(undoStacks[me], flipped[me]);
    flipped[me] = [...flipped[me], guessId];
  }
  return {
    hit: false,
    state: {
      ...state,
      misses,
      flipped,
      undoStacks,
      active: opp,
      phase: 'handoff',
      afterHandoff: 'play',
      turns: state.turns + 1,
      log: [...state.log, entry],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// 2-Phone protocol messages over DuetRoom (secret IDs are NEVER sent before a game-ending verdict)

export type DuetWhoMsg =
  | { t: 'setup'; deck: 'builtin'; seed: number; strikes: StrikeRule }
  | { t: 'setup'; deck: 'album'; total: number; albumName: string; strikes: StrikeRule }
  | { t: 'photo'; i: number; id: string; name: string; dataUrl: string }
  | { t: 'sync-done' }
  | { t: 'ready' }
  | { t: 'left'; n: number }
  | { t: 'guess'; id: string; seq?: number }
  | { t: 'verdict'; guessId: string; hit: boolean; over: boolean; secretId?: string; seq?: number }
  | { t: 'reveal'; secretId: string }
  | { t: 'rematch' };

export type VerdictMsg = Extract<DuetWhoMsg, { t: 'verdict' }>;

const validStrikes = (x: unknown): x is StrikeRule => x === 1 || x === 2;
const validFaceId = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64;
const validSeq = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 1_000_000;

/** Strictly validates an incoming message from the linked friend's phone. */
export function parseDuetMsg(raw: unknown, maxAlbumTotal = MAX_BOARD_FACES): DuetWhoMsg | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  switch (r.t) {
    case 'setup':
      if (!validStrikes(r.strikes)) return null;
      if (r.deck === 'builtin') {
        if (typeof r.seed !== 'number' || !Number.isInteger(r.seed) || r.seed < 1) return null;
        return { t: 'setup', deck: 'builtin', seed: r.seed, strikes: r.strikes };
      }
      if (r.deck === 'album') {
        if (typeof r.total !== 'number' || !Number.isInteger(r.total) || r.total < MIN_ALBUM_PHOTOS || r.total > MAX_BOARD_FACES) return null;
        if (typeof r.albumName !== 'string' || !r.albumName.trim()) return null;
        return { t: 'setup', deck: 'album', total: r.total, albumName: r.albumName.trim().slice(0, SYNC_NAME_MAX), strikes: r.strikes };
      }
      return null;
    case 'photo': {
      const tile: SyncPhotoTile | null = parseSyncPhotoTile(r, maxAlbumTotal);
      return tile ? { t: 'photo', ...tile } : null;
    }
    case 'sync-done':
      return { t: 'sync-done' };
    case 'ready':
      return { t: 'ready' };
    case 'left':
      if (typeof r.n !== 'number' || !Number.isInteger(r.n) || r.n < 0 || r.n > MAX_BOARD_FACES) return null;
      return { t: 'left', n: r.n };
    case 'guess':
      if (!validFaceId(r.id)) return null;
      if (r.seq !== undefined && !validSeq(r.seq)) return null;
      return { t: 'guess', id: r.id, ...(r.seq !== undefined ? { seq: r.seq } : {}) };
    case 'verdict':
      if (!validFaceId(r.guessId) || typeof r.hit !== 'boolean' || typeof r.over !== 'boolean') return null;
      if (r.secretId !== undefined && !validFaceId(r.secretId)) return null;
      if (r.seq !== undefined && !validSeq(r.seq)) return null;
      return {
        t: 'verdict',
        guessId: r.guessId,
        hit: r.hit,
        over: r.over,
        ...(r.secretId ? { secretId: r.secretId } : {}),
        ...(r.seq !== undefined ? { seq: r.seq } : {}),
      };
    case 'reveal':
      return validFaceId(r.secretId) ? { t: 'reveal', secretId: r.secretId } : null;
    case 'rematch':
      return { t: 'rematch' };
    default:
      return null;
  }
}

/**
 * Checks an opponent's final guess locally without ever leaking our secret early.
 * Only attaches `secretId` when the guess ends the round (`hit` or opponent used all strikes).
 */
export function buildVerdict(
  mySecretId: string,
  guessId: string,
  opponentPriorMisses: number,
  strikes: StrikeRule,
): { msg: VerdictMsg; nextMisses: number } {
  const hit = evaluateGuess(mySecretId, guessId);
  const nextMisses = hit ? opponentPriorMisses : opponentPriorMisses + 1;
  const over = hit || nextMisses >= strikes;
  return {
    nextMisses,
    msg: {
      t: 'verdict',
      guessId,
      hit,
      over,
      ...(over ? { secretId: mySecretId } : {}),
    },
  };
}

/**
 * Idempotently resolves an opponent's guess by command `seq`.
 * If `seq` was already processed in this round, returns the exact cached verdict without charging
 * another strike so reconnects or manual Resends never double-penalize a wrong guess.
 */
export function resolveGuess(
  mySecretId: string,
  guessId: string,
  seq: number | undefined,
  opponentPriorMisses: number,
  strikes: StrikeRule,
  seen: Map<number, VerdictMsg>,
): { msg: VerdictMsg; nextMisses: number; duplicate: boolean } {
  if (seq !== undefined) {
    const cached = seen.get(seq);
    if (cached) return { msg: cached, nextMisses: opponentPriorMisses, duplicate: true };
  }
  const { msg, nextMisses } = buildVerdict(mySecretId, guessId, opponentPriorMisses, strikes);
  const verdict: VerdictMsg = seq !== undefined ? { ...msg, seq } : msg;
  if (seq !== undefined) seen.set(seq, verdict);
  return { msg: verdict, nextMisses, duplicate: false };
}

/**
 * True only when every expected thumbnail slot of a synced photo album has arrived so the guest's
 * board matches the host's full deck before picking secrets.
 */
export function isSyncedDeckReady(
  incoming: readonly (BoardFace | undefined)[],
  expectedTotal: number,
): boolean {
  if (!Number.isInteger(expectedTotal) || expectedTotal < MIN_ALBUM_PHOTOS || expectedTotal > MAX_BOARD_FACES) return false;
  if (incoming.length !== expectedTotal) return false;
  for (let i = 0; i < expectedTotal; i++) {
    if (!incoming[i]) return false;
  }
  return true;
}
