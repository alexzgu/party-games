import { describe, expect, it } from 'vitest';
import { headline, shortNames } from './labels';
import type { View } from './view';

describe('Most Likely To names', () => {
  it('shows first names on the vote buttons, and the whole name where two players share one', () => {
    const names = shortNames([{ pid: 'a', name: 'Maya Lopez' }, { pid: 'b', name: 'Sam Park' }, { pid: 'c', name: 'sam' }, { pid: 'd', name: '🤖 Ada' }]);
    expect([...names.values()]).toEqual(['Maya', 'Sam Park', 'sam', '🤖 Ada']);
  });

  it('heads the reveal with the top-voted and their votes, sharing a tie', () => {
    const base: View = { phase: 'reveal', at: 1, left: null, total: 0, paused: false, n: 1, count: 10, players: [{ pid: 'a', name: 'Maya' }, { pid: 'b', name: 'Sam' }] };
    expect(headline({ ...base, tally: { counts: [{ pid: 'a', votes: 4 }, { pid: 'b', votes: 0 }], top: ['a'] } })).toBe('Maya: 4 votes');
    expect(headline({ ...base, tally: { counts: [{ pid: 'a', votes: 1 }, { pid: 'b', votes: 1 }], top: ['a', 'b'] } })).toBe('Maya & Sam: 1 vote each');
    expect(headline({ ...base, tally: { counts: [{ pid: 'a', votes: 0 }, { pid: 'b', votes: 0 }], top: [] } })).toBe('Nobody voted.');
  });
});
