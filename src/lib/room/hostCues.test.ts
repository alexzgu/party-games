import { describe, expect, it } from 'vitest';
import { cuesFor, type Moment } from './hostCues';

const at = (m: Partial<Moment>): Moment => ({ step: 'a', kind: 'vote', got: 0, left: 20_000, ...m });

describe('the host screen’s cues', () => {
  it('stays silent on the first look, then marks each new step once', () => {
    expect(cuesFor(null, at({ kind: 'over' }))).toEqual([]);
    expect(cuesFor(at({}), at({ step: 'b', kind: 'reveal' }))).toEqual([{ play: 'reveal' }]);
    expect(cuesFor(at({ step: 'b', kind: 'reveal' }), at({ step: 'b', kind: 'reveal' }))).toEqual([]);
    expect(cuesFor(at({}), at({ step: 'b', kind: 'quiet' }))).toEqual([]);
  });

  it('marks each answer that comes in, and none that is taken back or belongs to the last step', () => {
    expect(cuesFor(at({ got: 1 }), at({ got: 2 }))).toEqual([{ play: 'arrive', n: 2 }]);
    expect(cuesFor(at({ got: 2 }), at({ got: 1 }))).toEqual([]);
    expect(cuesFor(at({ got: 0 }), at({ step: 'b', got: 3 }))).toEqual([{ play: 'count' }]);
  });

  it('ticks once a second at the end of a timed step, not while paused, at zero or in a reveal', () => {
    const tick = (from: number, to: number, m: Partial<Moment> = {}) => cuesFor(at({ ...m, left: from }), at({ ...m, left: to }));
    expect(tick(5200, 4900)).toEqual([{ play: 'tick' }]);
    expect(tick(4900, 4600)).toEqual([]);
    expect(tick(9200, 8900)).toEqual([]);
    expect(tick(200, 0)).toEqual([]);
    expect(tick(5200, 4900, { paused: true })).toEqual([]);
    expect(tick(5200, 4900, { kind: 'reveal' })).toEqual([]);
    expect(cuesFor(at({ left: null }), at({ left: null }))).toEqual([]);
  });
});
