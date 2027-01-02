import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StreamOptions } from '../../lib/claude';

const mockStreamLines = vi.fn<(opts: StreamOptions) => Promise<'done' | 'cut'>>();

vi.mock('../../lib/claude', () => {
  class ClaudeError extends Error {}
  return {
    ClaudeError,
    streamLines: (...args: [StreamOptions]) => mockStreamLines(...args),
  };
});

import { ClaudeError } from '../../lib/claude';
import { askMatchCoach } from '../../lib/fizz/aiCoach';
import { matchCoach, type MatchCoach } from '../../lib/fizz/matchHelp.svelte';
import { answerMahjongFaq, createMahjongCoach, MAHJONG_COACH_CHIPS } from './coach';
import { DEFAULT_SETTINGS, type Settings } from './logic';
import { tileShort, type TileId } from './tiles';
import type { View } from './view';

const tid = (kind: number, copy = 0): TileId => kind * 4 + copy;

function makeView(overrides: Partial<View> = {}): View {
  const settings: Settings = { ...DEFAULT_SETTINGS, ...(overrides.settings ?? {}) };
  const baseSeats: View['seats'] = [
    {
      seat: 0,
      pid: 'p0',
      name: 'Alice',
      score: 500,
      seatWind: 0,
      isDealer: true,
      isBot: false,
      online: true,
      left: false,
      handCount: 14,
      melds: [],
      discards: [tid(27, 0)],
    },
    {
      seat: 1,
      pid: 'p1',
      name: 'Bob',
      score: 500,
      seatWind: 1,
      isDealer: false,
      isBot: true,
      online: true,
      left: false,
      handCount: 13,
      melds: [{ kind: 'ckong', tiles: [-1, -1, -1, -1] }],
      discards: [tid(8, 0)],
    },
    {
      seat: 2,
      pid: 'p2',
      name: 'Carol',
      score: 500,
      seatWind: 2,
      isDealer: false,
      isBot: true,
      online: true,
      left: false,
      handCount: 13,
      melds: [],
      discards: [tid(17, 0)],
    },
    {
      seat: 3,
      pid: 'p3',
      name: 'Dan',
      score: 500,
      seatWind: 3,
      isDealer: false,
      isBot: true,
      online: true,
      left: false,
      handCount: 13,
      melds: [],
      discards: [tid(26, 0)],
    },
  ];

  return {
    id: 'g1',
    code: 'ABCD',
    phase: 'discard',
    at: 1,
    paused: false,
    left: 20000,
    total: 25000,
    handIndex: 1,
    totalHands: 4,
    roundWind: 0,
    dealer: 0,
    turn: 0,
    wallLeft: 52,
    deadWallLeft: 14,
    settings,
    players: [],
    seats: baseSeats,
    pending: null,
    discardPool: [],
    lastAction: null,
    lastOutcome: null,
    history: [],
    me: 'p0',
    mySeat: 0,
    myTurn: true,
    spectator: false,
    spectators: 0,
    hostPid: 'p0',
    canStart: false,
    // 14 tiles: Wan 1-2-3, Dots 1-2-3, Bamboo 1-2-3, 5m-5m, East, Red, White (waiting to build)
    myHand: [
      tid(0, 0), tid(1, 0), tid(2, 0),
      tid(9, 0), tid(10, 0), tid(11, 0),
      tid(18, 0), tid(19, 0), tid(20, 0),
      tid(4, 0), tid(4, 1),
      tid(27, 1), tid(31, 0), tid(33, 0),
    ],
    myDrawn: tid(33, 0),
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

// Hand one discard away from winning: 1-2-3m, 4-5-6m, 1-2-3p, 4-5s, 9s-9s + extra 30 (North Wind)
const NEAR_TENPAI_HAND: TileId[] = [
  tid(0, 0), tid(1, 0), tid(2, 0),
  tid(3, 0), tid(4, 0), tid(5, 0),
  tid(9, 0), tid(10, 0), tid(11, 0),
  tid(21, 0), tid(22, 0),
  tid(26, 0), tid(26, 1),
  tid(30, 0),
];

beforeEach(() => {
  mockStreamLines.mockReset();
  if (matchCoach.current) {
    const u = matchCoach.register(matchCoach.current);
    u();
  }
});

describe('matchCoach lifecycle', () => {
  it('registers, exposes current, and unregisters without clobbering a newer coach', () => {
    const first: MatchCoach = {
      game: 'mahjong',
      title: 'First',
      chips: [],
      answer: () => 'one',
    };
    const second: MatchCoach = {
      game: 'snark',
      title: 'Second',
      chips: [],
      answer: () => 'two',
    };

    const unregFirst = matchCoach.register(first);
    expect(matchCoach.current).toBe(first);

    const unregSecond = matchCoach.register(second);
    expect(matchCoach.current).toBe(second);

    // Calling the stale unregister MUST NOT clear the newer coach
    unregFirst();
    expect(matchCoach.current).toBe(second);

    unregSecond();
    expect(matchCoach.current).toBeNull();
  });
});

describe('createMahjongCoach', () => {
  it('exposes the expected metadata and chips', () => {
    const coach = createMahjongCoach(() => makeView());
    expect(coach.game).toBe('mahjong');
    expect(coach.title).toBe('Mahjong Coach');
    expect(coach.chips).toEqual(MAHJONG_COACH_CHIPS);
    expect(coach.chips.map((c) => c.label)).toEqual([
      'What should I play?',
      'Can I win?',
      'Pong vs Chow',
      'How does Fan work?',
    ]);
  });
});

describe('answerMahjongFaq — live hand advice', () => {
  it('recommends discarding a tile during the player’s turn', () => {
    const reply = answerMahjongFaq('What should I play?', makeView());
    expect(reply).toMatch(/Try discarding/i);
  });

  it('recommends Self-draw when canSelfWin is true', () => {
    const v = makeView({ canSelfWin: true, selfWinFan: 4 });
    const reply = answerMahjongFaq('What should I play?', v);
    expect(reply).toMatch(/Self-draw|自摸/i);
  });

  it('mentions both a self-kong opportunity and discard suggestion when both exist', () => {
    const v = makeView({
      myHand: [
        tid(0, 0), tid(1, 0), tid(2, 0),
        tid(9, 0), tid(10, 0), tid(11, 0),
        tid(18, 0), tid(19, 0), tid(20, 0),
        tid(31, 0), tid(31, 1), tid(31, 2), tid(31, 3),
        tid(30, 0),
      ],
      selfKongKinds: [31],
    });
    const reply = answerMahjongFaq('Any advice?', v);
    expect(reply).toMatch(/Kong/i);
    expect(reply).toMatch(/Red Dragon/i);
    expect(reply).toMatch(/Try discarding/i);
  });

  it('recommends claiming Mahjong on a winning discard', () => {
    const v = makeView({
      phase: 'claim',
      myTurn: false,
      turn: 1,
      myHand: NEAR_TENPAI_HAND.slice(0, 13),
      pending: { tile: tid(20, 0), from: 1 },
      claimOptions: { win: true, winFan: 3, kong: false, pong: false, chows: [] },
    });
    const reply = answerMahjongFaq('What should I claim?', v);
    expect(reply).toMatch(/Call Mahjong|食糊/i);
  });

  it('recommends Pass when claim options are weak or absent', () => {
    const v = makeView({
      phase: 'claim',
      myTurn: false,
      turn: 2,
      myHand: [
        tid(0, 0), tid(1, 0), tid(2, 0),
        tid(9, 0), tid(10, 0), tid(11, 0),
        tid(18, 0), tid(19, 0), tid(20, 0),
        tid(4, 0), tid(4, 1), tid(27, 1), tid(31, 0),
      ],
      pending: { tile: tid(8, 1), from: 2 },
      claimOptions: { win: false, kong: false, pong: false, chows: [] },
    });
    const reply = answerMahjongFaq('What should I play?', v);
    expect(reply).toMatch(/Pass/i);
  });

  it('tells the player whose turn it is when waiting', () => {
    const v = makeView({ myTurn: false, turn: 2 });
    const reply = answerMahjongFaq('hint', v);
    expect(reply).toContain('Carol');
  });

  it('explains live advice is for seated players when spectating or null', () => {
    expect(answerMahjongFaq('What should I play?', makeView({ spectator: true, mySeat: null }))).toMatch(/seated players/i);
    expect(answerMahjongFaq('best move', null)).toMatch(/seated players/i);
  });
});

describe('answerMahjongFaq — live win / waits status', () => {
  it('reports immediate Self-draw win', () => {
    const reply = answerMahjongFaq('Can I win?', makeView({ canSelfWin: true, selfWinFan: 5 }));
    expect(reply).toMatch(/Self-draw/i);
    expect(reply).toContain('5 Fan');
  });

  it('reports immediate claim win', () => {
    const v = makeView({
      phase: 'claim',
      myTurn: false,
      pending: { tile: tid(20, 0), from: 1 },
      claimOptions: { win: true, winFan: 3, kong: false, pong: false, chows: [] },
    });
    const reply = answerMahjongFaq('Can I win?', v);
    expect(reply).toMatch(/3 Bamboo/);
    expect(reply).toContain('3 Fan');
  });

  it('lists exact waits when already Tenpai', () => {
    const v = makeView({
      myTurn: false,
      waiting: [{ kind: 23, fan: 4 }, { kind: 26, fan: 4 }],
    });
    const reply = answerMahjongFaq('What am I waiting on?', v);
    expect(reply).toContain('6 Bamboo (4 Fan)');
    expect(reply).toContain('9 Bamboo (4 Fan)');
  });

  it('detects one-discard-away Tenpai even when hints are off and tenpaiMap is null', () => {
    const v = makeView({
      myHand: NEAR_TENPAI_HAND,
      myDrawn: tid(30, 0),
      tenpaiMap: null,
      settings: { ...DEFAULT_SETTINGS, hints: false, minFan: 0 },
    });
    const reply = answerMahjongFaq('Am I tenpai?', v);
    expect(reply).toMatch(/North Wind/);
    expect(reply).toMatch(/3 Bamboo/);
    expect(reply).toMatch(/6 Bamboo/);
  });

  it('reports not yet ready when no waits or tenpai discard exists', () => {
    const reply = answerMahjongFaq('How close am I?', makeView({ settings: { ...DEFAULT_SETTINGS, minFan: 3 } }));
    expect(reply).toMatch(/Not yet/i);
    expect(reply).toContain('min 3 Fan');
  });
});

describe('answerMahjongFaq — live table facts', () => {
  it('reports player seat wind and dealer status', () => {
    const reply = answerMahjongFaq('What is my wind?', makeView());
    expect(reply).toContain('East');
    expect(reply).toMatch(/Dealer/i);
  });

  it('reports round wind and hand number', () => {
    const reply = answerMahjongFaq('What is the round wind?', makeView({ roundWind: 1, handIndex: 2, totalHands: 4 }));
    expect(reply).toContain('South');
    expect(reply).toContain('Hand 3 of 4');
  });

  it('reports min fan rule for this table', () => {
    expect(answerMahjongFaq('What is the min fan?', makeView({ settings: { ...DEFAULT_SETTINGS, minFan: 0 } }))).toMatch(/0 Fan.*Chicken/i);
    expect(answerMahjongFaq('minimum fan?', makeView({ settings: { ...DEFAULT_SETTINGS, minFan: 3 } }))).toMatch(/3 Fan/);
  });

  it('reports live wall and dead wall counts', () => {
    const reply = answerMahjongFaq('How many tiles left in the wall?', makeView({ wallLeft: 37, deadWallLeft: 14 }));
    expect(reply).toContain('37 live tiles');
    expect(reply).toContain('14 dead wall');
  });
});

describe('answerMahjongFaq — offline Hong Kong Old Style FAQ (15+ topics)', () => {
  it.each([
    ['What is the difference between Pong and Chow?', /ANY player/i],
    ['What is a Pong?', /3 identical/i],
    ['How does Chow work?', /left/i],
    ['Explain Kong', /dead wall/i],
    ['What is claim priority?', /Mahjong \(Win\) > Kong \/ Pong > Chow/i],
    ['What is Zi Mo vs Ron?', /all 3 opponents/i],
    ['What is Tenpai?', /1 tile away/i],
    ['How does Fan work?', /Chicken Hand/i],
    ['What is a winning hand shape?', /4 sets.*1 pair/i],
    ['What are the tile suits in this deck?', /136-tile/i],
    ['What happens with the dead wall?', /exhaustive draw/i],
    ['What is robbing a kong?', /搶槓/],
    ['Explain seat wind vs round wind', /\+2 Fan/i],
    ['What do Dragons score?', /Red.*Green.*White/i],
    ['Half flush vs pure suit', /7 Fan/i],
    ['What is All Pongs?', /3 Fan/i],
    ['What is All Chows?', /1 Fan/i],
    ['What is a Concealed Hand?', /門前清/],
    ['How does dealer rotation work?', /counter-clockwise/i],
  ])('%s', (question, expected) => {
    const reply = answerMahjongFaq(question);
    expect(reply).not.toBeNull();
    expect(reply!).toMatch(expected);
  });

  it.each([
    ['What is 叫糊?', /1 tile away/i],
    ['自摸', /all 3 opponents/i],
    ['碰', /3 identical/i],
    ['槓', /dead wall/i],
    ['上', /left/i],
    ['食糊', /Sik Wu/i],
    ['紅中', /Red.*Green.*White/i],
    ['搶槓', /Robbing a Kong/i],
    ['對對糊', /3 Fan/i],
    ['平糊', /1 Fan/i],
    ['混一色', /Half Flush/i],
    ['清一色', /7 Fan/i],
    ['門前清', /Concealed Hand/i],
    ['流局', /exhaustive draw/i],
    ['雞糊', /Chicken Hand/i],
    ['發', /Dragons/i],
    ['白', /Dragons/i],
  ])('matches CJK keyword query %s', (question, expected) => {
    const reply = answerMahjongFaq(question);
    expect(reply).not.toBeNull();
    expect(reply!).toMatch(expected);
  });

  it('returns null for unrelated questions so AI fallback or Fizzwick commands can handle them', () => {
    expect(answerMahjongFaq('tell me a joke about bananas')).toBeNull();
    expect(answerMahjongFaq('   ')).toBeNull();
  });
});

describe('answerMahjongFaq — settings, controls & win conditions FAQ', () => {
  it.each([
    ['What is best-play hints?', /visible to you|never peeks/i],
    ['What is the best play hint?', /visible to you|never peeks/i],
    ['What is the best-play feature?', /visible to you|never peeks/i],
    ['How does best play work?', /visible to you|never peeks/i],
    ['Explain the best play toggle', /visible to you|never peeks/i],
    ['Turn on best play', /visible to you|never peeks/i],
    ['Toggle best tile hints', /visible to you|never peeks/i],
    ['What are beginner hints?', /visible to you|never peeks/i],
    ['How does the advisor work?', /visible to you|never peeks/i],
    ['How does beginner hint work?', /visible to you|never peeks/i],
    ['What is the advisor?', /visible to you|never peeks/i],
    ['What is the best tile advisor?', /visible to you|never peeks/i],
    ['Explain best tile hints', /visible to you|never peeks/i],
    ['What is best tile?', /visible to you|never peeks/i],
    ['best tile', /visible to you|never peeks/i],
    ['best play', /visible to you|never peeks/i],
    ['What do ready-hand hints do?', /1 tile away.*Tenpai.*聽牌.*Giu Wu.*叫糊/i],
    ['ready-hand hints', /1 tile away.*叫糊/i],
    ['tenpai hints', /1 tile away.*Tenpai/i],
    ['How do ready-hand hints work?', /waiting on/i],
    ['What are 叫糊 hints?', /1 tile away.*叫糊/i],
    ['What is a ready hand?', /1 tile away.*叫糊/i],
    ['3D board vs compact view', /2\.5D.*landscape.*Compact/i],
    ['What is board view?', /3D Board.*Compact/i],
    ['Explain table view', /walls and opponent racks/i],
    ['Should I use landscape?', /landscape/i],
    ['compact view', /flat and tight/i],
    ['What are tile corner labels?', /1–9.*E\/S\/W\/N.*R\/G\/W/],
    ['corner labels', /1–9.*E\/S\/W\/N.*R\/G\/W/],
    ['tile labels', /read at a glance/i],
    ['How does highlighting matching tiles work?', /already-discarded and melded/i],
    ['What does the cyan glow mean?', /already-discarded and melded/i],
    ['Why are matching tiles highlighted?', /already-discarded and melded/i],
    ['Explain tile highlighting', /already-discarded and melded/i],
    ['Selected tile highlight', /already-discarded and melded/i],
    ['highlight', /count what’s left/i],
    ['matching tiles', /tapping any tile/i],
    ['already discarded', /already-discarded and melded/i],
    ['What are the win conditions?', /4 sets \+ 1 pair.*1–7 Fan.*13-Fan Limit.*🀄 Hands/i],
    ['all hands', /🀄 Hands/i],
    ['combinations', /4 sets \+ 1 pair.*Dragons.*Winds.*All Pongs.*Half Flush.*Pure Suit/i],
    ['how to score', /1–7 Fan.*13-Fan Limit.*🀄 Hands/i],
  ])('%s (offline & during active hand)', (question, expected) => {
    const offline = answerMahjongFaq(question);
    expect(offline).not.toBeNull();
    expect(offline!).toMatch(expected);

    const active = answerMahjongFaq(question, makeView());
    expect(active).not.toBeNull();
    expect(active!).toMatch(expected);
  });

  it('keeps live best-tile-to-discard and best-tile-to-play routed to live advice during an active hand', () => {
    const v = makeView();
    expect(answerMahjongFaq('What is the best tile to discard?', v)).toMatch(/Try discarding/i);
    expect(answerMahjongFaq('best tile to play', v)).toMatch(/Try discarding/i);
  });

  it('keeps live ready-hand question routed to live win status', () => {
    expect(answerMahjongFaq('Do I have a ready hand?', makeView())).toMatch(/Not yet/i);
  });

  it('keeps best-play hint questions routed to the advisor FAQ instead of highlight FAQ', () => {
    expect(answerMahjongFaq('How does best-play highlight work?', makeView())).toMatch(
      /never peeks/i,
    );
  });

  it('routes live-move, discard, Pong, Dragon, and Chicken Hand questions cleanly without FAQ swallowing', () => {
    const v = makeView({
      seats: [
        { ...makeView().seats[0], discards: [tid(27, 0)] },
        { ...makeView().seats[1], discards: [tid(22, 0), tid(8, 0)] }, // 5 Bamboo (kind 22)
        { ...makeView().seats[2], discards: [tid(22, 1), tid(17, 0)] }, // 5 Bamboo (kind 22)
        { ...makeView().seats[3], discards: [tid(26, 0)] },
      ],
    });

    // Live best-play / best-tile questions must return live discard advice, not settings FAQ
    for (const q of [
      'What is my best play right now?',
      "What's the best play?",
      'What is the best play?',
      "What's the best tile to keep?",
      "What's the best tile to discard?",
      "What's the best tile to play?",
      'Best tile here?',
      'Highlight what I should play',
    ]) {
      const reply = answerMahjongFaq(q, v);
      expect(reply, q).not.toBeNull();
      expect(reply!, q).toMatch(/Try discarding/i);
      expect(reply!, q).not.toMatch(/never peeks|already-discarded and melded/i);
    }

    // Live discard-count question must NOT be swallowed by the highlight FAQ
    expect(answerMahjongFaq('How many 5 Bamboo were already discarded?', v)).toBeNull();

    // Matching-tiles Pong question must hit the Pong rule, NOT the highlight FAQ
    const pongReply = answerMahjongFaq('Can I make a Pong with matching tiles?', v);
    expect(pongReply).toMatch(/3 identical tiles.*ANY player’s discard/i);
    expect(pongReply).not.toMatch(/already-discarded and melded/i);

    // Specific rules must beat the generic win-conditions / combinations rule
    const dragonReply = answerMahjongFaq('dragon combinations?', v);
    expect(dragonReply).toMatch(/Red \(中\), Green \(發\), and White \(白\).*\+1 Fan/i);
    expect(dragonReply).not.toMatch(/🀄 Hands/i);

    const chickenReply = answerMahjongFaq('score a Chicken Hand?', v);
    expect(chickenReply).toMatch(/Chicken Hand \(雞糊/i);
    expect(chickenReply).not.toMatch(/🀄 Hands/i);
  });
});

describe('Mahjong coach visible-only context', () => {
  it('includes visible table info and never leaks opponents’ concealed hands', () => {
    const secretTile = tid(24, 3); // 7 Bamboo copy 3 — must NOT appear in context
    const v = makeView();
    // Simulate accidentally attaching revealedHand on an opponent during active play
    v.seats[1].revealedHand = [secretTile];
    const coach = createMahjongCoach(() => v);
    const ctx = coach.context!();

    expect(ctx).toContain('Phase: discard');
    expect(ctx).toContain('Round Wind: East');
    expect(ctx).toContain('Min Fan: 0');
    expect(ctx).toContain('concealed kong');
    expect(ctx).toContain(tileShort(27));
    expect(ctx).not.toContain('revealedHand');
    expect(ctx).not.toContain(tileShort(24));
  });
});

describe('askMatchCoach', () => {
  it('streams with isPrivate: true, tier: fast, maxTokens: 240 and joins lines', async () => {
    mockStreamLines.mockImplementationOnce(async (opts) => {
      expect(opts.isPrivate).toBe(true);
      expect(opts.tier).toBe('fast');
      expect(opts.maxTokens).toBe(240);
      expect(opts.prompt).toContain('Round Wind: East');
      expect(opts.prompt).toContain('Should I push for Half Flush?');
      opts.onLine('You have lots of Bamboo tiles.');
      opts.onLine('  ');
      opts.onLine('Keep building Bamboo and toss lone Winds.');
      return 'done';
    });

    const reply = await askMatchCoach('Should I push for Half Flush?', 'Round Wind: East');
    expect(reply).toBe('You have lots of Bamboo tiles. Keep building Bamboo and toss lone Winds.');
  });

  it('caps overly long replies around 600 characters', async () => {
    mockStreamLines.mockImplementationOnce(async (opts) => {
      opts.onLine('a'.repeat(800));
      return 'done';
    });

    const reply = await askMatchCoach('Long reply please', 'Phase: discard');
    expect(reply.length).toBeLessThanOrEqual(600);
    expect(reply.endsWith('…')).toBe(true);
  });

  it('returns ClaudeError message cleanly without throwing', async () => {
    mockStreamLines.mockRejectedValueOnce(new ClaudeError('Fizzwick needs a nap.'));
    await expect(askMatchCoach('Why?', 'ctx')).resolves.toBe('Fizzwick needs a nap.');
  });

  it('returns a friendly fallback on 503/network errors or empty replies', async () => {
    mockStreamLines.mockRejectedValueOnce(new Error('503 Service Unavailable'));
    const errReply = await askMatchCoach('Why?', 'ctx');
    expect(errReply).toMatch(/crystal ball|fuzzy/i);

    mockStreamLines.mockImplementationOnce(async () => 'done');
    const emptyReply = await askMatchCoach('Why?', 'ctx');
    expect(emptyReply).toMatch(/crystal ball|fuzzy/i);
  });

  it('returns empty string when aborted', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(askMatchCoach('Why?', 'ctx', ctrl.signal)).resolves.toBe('');
    expect(mockStreamLines).not.toHaveBeenCalled();

    const ctrl2 = new AbortController();
    mockStreamLines.mockImplementationOnce(async () => {
      ctrl2.abort();
      throw new DOMException('Aborted', 'AbortError');
    });
    await expect(askMatchCoach('Why?', 'ctx', ctrl2.signal)).resolves.toBe('');
  });
});
