import { describe, expect, it } from 'vitest';
import type { PhotoAlbum } from '../../lib/pictures/albums.svelte';
import {
  answerAsBot,
  applyAutoFlip,
  botGuess,
  buildAlbumFaces,
  buildVerdict,
  builtinFaces,
  checkHonestAnswer,
  confirmPassSecret,
  createPassGame,
  endPassTurn,
  evaluateGuess,
  guessInPass,
  isEligibleAlbum,
  isSyncedDeckReady,
  MAX_BOARD_FACES,
  MIN_ALBUM_PHOTOS,
  parseDuetMsg,
  pickBotQuestion,
  popUndo,
  pushUndo,
  remainingCandidates,
  remainingFaces,
  resolveGuess,
  selectAlbumFaceIds,
  shouldBotGuess,
  toggleFlip,
  type BoardFace,
  type VerdictMsg,
} from './logic';
import { isSyncPhotoUrl, parseSyncPhotoTile, SYNC_PHOTO_MAX_CHARS } from './photoSync';
import { QUESTION_BY_ID, QUESTIONS, ROSTER, ROSTER_BY_ID, traitSignature } from './roster';

const SAMPLE_IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function makeAlbum(count: number): PhotoAlbum {
  return {
    id: 'alb-friends',
    name: 'House Party',
    updated: 1000,
    items: Array.from({ length: count }, (_, i) => ({ id: `pic-${i + 1}`, answer: `Friend ${i + 1}` })),
  };
}

describe('roster & questions invariants', () => {
  it('has 24 uniquely named characters with 24 unique trait signatures across QUESTIONS', () => {
    expect(ROSTER).toHaveLength(24);
    expect(new Set(ROSTER.map((c) => c.id)).size).toBe(24);
    expect(new Set(ROSTER.map((c) => c.name)).size).toBe(24);

    const sigs = ROSTER.map(traitSignature);
    expect(new Set(sigs).size).toBe(24);
  });

  it('keeps major binary traits balanced so every question splits the board meaningfully', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(18);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);

    const count = (id: string) => ROSTER.filter((c) => QUESTION_BY_ID.get(id)!.matches(c)).length;
    for (const major of ['glasses', 'hat', 'earrings', 'dark-hair', 'light-hair', 'facial-hair', 'freckles', 'open-smile']) {
      const n = count(major);
      expect(n, major).toBeGreaterThanOrEqual(7);
      expect(n, major).toBeLessThanOrEqual(11);
    }
    // Every question must split the full roster (neither 0 nor 24)
    for (const q of QUESTIONS) {
      const n = ROSTER.filter((c) => q.matches(c)).length;
      expect(n, q.id).toBeGreaterThan(0);
      expect(n, q.id).toBeLessThan(24);
    }
  });

  it('never hides a bald head or top bun under a hat', () => {
    for (const c of ROSTER) {
      if (c.hairStyle === 'bald') {
        expect(c.hairColor, c.name).toBe('bald');
        expect(c.hat, c.name).toBe('none');
      }
      if (c.hairStyle === 'bun') {
        expect(c.hat, c.name).toBe('none');
      }
    }
  });
});

describe('bot AI', () => {
  it('Hard bot picks a question with the best 50/50 split (minimizing worst-case remaining)', () => {
    const q = pickBotQuestion(ROSTER, new Set(), 'hard', () => 0);
    expect(q).not.toBeNull();
    const yes = ROSTER.filter((c) => q!.matches(c)).length;
    const worst = Math.max(yes, ROSTER.length - yes);
    const optimalWorst = Math.min(
      ...QUESTIONS.map((cand) => {
        const y = ROSTER.filter((c) => cand.matches(c)).length;
        return Math.max(y, ROSTER.length - y);
      }),
    );
    expect(worst).toBe(optimalWorst);
  });

  it('Easy bot picks a valid unasked question that eliminates at least one candidate', () => {
    const asked = new Set(['glasses', 'hat']);
    const q = pickBotQuestion(ROSTER, asked, 'easy', () => 0.4);
    expect(q).not.toBeNull();
    expect(asked.has(q!.id)).toBe(false);
    const yes = ROSTER.filter((c) => q!.matches(c)).length;
    expect(yes).toBeGreaterThan(0);
    expect(yes).toBeLessThan(ROSTER.length);
  });

  it('excludes previously missed guesses from remainingCandidates in 2-strike mode', () => {
    const all = remainingCandidates([]);
    expect(all).toHaveLength(24);
    const afterMiss = remainingCandidates([], [ROSTER[0].id, ROSTER[1].id]);
    expect(afterMiss).toHaveLength(22);
    expect(afterMiss.some((c) => c.id === ROSTER[0].id || c.id === ROSTER[1].id)).toBe(false);
  });

  it('narrows down to a single unique character for every character in ROSTER using Hard bot', () => {
    for (const secret of ROSTER) {
      const asked: { questionId: string; answer: boolean }[] = [];
      let guard = 0;
      while (guard++ < 15) {
        const cands = remainingCandidates(asked);
        if (shouldBotGuess(cands, 'hard', () => 0.5)) {
          expect(botGuess(cands, () => 0).id).toBe(secret.id);
          break;
        }
        const q = pickBotQuestion(cands, new Set(asked.map((a) => a.questionId)), 'hard', () => 0);
        expect(q, secret.name).not.toBeNull();
        asked.push({ questionId: q!.id, answer: q!.matches(secret) });
      }
      expect(guard, secret.name).toBeLessThanOrEqual(10);
    }
  });

  it('guesses when 1 candidate remains, and Easy bot can guess at 2 candidates', () => {
    const one = [ROSTER[0]];
    const two = [ROSTER[0], ROSTER[1]];
    expect(shouldBotGuess(one, 'hard')).toBe(true);
    expect(shouldBotGuess(one, 'easy')).toBe(true);
    expect(shouldBotGuess(two, 'hard', () => 0.1)).toBe(false);
    expect(shouldBotGuess(two, 'easy', () => 0.2)).toBe(true);
    expect(shouldBotGuess(two, 'easy', () => 0.8)).toBe(false);
    expect(pickBotQuestion(one, new Set(), 'hard')).toBeNull();
  });

  it('answers truthfully as bot and detects dishonest answers against player secret', () => {
    const maya = ROSTER_BY_ID.get('maya')!;
    const glasses = QUESTION_BY_ID.get('glasses')!;
    expect(answerAsBot('maya', 'glasses')).toBe(true);
    expect(answerAsBot('leo', 'glasses')).toBe(false);
    expect(answerAsBot('nope', 'glasses')).toBeNull();
    expect(checkHonestAnswer(maya, glasses, true)).toBe(true);
    expect(checkHonestAnswer(maya, glasses, false)).toBe(false);
  });
});

describe('board helpers, auto-flip & undo', () => {
  it('toggles flips, computes remaining count, and auto-flips non-matching faces', () => {
    const faces = builtinFaces(42);
    expect(faces).toHaveLength(24);
    expect(builtinFaces(42).map((f) => f.id)).toEqual(faces.map((f) => f.id));

    const flipped1 = toggleFlip([], 'maya');
    expect(flipped1).toEqual(['maya']);
    expect(toggleFlip(flipped1, 'maya')).toEqual([]);
    expect(remainingFaces(faces, flipped1)).toHaveLength(23);

    const glasses = QUESTION_BY_ID.get('glasses')!;
    const { nextFlipped, newlyFlipped } = applyAutoFlip(faces, [], glasses, true);
    const glassesCount = ROSTER.filter((c) => c.glasses).length;
    expect(newlyFlipped).toHaveLength(24 - glassesCount);
    expect(remainingFaces(faces, nextFlipped)).toHaveLength(glassesCount);
    expect(remainingFaces(faces, nextFlipped).every((f) => f.char?.glasses)).toBe(true);
  });

  it('tracks undo snapshots cleanly', () => {
    let stack = pushUndo([], []);
    stack = pushUndo(stack, ['maya']);
    const first = popUndo(stack);
    expect(first.prev).toEqual(['maya']);
    const second = popUndo(first.stack);
    expect(second.prev).toEqual([]);
    const empty = popUndo(second.stack);
    expect(empty.prev).toBeNull();
  });
});

describe('pass-and-play & My Photos albums', () => {
  it('enforces 12–24 album bounds and gracefully skips missing photos', () => {
    const tooSmall = makeAlbum(MIN_ALBUM_PHOTOS - 1);
    const exact = makeAlbum(MIN_ALBUM_PHOTOS);
    const huge = makeAlbum(30);

    expect(isEligibleAlbum(tooSmall)).toBe(false);
    expect(selectAlbumFaceIds(tooSmall)).toEqual([]);

    expect(isEligibleAlbum(exact)).toBe(true);
    expect(selectAlbumFaceIds(exact)).toHaveLength(12);

    const picked = selectAlbumFaceIds(huge, () => 0.5);
    expect(picked).toHaveLength(MAX_BOARD_FACES);

    const photoMap = new Map<string, string>(picked.slice(0, 14).map((id) => [id, SAMPLE_IMG]));
    const built = buildAlbumFaces(huge, picked, photoMap);
    expect(built).toHaveLength(14);
    expect(built[0].photoUrl).toBe(SAMPLE_IMG);
  });

  it('runs secret picking, turn handoffs, and 1-shot vs 2-strike guesses', () => {
    let s = createPassGame({ names: ['Alex', 'Sam'], strikes: 2, deck: 'builtin', deckName: 'Built-in Faces' });
    s = confirmPassSecret(s, 'maya');
    expect(s.phase).toBe('handoff');
    expect(s.active).toBe(1);
    expect(s.afterHandoff).toBe('pick');

    s = { ...s, phase: 'pick' };
    s = confirmPassSecret(s, 'leo');
    expect(s.phase).toBe('handoff');
    expect(s.active).toBe(0);
    expect(s.afterHandoff).toBe('play');

    s = { ...s, phase: 'play' };
    s = endPassTurn(s);
    expect(s.active).toBe(1);
    expect(s.turns).toBe(1);

    // Miss #1 with 2 strikes flips face down and passes turn
    s = { ...s, phase: 'play' };
    const miss1 = guessInPass(s, 'nora', 'Nora');
    expect(miss1.hit).toBe(false);
    expect(miss1.state.phase).toBe('handoff');
    expect(miss1.state.misses).toEqual([0, 1]);
    expect(miss1.state.flipped[1]).toContain('nora');

    // Hit wins immediately
    const win = guessInPass({ ...miss1.state, phase: 'play', active: 0 }, 'leo', 'Leo');
    expect(win.hit).toBe(true);
    expect(win.state.phase).toBe('over');
    expect(win.state.winner).toBe(0);
    expect(evaluateGuess('leo', 'leo')).toBe(true);
  });
});

describe('2-phone Duet protocol & secret privacy', () => {
  it('validates messages and rejects malformed or oversized payloads', () => {
    expect(parseDuetMsg({ t: 'setup', deck: 'builtin', seed: 123, strikes: 1 })).toEqual({ t: 'setup', deck: 'builtin', seed: 123, strikes: 1 });
    expect(parseDuetMsg({ t: 'setup', deck: 'builtin', seed: 0, strikes: 1 })).toBeNull();
    expect(parseDuetMsg({ t: 'setup', deck: 'album', total: 16, albumName: 'Trip', strikes: 2 })).toEqual({ t: 'setup', deck: 'album', total: 16, albumName: 'Trip', strikes: 2 });
    expect(parseDuetMsg({ t: 'setup', deck: 'album', total: 5, albumName: 'Small', strikes: 1 })).toBeNull();
    expect(parseDuetMsg({ t: 'left', n: 12 })).toEqual({ t: 'left', n: 12 });
    expect(parseDuetMsg({ t: 'left', n: 99 })).toBeNull();
    expect(parseDuetMsg({ t: 'ready' })).toEqual({ t: 'ready' });
    expect(parseDuetMsg({ t: 'guess', id: 'maya' })).toEqual({ t: 'guess', id: 'maya' });
    expect(parseDuetMsg({ t: 'guess', id: 'maya', seq: 3 })).toEqual({ t: 'guess', id: 'maya', seq: 3 });
    expect(parseDuetMsg({ t: 'guess', id: 'maya', seq: 0 })).toBeNull();
    expect(parseDuetMsg({ t: 'guess', id: 'maya', seq: -1 })).toBeNull();
    expect(parseDuetMsg({ t: 'verdict', guessId: 'maya', hit: true, over: true, secretId: 'maya', seq: 3 })).toEqual({
      t: 'verdict', guessId: 'maya', hit: true, over: true, secretId: 'maya', seq: 3,
    });
    expect(parseDuetMsg({ t: 'verdict', guessId: 'maya', hit: true, over: true, seq: 0 })).toBeNull();
    expect(parseDuetMsg({ t: 'photo', i: 0, id: 'p1', name: 'Alex', dataUrl: SAMPLE_IMG })).not.toBeNull();
    expect(parseDuetMsg({ t: 'photo', i: 0, id: 'p1', name: 'Alex', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })).toBeNull();
    expect(isSyncPhotoUrl(SAMPLE_IMG)).toBe(true);
    expect(isSyncPhotoUrl('data:image/png;base64,' + 'A'.repeat(SYNC_PHOTO_MAX_CHARS))).toBe(false);
    expect(parseSyncPhotoTile({ i: 20, id: 'p1', name: 'Alex', dataUrl: SAMPLE_IMG }, 16)).toBeNull();
  });

  it('never leaks secretId on a non-fatal miss, and reveals it on game-ending verdicts', () => {
    const strike1 = buildVerdict('maya', 'leo', 0, 2);
    expect(strike1.nextMisses).toBe(1);
    expect(strike1.msg).toEqual({ t: 'verdict', guessId: 'leo', hit: false, over: false });
    expect(strike1.msg.secretId).toBeUndefined();

    const strike2 = buildVerdict('maya', 'nora', 1, 2);
    expect(strike2.nextMisses).toBe(2);
    expect(strike2.msg).toEqual({ t: 'verdict', guessId: 'nora', hit: false, over: true, secretId: 'maya' });

    const hit = buildVerdict('maya', 'maya', 0, 1);
    expect(hit.msg).toEqual({ t: 'verdict', guessId: 'maya', hit: true, over: true, secretId: 'maya' });
  });

  it('deduplicates resent guesses by seq so reconnect/Resend never charges 2 strikes', () => {
    const seen = new Map<number, VerdictMsg>();
    const first = resolveGuess('maya', 'leo', 1, 0, 2, seen);
    expect(first.duplicate).toBe(false);
    expect(first.nextMisses).toBe(1);
    expect(first.msg).toEqual({ t: 'verdict', guessId: 'leo', hit: false, over: false, seq: 1 });

    // Resending the same seq returns the exact cached verdict and does not increment misses.
    const dup = resolveGuess('maya', 'leo', 1, first.nextMisses, 2, seen);
    expect(dup.duplicate).toBe(true);
    expect(dup.nextMisses).toBe(1);
    expect(dup.msg).toEqual(first.msg);

    // A new seq charges the second strike and ends the round.
    const second = resolveGuess('maya', 'nora', 2, dup.nextMisses, 2, seen);
    expect(second.duplicate).toBe(false);
    expect(second.nextMisses).toBe(2);
    expect(second.msg).toEqual({ t: 'verdict', guessId: 'nora', hit: false, over: true, secretId: 'maya', seq: 2 });

    // Resending the game-ending seq still replays the cached verdict safely.
    const dupEnd = resolveGuess('maya', 'nora', 2, second.nextMisses, 2, seen);
    expect(dupEnd.duplicate).toBe(true);
    expect(dupEnd.nextMisses).toBe(2);
    expect(dupEnd.msg).toEqual(second.msg);
  });

  it('requires every expected synced photo tile before transitioning to pick', () => {
    const tile = (i: number): BoardFace => ({ id: `p${i}`, name: `Friend ${i}`, photoUrl: SAMPLE_IMG });
    const full16 = Array.from({ length: 16 }, (_, i) => tile(i));
    expect(isSyncedDeckReady(full16, 16)).toBe(true);

    // Missing even 1 tile out of 16 (even though 15 >= MIN_ALBUM_PHOTOS) must NOT be ready.
    const partial15: (BoardFace | undefined)[] = [...full16];
    partial15[7] = undefined;
    expect(isSyncedDeckReady(partial15, 16)).toBe(false);

    // Short array or invalid expected totals are rejected.
    expect(isSyncedDeckReady(full16.slice(0, 12), 16)).toBe(false);
    expect(isSyncedDeckReady(full16.slice(0, 11), 11)).toBe(false);
    expect(isSyncedDeckReady(full16, 0)).toBe(false);

    // Sparse arrays (holes created by `new Array(16)`) must never pass `.every()` vacuously.
    const emptySparse = new Array<BoardFace | undefined>(16);
    expect(isSyncedDeckReady(emptySparse, 16)).toBe(false);

    const partialSparse = new Array<BoardFace | undefined>(16);
    partialSparse[0] = tile(0);
    partialSparse[5] = tile(5);
    partialSparse[15] = tile(15);
    expect(isSyncedDeckReady(partialSparse, 16)).toBe(false);

    for (let i = 0; i < 16; i++) partialSparse[i] = tile(i);
    expect(isSyncedDeckReady(partialSparse, 16)).toBe(true);
  });
});
