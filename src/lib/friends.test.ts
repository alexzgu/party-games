import { describe, expect, it } from 'vitest';
import { AWAY_MAX, follow, FRIENDS_MAX, missing, readFriends, readNames } from './friends';

describe('the first time', () => {
  it('takes the longest of the games’ old lists and keeps the others’ names a tap away', () => {
    expect(readFriends(null, [['Ana', 'Ben'], null, ['Ana', 'Cleo', 'Dev'], ['Player 1', 'ben']])).toEqual({ now: ['Ana', 'Cleo', 'Dev'], away: ['Ben'] });
    expect(readFriends(null, [null, 'junk', {}])).toEqual({ now: [], away: [] });
  });
  it('ignores the old lists once there is one', () => {
    expect(readFriends({ now: [], away: ['Ben', 7] }, [['Ana']])).toEqual({ now: [], away: ['Ben'] });
  });
  it('reads anything stored: real names, each once, no more than fit', () => {
    expect(readNames(['Ana', 'ana', ' ', 3, 'x'.repeat(19), 'Ben'])).toEqual(['Ana', 'Ben']);
    expect(readNames(Array.from({ length: 40 }, (_, i) => `P${i}`))).toHaveLength(FRIENDS_MAX);
  });
});

describe('follow', () => {
  const f = { now: ['Ana', 'Ben', 'Cleo'], away: ['Dev'] };
  it('adds a late friend and brings back one who left', () => {
    expect(follow(f, f.now, [...f.now, 'Eli'])).toEqual({ now: ['Ana', 'Ben', 'Cleo', 'Eli'], away: ['Dev'] });
    expect(follow(f, f.now, [...f.now, 'Dev'])).toEqual({ now: ['Ana', 'Ben', 'Cleo', 'Dev'], away: [] });
  });
  it('remembers one taken off, but not a "Player 3"', () => {
    expect(follow(f, f.now, ['Ana', 'Cleo'])).toEqual({ now: ['Ana', 'Cleo'], away: ['Ben', 'Dev'] });
    expect(follow({ now: ['Ana', 'Player 2'], away: [] }, ['Ana', 'Player 2'], ['Ana'])).toEqual({ now: ['Ana'], away: [] });
  });
  it('corrects a name in its place', () => {
    expect(follow(f, f.now, ['Ana', 'Benny', 'Cleo'])).toEqual({ now: ['Ana', 'Benny', 'Cleo'], away: ['Dev'] });
  });
  it('takes only the changes from a saved game with other players', () => {
    expect(follow(f, ['Old', 'Pal'], ['Old', 'Pal', 'Eli']).now).toEqual(['Ana', 'Ben', 'Cleo', 'Eli']);
    expect(follow(f, ['Old', 'Ben'], ['Old'])).toEqual({ now: ['Ana', 'Cleo'], away: ['Ben', 'Dev'] });
    expect(follow(f, ['Old', 'Pal'], ['Old', 'Paul']).now).toEqual(['Ana', 'Ben', 'Cleo', 'Paul']); // not a friend yet: joins under the right name
    expect(follow(f, ['Old', 'Ben'], ['Old', 'Cleo']).now).toEqual(['Ana', 'Cleo']); // never twice
  });
  it('keeps within the most a game seats and forgets the oldest away', () => {
    const full = Array.from({ length: FRIENDS_MAX }, (_, i) => `P${i}`);
    expect(follow({ now: full, away: [] }, ['Old'], ['Old', 'Late']).now).toEqual(full);
    const away = Array.from({ length: AWAY_MAX }, (_, i) => `A${i}`);
    const next = follow({ now: ['Ana'], away }, ['Ana'], []);
    expect(next.away).toHaveLength(AWAY_MAX);
    expect(next.away[0]).toBe('Ana');
  });
});

it('offers whoever is not in this game: the ones playing elsewhere first', () => {
  expect(missing({ now: ['Ana', 'Player 2', 'Ben'], away: ['Dev'] }, ['ana'])).toEqual(['Ben', 'Dev']);
});
