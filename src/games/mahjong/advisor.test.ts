import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advise } from './advisor';
import { DEFAULT_ADVISOR, loadAdvisorPrefs, saveAdvisorPrefs, subscribeAdvisor } from './advisorPrefs';
import { DEFAULT_SETTINGS } from './logic';
import { sortTiles, type TileId, type TileKind } from './tiles';
import type { SeatView, View } from './view';

const tid = (kind: TileKind, copy = 0): TileId => kind * 4 + copy;

function makeSeat(seat: number, overrides: Partial<SeatView> = {}): SeatView {
  return {
    seat,
    pid: `p${seat}`,
    name: `Player ${seat}`,
    score: 0,
    seatWind: seat as 0 | 1 | 2 | 3,
    isDealer: seat === 0,
    isBot: false,
    online: true,
    left: false,
    handCount: 13,
    melds: [],
    discards: [],
    tenpai: false,
    ...overrides,
  };
}

function makeView(overrides: Partial<View> = {}): View {
  return {
    id: 'g1',
    code: 'ABCD',
    phase: 'discard',
    at: 1,
    paused: false,
    left: 20000,
    total: 25000,
    handIndex: 0,
    totalHands: 4,
    roundWind: 0,
    dealer: 0,
    turn: 0,
    wallLeft: 50,
    deadWallLeft: 14,
    settings: { ...DEFAULT_SETTINGS, minFan: 0, hints: true },
    players: [
      { pid: 'p0', name: 'Player 0', score: 0, isBot: false, online: true },
      { pid: 'p1', name: 'Player 1', score: 0, isBot: true, online: true },
      { pid: 'p2', name: 'Player 2', score: 0, isBot: true, online: true },
      { pid: 'p3', name: 'Player 3', score: 0, isBot: true, online: true },
    ],
    seats: [makeSeat(0), makeSeat(1), makeSeat(2), makeSeat(3)],
    pending: null,
    discardPool: [],
    lastAction: null,
    events: [],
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
    ...overrides,
  };
}

describe('advisorPrefs', () => {
  let store: Map<string, string>;

  beforeEach(() => {
    store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults to disabled and persists under hr:mahjong:advisor', () => {
    expect(loadAdvisorPrefs()).toEqual(DEFAULT_ADVISOR);
    expect(loadAdvisorPrefs()).toEqual({ enabled: false });

    const saved = saveAdvisorPrefs({ enabled: true });
    expect(saved).toEqual({ enabled: true });
    expect(store.get('hr:mahjong:advisor')).toBe(JSON.stringify({ enabled: true }));
    expect(loadAdvisorPrefs()).toEqual({ enabled: true });

    saveAdvisorPrefs({ enabled: false });
    expect(loadAdvisorPrefs()).toEqual({ enabled: false });
  });

  it('notifies subscribers safely and supports unsubscribe', () => {
    const received: boolean[] = [];
    const unsub = subscribeAdvisor((p) => received.push(p.enabled));
    const unsubThrow = subscribeAdvisor(() => {
      throw new Error('boom');
    });

    saveAdvisorPrefs({ enabled: true });
    expect(received).toEqual([true]);

    unsub();
    unsubThrow();
    saveAdvisorPrefs({ enabled: false });
    expect(received).toEqual([true]);
  });

  it('falls back safely on corrupt JSON or wrong shape', () => {
    store.set('hr:mahjong:advisor', '{bad json');
    expect(loadAdvisorPrefs()).toEqual(DEFAULT_ADVISOR);

    store.set('hr:mahjong:advisor', JSON.stringify({ enabled: 'yes' }));
    expect(loadAdvisorPrefs()).toEqual(DEFAULT_ADVISOR);

    store.set('hr:mahjong:advisor', JSON.stringify([1, 2, 3]));
    expect(loadAdvisorPrefs()).toEqual(DEFAULT_ADVISOR);
  });
});

describe('advise(v)', () => {
  it('returns null for spectators, missing seat, inactive phases, opponent turn, or submitted claim', () => {
    const sampleHand = sortTiles([tid(0), tid(1), tid(2), tid(3), tid(4)]);

    expect(advise(makeView({ spectator: true, myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ mySeat: null, myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ phase: 'lobby', myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ phase: 'handOver', myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ phase: 'over', myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ phase: 'discard', myTurn: false, myHand: sampleHand }))).toBeNull();
    expect(advise(makeView({ phase: 'discard', myTurn: true, myHand: [] }))).toBeNull();

    // Claim phase without pending, options, or with already-submitted claim
    expect(advise(makeView({ phase: 'claim', pending: null, claimOptions: null, myClaim: null }))).toBeNull();
    expect(
      advise(
        makeView({
          phase: 'claim',
          pending: { tile: tid(31, 2), from: 1 },
          claimOptions: { win: false, kong: false, pong: true, chows: [] },
          myClaim: 'pass',
        }),
      ),
    ).toBeNull();
  });

  it('picks the Tenpai discard with the most live waits even when settings.hints is false', () => {
    // 1m-2m-3m, 4m-5m-6m, 7m-8m-9m, 2p-3p-4p, 5s, 8s (Wait: discard 5s waits on 8s; discard 8s waits on 5s)
    // Put 3 copies of 8s in opponent discards so discarding 8s (wait on 5s = 3 live) beats discarding 5s (wait on 8s = 0 live).
    const hand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(3, 0), tid(4, 0), tid(5, 0),
      tid(6, 0), tid(7, 0), tid(8, 0),
      tid(10, 0), tid(11, 0), tid(12, 0),
      tid(22, 0), // 5 Bamboo (kind 22)
      tid(25, 0), // 8 Bamboo (kind 25)
    ]);

    const v = makeView({
      settings: { ...DEFAULT_SETTINGS, minFan: 0, hints: false },
      myHand: hand,
      tenpaiMap: null,
      seats: [
        makeSeat(0, { handCount: 14 }),
        makeSeat(1, { discards: [tid(25, 1), tid(25, 2)] }),
        makeSeat(2, { discards: [tid(25, 3)] }),
        makeSeat(3),
      ],
    });

    const advice = advise(v);
    expect(advice).not.toBeNull();
    expect(advice?.phase).toBe('discard');
    expect(advice?.recommendedDiscard?.tenpaiAfter).toBe(true);
    expect(advice?.recommendedDiscard?.kind).toBe(25);
    expect(advice?.recommendedDiscard?.waitKinds).toEqual([22]);
    expect(advice?.recommendedDiscard?.waits).toBe(3);
    expect(advice?.recommendedDiscard?.reason).toContain('3 live waits');
  });

  it('recommends discarding an isolated non-valuable wind with a clear reason', () => {
    // Seat wind East (27), Round wind East (27); isolated West Wind (29) should be discarded.
    const hand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0), tid(11, 0),
      tid(18, 0), tid(19, 0),
      tid(22, 0), tid(23, 0),
      tid(31, 0),
      tid(29, 0), // West Wind (non-valuable)
    ]);

    const advice = advise(makeView({ myHand: hand, roundWind: 0 }));
    expect(advice?.recommendedDiscard?.kind).toBe(29);
    expect(advice?.recommendedDiscard?.tenpaiAfter).toBe(false);
    expect(advice?.recommendedDiscard?.reason).toBe('Isolated wind — least useful to your hand');
  });

  it('recognizes a dead-safe discard with 3 copies already visible on the table', () => {
    // Two isolated middle tiles: 4m (kind 3, 0 seen on table) vs 4p (kind 12, 3 seen on table).
    // Both have identical hand value; safety bonus (+0.9) should prefer 4p and explain it is dead-safe.
    const nonTenpaiHand = sortTiles([
      tid(0, 0), tid(0, 1), // pair 1m (blocks 1m-2m-3m)
      tid(3, 0), // isolated 4m
      tid(7, 0), tid(8, 0), // 8-9m
      tid(12, 0), // isolated 4p (3 seen on table)
      tid(18, 0), tid(19, 0), // 1-2s
      tid(22, 0), tid(23, 0), // 5-6s
      tid(25, 0), tid(25, 1), // pair 8s
      tid(31, 0), tid(31, 1), // pair Red Dragon
    ]);

    const advice = advise(
      makeView({
        myHand: nonTenpaiHand,
        seats: [
          makeSeat(0, { handCount: 14 }),
          makeSeat(1, { discards: [tid(12, 1), tid(12, 2)] }),
          makeSeat(2, { discards: [tid(12, 3)] }),
          makeSeat(3),
        ],
      }),
    );

    expect(advice?.recommendedDiscard?.kind).toBe(12);
    expect(advice?.recommendedDiscard?.reason).toBe('Safe discard — 3 copies already seen on the table');
  });

  it('recommends immediate self-draw win (zimo) when canSelfWin is true', () => {
    const hand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(3, 0), tid(4, 0), tid(5, 0),
      tid(6, 0), tid(7, 0), tid(8, 0),
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(31, 0), tid(31, 1),
    ]);

    const advice = advise(makeView({ myHand: hand, canSelfWin: true, selfWinFan: 4 }));
    expect(advice).toEqual({
      phase: 'discard',
      selfAction: {
        kind: 'zimo',
        reason: '4 Fan — Self-draw! All 3 opponents pay.',
      },
      headline: 'Win now (4 Fan self-draw)',
    });
  });

  it('distinguishes concealed kong (ankong) from added kong (addkong)', () => {
    // Ankong: 4 copies of Red Dragon (31) in hand
    const ankongHand = sortTiles([
      tid(31, 0), tid(31, 1), tid(31, 2), tid(31, 3),
      tid(0, 0), tid(1, 0),
      tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0),
      tid(18, 0), tid(20, 0),
      tid(22, 0), tid(24, 0),
    ]);
    const anAdvice = advise(makeView({ myHand: ankongHand, selfKongKinds: [31] }));
    expect(anAdvice?.selfAction?.kind).toBe('ankong');
    expect(anAdvice?.selfAction?.tileKind).toBe(31);
    expect(anAdvice?.selfAction?.reason).toContain('Concealed Kong of Red Dragon');
    expect(anAdvice?.headline).toContain('Consider Concealed Kong (Red Dragon)');

    // Addkong: 1 copy of Red Dragon (31) in hand + exposed Pong of Red Dragon
    const addkongHand = sortTiles([
      tid(31, 3),
      tid(0, 0), tid(1, 0),
      tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0),
      tid(18, 0), tid(20, 0),
      tid(22, 0), tid(24, 0),
    ]);
    const addAdvice = advise(
      makeView({
        myHand: addkongHand,
        selfKongKinds: [31],
        seats: [
          makeSeat(0, {
            handCount: 11,
            melds: [{ kind: 'pong', tiles: [tid(31, 0), tid(31, 1), tid(31, 2)], from: 2 }],
          }),
          makeSeat(1),
          makeSeat(2),
          makeSeat(3),
        ],
      }),
    );
    expect(addAdvice?.selfAction?.kind).toBe('addkong');
    expect(addAdvice?.selfAction?.tileKind).toBe(31);
    expect(addAdvice?.selfAction?.reason).toContain('Add 4th Red Dragon');
    expect(addAdvice?.headline).toContain('Consider Added Kong (Red Dragon)');
  });

  it('handles claim phase: win (hu), valuable pong, and pass when already Tenpai', () => {
    const baseHand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0),
      tid(18, 0), tid(20, 0),
      tid(22, 0), tid(24, 0),
      tid(31, 0), tid(31, 1),
    ]);

    // Hu (win)
    const huAdvice = advise(
      makeView({
        phase: 'claim',
        myTurn: false,
        myHand: baseHand,
        pending: { tile: tid(31, 2), from: 1 },
        claimOptions: { win: true, winFan: 3, kong: false, pong: true, chows: [] },
      }),
    );
    expect(huAdvice?.recommendedClaim?.kind).toBe('hu');
    expect(huAdvice?.recommendedClaim?.reason).toContain('3 Fan');
    expect(huAdvice?.headline).toBe('Call Mahjong!');

    // Valuable dragon pong
    const pongAdvice = advise(
      makeView({
        phase: 'claim',
        myTurn: false,
        myHand: baseHand,
        pending: { tile: tid(31, 2), from: 1 },
        claimOptions: { win: false, kong: false, pong: true, chows: [] },
      }),
    );
    expect(pongAdvice?.recommendedClaim?.kind).toBe('pong');
    expect(pongAdvice?.recommendedClaim?.reason).toContain('+1 Fan');
    expect(pongAdvice?.headline).toBe('Claim Pong');

    // Pass when already Tenpai
    const tenpaiHand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(3, 0), tid(4, 0), tid(5, 0),
      tid(6, 0), tid(7, 0), tid(8, 0),
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(31, 0),
    ]);
    const passAdvice = advise(
      makeView({
        phase: 'claim',
        myTurn: false,
        myHand: tenpaiHand,
        waiting: [{ kind: 31, fan: 1 }],
        pending: { tile: tid(1, 1), from: 3 },
        claimOptions: { win: false, kong: false, pong: false, chows: [[tid(0, 0), tid(2, 0)]] },
      }),
    );
    expect(passAdvice?.recommendedClaim?.kind).toBe('pass');
    expect(passAdvice?.recommendedClaim?.reason).toBe(
      "Pass — you're already 1 tile from winning; keep your wait intact",
    );
    expect(passAdvice?.headline).toBe('Pass');
  });

  it('is purely deterministic across repeated calls', () => {
    const hand = sortTiles([
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(4, 0), tid(5, 0),
      tid(9, 0), tid(10, 0), tid(11, 0),
      tid(18, 0), tid(19, 0),
      tid(22, 0), tid(23, 0),
      tid(31, 0), tid(28, 0),
    ]);
    const v = makeView({ myHand: hand, roundWind: 0 });
    expect(advise(v)).toEqual(advise(v));
  });
});
