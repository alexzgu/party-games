import { describe, expect, it } from 'vitest';
import { isSpectatorJoin, leaderPid, SPECTATOR_JOIN_NAME } from './roles';

describe('room roles', () => {
  it('picks the first active human player as host and hands off to the oldest remaining on leave', () => {
    const players = [
      { pid: 'bot-1' },
      { pid: 'p1' },
      { pid: 'p2' },
      { pid: 'p3' },
    ];
    expect(leaderPid(players, [])).toBe('p1');
    // p1 leaves -> oldest remaining human is p2
    expect(leaderPid(players, ['p1'])).toBe('p2');
    // p2 leaves too -> p3 takes over
    expect(leaderPid(players, ['p1', 'p2'])).toBe('p3');
    // all humans gone -> null
    expect(leaderPid(players, ['p1', 'p2', 'p3'])).toBeNull();
  });

  it('prefers the oldest online human and falls back when only bots or removed players are online', () => {
    const players = ['bot-1', 'p1', 'p2', 'p3', 'p4'].map((pid) => ({ pid }));
    expect(leaderPid(players, ['p2'], undefined, new Set(['bot-1', 'p2', 'p4', 'p3']))).toBe('p3');
    expect(leaderPid(players, ['p2'], undefined, new Set(['bot-1', 'p2']))).toBe('p1');
  });

  it('recognizes spectator join requests without colliding with normal names', () => {
    expect(isSpectatorJoin(SPECTATOR_JOIN_NAME)).toBe(true);
    expect(isSpectatorJoin('  👀  ')).toBe(true);
    expect(isSpectatorJoin('Alex')).toBe(false);
  });
});
