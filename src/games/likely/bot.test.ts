import { describe, expect, it } from 'vitest';
import { seeded } from '../../lib/room/bots';
import { likelyBrain } from './bot';
import { readToHost } from './protocol';
import type { View } from './view';

const players = [{ pid: 'b1', name: '🤖 Ada' }, { pid: 'p2', name: 'Maya' }, { pid: 'p3', name: 'Sam' }];
const base: View = { phase: 'vote', at: 5, n: 2, count: 10, left: 15000, total: 20000, paused: false, prompt: 'text the wrong person', players };
const decide = (v: Partial<View>, seed = 3) => likelyBrain().decide({ view: { ...base, ...v }, me: 'b1', left: 15000, rand: seeded(seed), mem: {} });

describe('Most Likely To bot', () => {
  it('votes on the prompt in play after a short wait, once', () => {
    const plan = decide({})!;
    expect(plan.wait).toBeGreaterThanOrEqual(1000);
    expect(plan.wait).toBeLessThan(15000);
    const [m] = plan.act();
    expect(m).toMatchObject({ t: 'vote', at: 5, n: 2 });
    expect(readToHost(m)).toEqual(m); // the host reads it as sent, nothing dropped or added
    expect(decide({ mine: 'p2' })).toBeNull();
    expect(decide({ phase: 'reveal' })).toBeNull();
  });

  it('picks any player in the game at random, itself included', () => {
    const picks = new Set(Array.from({ length: 40 }, (_, i) => (decide({}, i)!.act()[0] as { to: string }).to));
    expect([...picks].sort()).toEqual(['b1', 'p2', 'p3']);
  });
});
