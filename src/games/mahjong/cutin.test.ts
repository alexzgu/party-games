import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const voiceMocks = vi.hoisted(() => ({
  playCallout: vi.fn(async () => true),
}));

vi.mock('./voice', () => ({
  calloutForAction: (kind: string) => {
    if (kind === 'discard') return null;
    if (kind === 'ckong' || kind === 'akong') return 'kong';
    return kind;
  },
  playCallout: voiceMocks.playCallout,
}));

import { createCutInTracker, eventToCutIn } from './cutin.svelte';
import type { ActionEvent } from './logic';
import type { SeatView, View } from './view';

const SEATS: SeatView[] = [
  { seat: 0, pid: 'p0', name: 'Alice', score: 0, seatWind: 0, isDealer: true, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 1, pid: 'p1', name: 'Bob', score: 0, seatWind: 1, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 2, pid: 'p2', name: 'Carol', score: 0, seatWind: 2, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
  { seat: 3, pid: 'p3', name: 'Dan', score: 0, seatWind: 3, isDealer: false, isBot: false, online: true, left: false, handCount: 13, melds: [], discards: [] },
];

function makeView(opts: { id?: string; handIndex?: number; events?: ActionEvent[] } = {}): View {
  return {
    id: opts.id ?? 'game-1',
    code: 'ABCD',
    phase: 'discard',
    at: 0,
    paused: false,
    left: null,
    total: null,
    handIndex: opts.handIndex ?? 0,
    totalHands: 4,
    roundWind: 0,
    dealer: 0,
    turn: 0,
    wallLeft: 50,
    deadWallLeft: 14,
    settings: { hands: 4, minFan: 3, turnMs: 25_000, labels: true, hints: true },
    players: [],
    seats: SEATS,
    pending: null,
    discardPool: [],
    lastAction: null,
    events: opts.events ?? [],
    lastOutcome: null,
    history: [],
    me: 'p0',
    mySeat: 0,
    myTurn: true,
    spectator: false,
    spectators: 0,
    hostPid: 'p0',
    canStart: false,
    myHand: [],
    myDrawn: null,
    canSelfWin: false,
    selfWinFan: null,
    selfKongKinds: [],
    claimOptions: null,
    myClaim: null,
    waiting: [],
    tenpaiMap: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  voiceMocks.playCallout.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('eventToCutIn', () => {
  it('sets unique key using handIndex:id and omits tile for concealed kong', () => {
    const pong = eventToCutIn({ id: 7, kind: 'pong', seat: 1, tile: 12 }, SEATS, 2);
    expect(pong?.key).toBe('2:7');
    expect(pong?.tile).toBe(12);

    const ckong = eventToCutIn({ id: 8, kind: 'ckong', seat: 0, tile: 33 }, SEATS, 2);
    expect(ckong?.key).toBe('2:8');
    expect(ckong?.tile).toBeUndefined();

    expect(eventToCutIn({ id: 9, kind: 'discard', seat: 0, tile: 1 }, SEATS, 2)).toBeNull();
    expect(eventToCutIn({ id: 10, kind: 'draw', seat: 0 }, SEATS, 2)).toBeNull();
  });
});

describe('createCutInTracker', () => {
  it('seeds without replaying history on initial load and on any handIndex jump', () => {
    const tracker = createCutInTracker();

    // Initial mid-hand load with existing events
    tracker.update(makeView({ handIndex: 0, events: [{ id: 1, kind: 'pong', seat: 0 }, { id: 2, kind: 'tenpai', seat: 1 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Fresh event in same hand plays normally
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'pong', seat: 0 },
        { id: 2, kind: 'tenpai', seat: 1 },
        { id: 3, kind: 'chow', seat: 2 },
      ],
    }));
    expect(tracker.active?.kind).toBe('chow');
    expect(tracker.active?.key).toBe('0:3');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('chow');

    voiceMocks.playCallout.mockClear();

    // Jump forward (e.g. reconnect to hand 2 with existing events) -> seed without replay
    tracker.update(makeView({ handIndex: 2, events: [{ id: 1, kind: 'win', seat: 3 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Jump back to hand 0 (e.g. rematch/reset) -> seed without replay
    tracker.update(makeView({ handIndex: 0, events: [{ id: 1, kind: 'pong', seat: 0 }] }));
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).not.toHaveBeenCalled();

    // Fresh event on reset hand 0 plays with key 0:2
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'pong', seat: 0 },
        { id: 2, kind: 'kong', seat: 1 },
      ],
    }));
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('kong');

    tracker.destroy();
  });

  it('shows win immediately when win/tsumo/robKong arrives alongside tenpai in the same tick', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'tsumo', seat: 1 },
      ],
    }));
    expect(tracker.active?.kind).toBe('tsumo');
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('tsumo');

    // No tenpai flashes after win expires
    vi.advanceTimersByTime(2000);
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);

    // Even if win precedes tenpai in the batch, win still wins
    voiceMocks.playCallout.mockClear();
    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 3, kind: 'robKong', seat: 2 },
        { id: 4, kind: 'tenpai', seat: 3 },
      ],
    }));
    expect(tracker.active?.kind).toBe('robKong');
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('robKong');

    tracker.destroy();
  });

  it('shows tenpai cut-in AND still plays draw voice when both arrive in one tick', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'draw', seat: 0 },
      ],
    }));

    expect(tracker.active?.kind).toBe('tenpai');
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(1);
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('tenpai');

    // Once tenpai finishes, draw voice fires without dropping
    vi.advanceTimersByTime(1200);
    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledTimes(2);
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(2, 'draw');

    tracker.destroy();
  });

  it('queues multiple non-win cut-ins arriving in one tick in order without dropping', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [
        { id: 1, kind: 'tenpai', seat: 0 },
        { id: 2, kind: 'pong', seat: 1 },
      ],
    }));

    expect(tracker.active?.kind).toBe('tenpai');
    expect(tracker.active?.key).toBe('0:1');
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(1, 'tenpai');

    vi.advanceTimersByTime(1200);
    expect(tracker.active?.kind).toBe('pong');
    expect(tracker.active?.key).toBe('0:2');
    expect(voiceMocks.playCallout).toHaveBeenNthCalledWith(2, 'pong');

    vi.advanceTimersByTime(1200);
    expect(tracker.active).toBeNull();

    tracker.destroy();
  });

  it('plays draw voice immediately when draw arrives alone', () => {
    const tracker = createCutInTracker();
    tracker.update(makeView({ handIndex: 0, events: [] }));

    tracker.update(makeView({
      handIndex: 0,
      events: [{ id: 1, kind: 'draw', seat: 0 }],
    }));

    expect(tracker.active).toBeNull();
    expect(voiceMocks.playCallout).toHaveBeenCalledWith('draw');

    tracker.destroy();
  });
});
