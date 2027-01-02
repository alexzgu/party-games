// Fixed demo views for `#/mahjong/host?demo=<key>` and `#/mahjong/join?demo=<key>`:
// 'lobby', 'play', 'claim', 'win', 'over'.
import { DEFAULT_SETTINGS, type HandOutcome, type Phase } from './logic';
import { scoreHand, tenpaiDiscards, waitingTiles, type Meld } from './scoring';
import { sortTiles, type TileId } from './tiles';
import type { LobbyPlayerView, SeatView, View } from './view';

/** Physical tile ID helper: kind `0..33`, copy `0..3`. */
const tid = (kind: number, copy = 0): TileId => kind * 4 + copy;

const LOBBY_PLAYERS: LobbyPlayerView[] = [
  { pid: 'p1', name: 'Mei', score: 500, isBot: false, online: true },
  { pid: 'p2', name: 'Kenji', score: 500, isBot: false, online: true },
  { pid: 'bot-1', name: '🤖 Ada', score: 500, isBot: true, online: true },
  { pid: 'bot-2', name: '🤖 Bix', score: 500, isBot: true, online: true },
];

// Realistic Half Flush Bamboo + Red Dragon hand (11 concealed + 1 exposed Red Dragon pong = 14 effective):
// 1s-2s-3s, 4s-5s-6s, 7s-8s (waiting on 6s or 9s), 9s-9s pair, plus extra 2m to discard for Tenpai!
const PLAY_MELDS_P1: Meld[] = [
  { kind: 'pong', tiles: [tid(31, 0), tid(31, 1), tid(31, 2)], from: 2 }, // Red Dragon pong
];
const PLAY_HAND_P1 = sortTiles([
  tid(18, 0), tid(19, 0), tid(20, 0), // 1s 2s 3s
  tid(21, 0), tid(22, 0), tid(23, 0), // 4s 5s 6s
  tid(24, 0), tid(25, 0),             // 7s 8s (waits on 6s/9s)
  tid(26, 0), tid(26, 1),             // 9s 9s pair
  tid(1, 0),                          // 2m (discarding this enters Tenpai for Half Flush + Red Dragon!)
]);

// Claim demo: p1 has 10 concealed tiles + Red Dragon pong; Seat 0 (Kenji/East) discards 6s (tid(23, 1))
// p1 can Win (Half Flush + Red Dragon = 4 Fan!) AND Pong 6s AND Chow 4s-5s-6s!
const CLAIM_HAND_P1 = sortTiles([
  tid(18, 0), tid(19, 0), tid(20, 0), // 1s 2s 3s
  tid(21, 0), tid(22, 0),             // 4s 5s (can chow 6s)
  tid(23, 0), tid(23, 2),             // 6s 6s (can pong 6s)
  tid(24, 0), tid(25, 0),             // 7s 8s
  tid(26, 0),                         // 9s (completes 7s-8s-9s -> wait, let's make 6s complete 4-5-6 + pair 6-6? Yes!)
]);

const WIN_HAND_P1 = sortTiles([
  tid(18, 0), tid(19, 0), tid(20, 0), // 1s 2s 3s
  tid(21, 0), tid(22, 0), tid(23, 0), // 4s 5s 6s
  tid(24, 0), tid(25, 0), tid(26, 0), // 7s 8s 9s
  tid(26, 1), tid(26, 2),             // 9s 9s pair
]);

const WIN_SCORE = scoreHand(
  WIN_HAND_P1.map((t) => t >> 2),
  PLAY_MELDS_P1,
  { seatWind: 0, roundWind: 0, selfDraw: true, winTileKind: 26 },
  10,
);

const SAMPLE_OUTCOME: HandOutcome = {
  handIndex: 1,
  roundWind: 0,
  dealer: 0,
  kind: 'win',
  winnerPid: 'p1',
  winnerSeat: 0,
  selfDraw: true,
  winTile: tid(26, 0),
  score: WIN_SCORE.valid ? WIN_SCORE : undefined,
  deltas: { p1: 288, p2: -96, 'bot-1': -96, 'bot-2': -96 },
  hands: {
    p1: WIN_HAND_P1,
    p2: sortTiles([tid(0, 0), tid(1, 0), tid(2, 0), tid(4, 0), tid(5, 0), tid(6, 0), tid(9, 0), tid(10, 0), tid(11, 0), tid(27, 0), tid(27, 1), tid(28, 0), tid(29, 0)]),
    'bot-1': sortTiles([tid(9, 1), tid(10, 1), tid(11, 1), tid(12, 0), tid(13, 0), tid(14, 0), tid(15, 0), tid(16, 0), tid(17, 0), tid(32, 0), tid(32, 1), tid(33, 0), tid(33, 1)]),
    'bot-2': sortTiles([tid(3, 0), tid(3, 1), tid(7, 0), tid(7, 1), tid(8, 0), tid(8, 1), tid(13, 1), tid(14, 1), tid(15, 1), tid(18, 1), tid(19, 1), tid(20, 1), tid(30, 0)]),
  },
};

function makeSeats(phase: Phase, p1Hand: TileId[], reveal: boolean): SeatView[] {
  const scores = phase === 'over' ? [884, 532, 340, 244] : phase === 'handOver' ? [788, 404, 404, 404] : [500, 500, 500, 500];
  return [
    {
      seat: 0,
      pid: 'p1',
      name: 'Mei',
      score: scores[0],
      seatWind: 0,
      isDealer: true,
      isBot: false,
      online: true,
      left: false,
      handCount: p1Hand.length,
      melds: PLAY_MELDS_P1,
      discards: [tid(0, 1), tid(17, 0), tid(28, 1), tid(30, 1)],
      tenpai: phase === 'claim',
      ...(reveal ? { revealedHand: WIN_HAND_P1 } : {}),
    },
    {
      seat: 1,
      pid: 'p2',
      name: 'Kenji',
      score: scores[1],
      seatWind: 1,
      isDealer: false,
      isBot: false,
      online: true,
      left: false,
      handCount: 10,
      melds: [{ kind: 'chow', tiles: [tid(9, 2), tid(10, 2), tid(11, 2)], from: 0 }],
      discards: [tid(8, 2), tid(27, 2), tid(33, 2), tid(2, 1)],
      ...(reveal ? { revealedHand: SAMPLE_OUTCOME.hands.p2 } : {}),
    },
    {
      seat: 2,
      pid: 'bot-1',
      name: '🤖 Ada',
      score: scores[2],
      seatWind: 2,
      isDealer: false,
      isBot: true,
      online: true,
      left: false,
      handCount: 13,
      melds: [],
      discards: [tid(0, 2), tid(29, 1), tid(31, 3), tid(16, 1)],
      tenpai: phase === 'discard',
      ...(reveal ? { revealedHand: SAMPLE_OUTCOME.hands['bot-1'] } : {}),
    },
    {
      seat: 3,
      pid: 'bot-2',
      name: '🤖 Bix',
      score: scores[3],
      seatWind: 3,
      isDealer: false,
      isBot: true,
      online: true,
      left: false,
      handCount: 10,
      melds: [{ kind: 'pong', tiles: [tid(29, 0), tid(29, 2), tid(29, 3)], from: 2 }],
      discards: [tid(1, 2), tid(17, 1), tid(32, 2)],
      ...(reveal ? { revealedHand: SAMPLE_OUTCOME.hands['bot-2'] } : {}),
    },
  ];
}

const DEMO_DISCARDS = [
  { seat: 0, tile: tid(0, 1) },
  { seat: 1, tile: tid(8, 2) },
  { seat: 2, tile: tid(0, 2) },
  { seat: 3, tile: tid(1, 2) },
  { seat: 0, tile: tid(17, 0) },
  { seat: 1, tile: tid(27, 2) },
  { seat: 2, tile: tid(29, 1) },
  { seat: 3, tile: tid(17, 1) },
  { seat: 0, tile: tid(28, 1) },
  { seat: 1, tile: tid(33, 2) },
  { seat: 2, tile: tid(31, 3) },
  { seat: 3, tile: tid(32, 2) },
  { seat: 0, tile: tid(30, 1) },
  { seat: 1, tile: tid(2, 1) },
  { seat: 2, tile: tid(16, 1) },
];

export function demo(key: string, _phone = true): View {
  const mode = key === 'play' || key === 'claim' || key === 'win' || key === 'over' ? key : 'lobby';
  const phase: Phase =
    mode === 'play' ? 'discard' : mode === 'claim' ? 'claim' : mode === 'win' ? 'handOver' : mode === 'over' ? 'over' : 'lobby';

  if (phase === 'lobby') {
    return {
      id: 'demo-mj',
      code: 'MHJG',
      phase: 'lobby',
      at: 0,
      paused: false,
      left: null,
      total: null,
      handIndex: 0,
      totalHands: 4,
      roundWind: 0,
      dealer: 0,
      turn: 0,
      wallLeft: 69,
      deadWallLeft: 14,
      settings: { ...DEFAULT_SETTINGS },
      players: LOBBY_PLAYERS,
      seats: [],
      pending: null,
      discardPool: [],
      lastAction: null,
      events: [],
      lastOutcome: null,
      history: [],
      me: 'p1',
      mySeat: null,
      myTurn: false,
      spectator: false,
      spectators: 0,
      hostPid: 'p1',
      canStart: true,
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

  if (phase === 'discard') {
    const tMap = tenpaiDiscards(PLAY_HAND_P1, PLAY_MELDS_P1, { seatWind: 0, roundWind: 0, selfDraw: false }, 0);
    return {
      id: 'demo-mj',
      code: 'MHJG',
      phase: 'discard',
      at: 18,
      paused: false,
      left: 19_000,
      total: 25_000,
      handIndex: 1,
      totalHands: 4,
      roundWind: 0,
      dealer: 0,
      turn: 0,
      wallLeft: 44,
      deadWallLeft: 14,
      settings: { ...DEFAULT_SETTINGS },
      players: LOBBY_PLAYERS,
      seats: makeSeats('discard', PLAY_HAND_P1, false),
      pending: null,
      discardPool: DEMO_DISCARDS,
      lastAction: { id: 17, kind: 'pong', seat: 3, name: '🤖 Bix', tile: tid(29, 3) },
      events: [
        { id: 15, kind: 'discard', seat: 1, tile: tid(2, 1) },
        { id: 16, kind: 'discard', seat: 2, tile: tid(16, 1) },
        { id: 17, kind: 'pong', seat: 3, tile: tid(29, 3) },
      ],
      lastOutcome: null,
      history: [],
      me: 'p1',
      mySeat: 0,
      myTurn: true,
      spectator: false,
      spectators: 1,
      hostPid: 'p1',
      canStart: false,
      myHand: PLAY_HAND_P1,
      myDrawn: tid(1, 0),
      canSelfWin: false,
      selfWinFan: null,
      selfKongKinds: [],
      claimOptions: null,
      myClaim: null,
      waiting: [],
      tenpaiMap: tMap,
    };
  }

  if (phase === 'claim') {
    const discardTile = tid(23, 1); // 6s discarded by Seat 3 (Bix) so Seat 0 (p1) can Chow, Pong, AND Win!
    const waits = waitingTiles(CLAIM_HAND_P1, PLAY_MELDS_P1, { seatWind: 0, roundWind: 0, selfDraw: false }, 0);
    return {
      id: 'demo-mj',
      code: 'MHJG',
      phase: 'claim',
      at: 21,
      paused: false,
      left: 5_400,
      total: 7_000,
      handIndex: 1,
      totalHands: 4,
      roundWind: 0,
      dealer: 0,
      turn: 3,
      wallLeft: 41,
      deadWallLeft: 14,
      settings: { ...DEFAULT_SETTINGS },
      players: LOBBY_PLAYERS,
      seats: makeSeats('claim', CLAIM_HAND_P1, false),
      pending: { tile: discardTile, from: 3 },
      discardPool: DEMO_DISCARDS,
      lastAction: { id: 21, kind: 'discard', seat: 3, name: '🤖 Bix', tile: discardTile },
      events: [
        { id: 19, kind: 'chow', seat: 1, tile: tid(11, 2) },
        { id: 20, kind: 'tenpai', seat: 0 },
        { id: 21, kind: 'discard', seat: 3, tile: discardTile },
      ],
      lastOutcome: null,
      history: [],
      me: 'p1',
      mySeat: 0,
      myTurn: false,
      spectator: false,
      spectators: 1,
      hostPid: 'p1',
      canStart: false,
      myHand: CLAIM_HAND_P1,
      myDrawn: null,
      canSelfWin: false,
      selfWinFan: null,
      selfKongKinds: [],
      claimOptions: {
        win: true,
        winFan: 4,
        kong: false,
        pong: true,
        chows: [[tid(21, 0), tid(22, 0)]],
      },
      myClaim: null,
      waiting: waits,
      tenpaiMap: null,
    };
  }

  if (phase === 'handOver') {
    return {
      id: 'demo-mj',
      code: 'MHJG',
      phase: 'handOver',
      at: 28,
      paused: false,
      left: 9_500,
      total: 12_000,
      handIndex: 1,
      totalHands: 4,
      roundWind: 0,
      dealer: 0,
      turn: 0,
      wallLeft: 32,
      deadWallLeft: 14,
      settings: { ...DEFAULT_SETTINGS },
      players: LOBBY_PLAYERS.map((p, i) => ({ ...p, score: [788, 404, 404, 404][i] })),
      seats: makeSeats('handOver', WIN_HAND_P1, true),
      pending: null,
      discardPool: DEMO_DISCARDS,
      lastAction: { id: 28, kind: 'tsumo', seat: 0, name: 'Mei', tile: tid(26, 0) },
      events: [
        { id: 26, kind: 'pong', seat: 3, tile: tid(29, 3) },
        { id: 27, kind: 'tenpai', seat: 0 },
        { id: 28, kind: 'tsumo', seat: 0, tile: tid(26, 0) },
      ],
      lastOutcome: SAMPLE_OUTCOME,
      history: [SAMPLE_OUTCOME],
      me: 'p1',
      mySeat: 0,
      myTurn: false,
      spectator: false,
      spectators: 1,
      hostPid: 'p1',
      canStart: false,
      myHand: WIN_HAND_P1,
      myDrawn: tid(26, 0),
      canSelfWin: false,
      selfWinFan: null,
      selfKongKinds: [],
      claimOptions: null,
      myClaim: null,
      waiting: [],
      tenpaiMap: null,
    };
  }

  // 'over'
  return {
    id: 'demo-mj',
    code: 'MAHJ',
    phase: 'over',
    at: 84,
    paused: false,
    left: null,
    total: null,
    handIndex: 3,
    totalHands: 4,
    roundWind: 0,
    dealer: 3,
    turn: 0,
    wallLeft: 18,
    deadWallLeft: 14,
    settings: { ...DEFAULT_SETTINGS },
    players: LOBBY_PLAYERS.map((p, i) => ({ ...p, score: [884, 532, 340, 244][i] })),
    seats: makeSeats('over', WIN_HAND_P1, true),
    pending: null,
    discardPool: DEMO_DISCARDS,
    lastAction: { id: 84, kind: 'tsumo', seat: 0, name: 'Mei', tile: tid(26, 0) },
    events: [
      { id: 82, kind: 'discard', seat: 3, tile: tid(32, 2) },
      { id: 83, kind: 'tenpai', seat: 0 },
      { id: 84, kind: 'tsumo', seat: 0, tile: tid(26, 0) },
    ],
    lastOutcome: SAMPLE_OUTCOME,
    history: [
      { ...SAMPLE_OUTCOME, handIndex: 0 },
      { ...SAMPLE_OUTCOME, handIndex: 1, kind: 'draw', winnerPid: undefined, winnerSeat: undefined, score: undefined, deltas: { p1: 0, p2: 0, 'bot-1': 0, 'bot-2': 0 } },
      { ...SAMPLE_OUTCOME, handIndex: 2 },
      { ...SAMPLE_OUTCOME, handIndex: 3 },
    ],
    me: 'p1',
    mySeat: 0,
    myTurn: false,
    spectator: false,
    spectators: 0,
    hostPid: 'p1',
    canStart: false,
    myHand: WIN_HAND_P1,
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
