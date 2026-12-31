import { describe, expect, it } from 'vitest';
import type { GameId } from '../../app.config';
import { DECK_SIZE, RANKS, SUITS, rankOf, type Card } from '../cards/deck';
import { CARD_ROOM_GAMES } from '../registry';
import * as Big2 from '../../games/big2/logic';
import { big2Brain } from '../../games/big2/bot';
import { readToHost as readBig2, type ToHost as Big2ToHost } from '../../games/big2/protocol';
import { view as viewBig2, type View as Big2View } from '../../games/big2/view';
import * as Fish from '../../games/fish/logic';
import { fishBrain } from '../../games/fish/bot';
import { readToHost as readFish, type ToHost as FishToHost } from '../../games/fish/protocol';
import { view as viewFish, type View as FishView } from '../../games/fish/view';
import * as Holdem from '../../games/holdem/logic';
import { holdemBrain } from '../../games/holdem/bot';
import { readToHost as readHoldem, type BetMsg } from '../../games/holdem/protocol';
import { view as viewHoldem, type View as HoldemView } from '../../games/holdem/view';
import * as Spoons from '../../games/spoons/logic';
import { spoonsBrain } from '../../games/spoons/bot';
import { readToHost as readSpoons, type Move as SpoonsMove } from '../../games/spoons/protocol';
import { view as viewSpoons, type PlayerView as SpoonsView } from '../../games/spoons/view';
import * as Eights from '../../games/eights/logic';
import { eightsBrain } from '../../games/eights/bot';
import { readToHost as readEights, type ToHost as EightsToHost } from '../../games/eights/protocol';
import { view as viewEights, type View as EightsView } from '../../games/eights/view';
import { runSim } from './sim';

const FUZZED_CARD_GAMES: readonly GameId[] = ['big2', 'fish', 'holdem', 'spoons', 'eights'];

const SEEDS = 36;
const isValidCard = (c: unknown): c is Card => typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < DECK_SIZE;

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function assertUniqueCards(cards: readonly Card[], label: string): Set<Card> {
  const seen = new Set<Card>();
  for (const c of cards) {
    if (!isValidCard(c)) throw new Error(`${label}: invalid card ${String(c)}`);
    if (seen.has(c)) throw new Error(`${label}: duplicate card ${c}`);
    seen.add(c);
  }
  return seen;
}

describe('card-game chaos simulation fuzzer', () => {
  it('enrolls every card-table room game from the registry', () => {
    expect([...FUZZED_CARD_GAMES].sort()).toEqual([...CARD_ROOM_GAMES].sort());
  });
  it(`fuzzes Big 2 across ${SEEDS} seeds with card conservation, secrecy, and chaos`, () => {
    let totalMoves = 0;
    let totalPauses = 0;
    let totalReloads = 0;
    let totalStales = 0;

    for (let i = 0; i < SEEDS; i++) {
      const seed = 1000 + i * 7919;
      const players = 2 + (i % 3); // 2, 3, or 4 players (every 3rd seed is full 4-player 52-card deal)
      let currentDeal = 0;
      let dealtSet = new Set<Card>();
      let playedSet = new Set<Card>();
      let goneSet = new Set<Card>();
      let prevHands: Record<string, Card[]> = {};

      const res = runSim<Big2.Game, Big2View, Exclude<Big2ToHost, { t: 'host' }>>({
        seed,
        players,
        maxSteps: 1200,
        create: () => Big2.newGame(`g-${seed}`, 'ABCD', { deals: i % 4 === 0 ? 2 : 1, seconds: 30 }),
        join: (g, pid, name, online) => Big2.join(g, pid, name, online),
        start: (g, now, rand) => Big2.start(g, now, rand),
        view: (g, now, pid, opts) => viewBig2(g, now, pid, opts),
        brain: big2Brain,
        readToHost: readBig2,
        applyMove: (g, pid, m, now) => (m.t === 'play' ? Big2.play(g, pid, m.at, m.cards, now) : Big2.pass(g, pid, m.at, now)),
        tick: (g, now, rand) => Big2.tick(g, now, rand),
        pause: Big2.pause,
        resume: Big2.resume,
        afterReload: Big2.afterReload,
        leave: (g, pid, now) => Big2.leave(g, pid, now),
        assertInvariants: ({ game: g, views }) => {
          // Track exact card conservation within every deal.
          if (g.deal !== currentDeal) {
            currentDeal = g.deal;
            const allDealt = Object.values(g.hands).flat();
            dealtSet = assertUniqueCards(allDealt, 'big2 deal start');
            assert(dealtSet.size === g.seats.length * Big2.HAND_SIZE, `big2 deal count ${dealtSet.size}`);
            if (g.seats.length === 4) assert(dealtSet.size === DECK_SIZE, `big2 4p deal must use all 52 cards`);
            playedSet = new Set<Card>();
            goneSet = new Set<Card>();
            prevHands = Object.fromEntries(Object.entries(g.hands).map(([k, v]) => [k, [...v]]));
          } else {
            // Reconcile any cards removed from hands since last check into playedSet or goneSet.
            for (const [pid, oldCards] of Object.entries(prevHands)) {
              const cur = new Set(g.hands[pid] ?? []);
              const removed = oldCards.filter((c) => !cur.has(c));
              if (removed.length > 0) {
                if (pid in g.gone && !g.seats.includes(pid)) {
                  for (const c of removed) goneSet.add(c);
                } else {
                  for (const c of removed) playedSet.add(c);
                }
              }
            }
            prevHands = Object.fromEntries(Object.entries(g.hands).map(([k, v]) => [k, [...v]]));
          }

          const inHands = assertUniqueCards(Object.values(g.hands).flat(), 'big2 hands');
          for (const c of inHands) {
            assert(dealtSet.has(c), `big2 card ${c} not in dealtSet`);
            assert(!playedSet.has(c), `big2 card ${c} reappeared after play`);
            assert(!goneSet.has(c), `big2 card ${c} reappeared after leave`);
          }
          if (g.table) {
            for (const c of g.table.combo.cards) {
              assert(!inHands.has(c), `big2 table card ${c} still in a hand`);
              assert(playedSet.has(c), `big2 table card ${c} not in playedSet`);
            }
          }
          assert(inHands.size + playedSet.size + goneSet.size === dealtSet.size, 'big2 card conservation mismatch');

          // Strict private-hand secrecy across every serialized view.
          const { byPid, spectator } = views();
          assert((spectator as Record<string, unknown>).hands === undefined, 'big2 spectator leaked hands');
          assert(spectator.hand === undefined, 'big2 spectator leaked hand');
          for (const [pid, v] of Object.entries(byPid)) {
            assert((v as Record<string, unknown>).hands === undefined, `big2 view ${pid} leaked hands`);
            const mySet = new Set(g.hands[pid] ?? []);
            if (v.hand) {
              assert(v.hand.length === mySet.size, `big2 view ${pid} hand size mismatch`);
              for (const c of v.hand) assert(mySet.has(c), `big2 view ${pid} leaked foreign card ${c}`);
            }
          }
        },
      });

      expect(res.terminated, `Big 2 seed ${seed} did not terminate in ${res.steps} steps`).toBe(true);
      totalMoves += res.counts.moves;
      totalPauses += res.counts.pauses;
      totalReloads += res.counts.reloads;
      totalStales += res.counts.stales;
    }

    expect(totalMoves).toBeGreaterThan(200);
    expect(totalPauses).toBeGreaterThan(10);
    expect(totalReloads).toBeGreaterThan(10);
    expect(totalStales).toBeGreaterThan(20);
  }, 30_000);

  it(`fuzzes Go Fish across ${SEEDS} seeds with 52-card conservation, secrecy, and chaos`, () => {
    let totalMoves = 0;
    let totalPauses = 0;
    let totalReloads = 0;

    for (let i = 0; i < SEEDS; i++) {
      const seed = 2000 + i * 7919;
      const players = 2 + (i % 5); // 2..6 players

      const res = runSim<Fish.Game, FishView, Exclude<FishToHost, { t: 'host' }>>({
        seed,
        players,
        maxSteps: 1200,
        create: () => Fish.newGame(`g-${seed}`, 'EFGH', { seconds: 30 }),
        join: (g, pid, name, online) => Fish.join(g, pid, name, online),
        start: (g, now, rand) => Fish.start(g, now, rand),
        view: (g, now, pid, opts) => viewFish(g, now, pid, opts),
        brain: fishBrain,
        readToHost: readFish,
        applyMove: (g, pid, m, now) => Fish.ask(g, pid, m.at, m.to, m.rank, now),
        tick: (g, now, rand) => Fish.tick(g, now, rand),
        pause: Fish.pause,
        resume: Fish.resume,
        afterReload: Fish.afterReload,
        leave: (g, pid, now, rand) => Fish.leave(g, pid, now, rand),
        assertInvariants: ({ game: g, views }) => {
          // Exact 52-card conservation across hands + pool + books*4.
          const handCards = Object.values(g.hands).flat();
          const liveCards = assertUniqueCards([...handCards, ...g.pool], 'fish live cards');
          const allBooks = Object.values(g.books).flat();
          const bookSet = new Set(allBooks);
          assert(bookSet.size === allBooks.length, 'fish duplicate book rank');
          for (const r of bookSet) {
            assert(r >= 1 && r <= RANKS, `fish invalid book rank ${r}`);
          }
          assert(liveCards.size + bookSet.size * 4 === DECK_SIZE, 'fish 52-card conservation mismatch');
          for (const c of liveCards) {
            assert(!bookSet.has(rankOf(c)), `fish card ${c} has rank already in books`);
          }

          // Strict private-hand & drew-card secrecy.
          const { byPid, spectator } = views();
          assert((spectator as Record<string, unknown>).hands === undefined, 'fish spectator leaked hands');
          assert(typeof spectator.pool === 'number', 'fish spectator pool must be count');
          assert(spectator.hand === undefined, 'fish spectator leaked hand');
          assert(spectator.drew === undefined, 'fish spectator leaked drew');
          const poolSet = new Set(g.pool);

          for (const [pid, v] of Object.entries(byPid)) {
            assert((v as Record<string, unknown>).hands === undefined, `fish view ${pid} leaked hands`);
            assert(typeof v.pool === 'number', `fish view ${pid} pool must be count`);
            const mySet = new Set(g.hands[pid] ?? []);
            if (v.hand) {
              assert(v.hand.length === mySet.size, `fish view ${pid} hand size mismatch`);
              for (const c of v.hand) {
                assert(mySet.has(c) && !poolSet.has(c), `fish view ${pid} leaked foreign/pool card ${c}`);
              }
            }
            if (v.drew !== undefined) {
              assert(g.phase === 'show' && g.turn === pid && v.drew === g.drew, `fish view ${pid} leaked drew card`);
            }
          }
        },
      });

      expect(res.terminated, `Go Fish seed ${seed} did not terminate in ${res.steps} steps`).toBe(true);
      totalMoves += res.counts.moves;
      totalPauses += res.counts.pauses;
      totalReloads += res.counts.reloads;
    }

    expect(totalMoves).toBeGreaterThan(200);
    expect(totalPauses).toBeGreaterThan(10);
    expect(totalReloads).toBeGreaterThan(10);
  }, 30_000);

  it(`fuzzes Texas Hold'em across ${SEEDS} seeds with 52-card conservation, chip conservation, secrecy, and chaos`, () => {
    let totalMoves = 0;
    let totalPauses = 0;
    let totalReloads = 0;

    for (let i = 0; i < SEEDS; i++) {
      const seed = 3000 + i * 7919;
      const players = 2 + (i % 5); // 2..6 players
      const startingChips = players <= 3 ? 250 : 125;
      const blind = 25;

      const res = runSim<Holdem.Game, HoldemView, BetMsg>({
        seed,
        players,
        maxSteps: 1600,
        create: () => Holdem.newGame(`g-${seed}`, 'IJKL', { chips: startingChips, blind, seconds: 30 }),
        join: (g, pid, name, online) => Holdem.join(g, pid, name, online),
        start: (g, now, rand) => Holdem.start(g, now, rand),
        view: (g, now, pid, opts) => viewHoldem(g, now, pid, opts),
        brain: holdemBrain,
        readToHost: readHoldem,
        applyMove: (g, pid, m, now) => {
          const move: Holdem.Move = m.t === 'raise' ? { t: 'raise', to: m.to } : { t: m.t };
          return Holdem.act(g, pid, m.at, move, now);
        },
        tick: (g, now, rand) => Holdem.tick(g, now, rand),
        pause: Holdem.pause,
        resume: Holdem.resume,
        afterReload: Holdem.afterReload,
        leave: (g, pid, now) => Holdem.leave(g, pid, now),
        assertInvariants: ({ game: g, views }) => {
          // 1. 52-card conservation during any active or settled hand.
          if (g.phase === 'bet' || g.phase === 'showdown') {
            const allCards = [...g.deck, ...g.board, ...Object.values(g.holes).flat()];
            const unique = assertUniqueCards(allCards, 'holdem 52-card deck');
            assert(unique.size === DECK_SIZE, `holdem card count ${unique.size} !== 52`);
          }

          // 2. Exact chip conservation and non-negative stacks.
          const initialTotal = g.roster.length * startingChips;
          let sumStacks = 0;
          for (const [pid, amt] of Object.entries(g.chips)) {
            assert(Number.isInteger(amt) && amt >= 0, `negative/non-int stack for ${pid}: ${amt}`);
            sumStacks += amt;
          }
          for (const [pid, bet] of Object.entries(g.bets)) {
            assert(Number.isInteger(bet) && bet >= 0, `negative bet for ${pid}: ${bet}`);
          }
          if (g.phase === 'bet') {
            assert(sumStacks + Holdem.potTotal(g) === initialTotal, `chip mismatch in bet: ${sumStacks} + ${Holdem.potTotal(g)} !== ${initialTotal}`);
          } else if (g.phase === 'showdown' || g.phase === 'over') {
            assert(sumStacks === initialTotal, `chip mismatch in ${g.phase}: ${sumStacks} !== ${initialTotal}`);
          }

          // 3. Strict private hole-card secrecy across every serialized view.
          const { byPid, spectator } = views();
          const checkNoPrivateFields = (v: HoldemView, who: string) => {
            const raw = v as Record<string, unknown>;
            assert(raw.deck === undefined, `holdem ${who} leaked deck`);
            assert(raw.holes === undefined, `holdem ${who} leaked holes`);
          };
          checkNoPrivateFields(spectator, 'spectator');
          assert(spectator.hole === undefined, 'holdem spectator leaked hole');

          const allowedRevealedPids = new Set<string>(
            g.phase === 'showdown' && g.showdown && !g.showdown.byFold
              ? g.seats.filter((pid) => !g.folded.includes(pid))
              : [],
          );

          const checkRevealed = (v: HoldemView, who: string) => {
            if (g.phase === 'bet') {
              assert(v.showdown === undefined, `holdem ${who} leaked showdown during bet`);
              for (const s of v.players) assert(s.revealed === undefined, `holdem ${who} leaked revealed during bet`);
            } else if (g.phase === 'showdown' && g.showdown) {
              for (const s of v.players) {
                if (s.revealed) assert(allowedRevealedPids.has(s.pid), `holdem ${who} revealed folded/unallowed ${s.pid}`);
              }
              if (v.showdown) {
                for (const row of v.showdown.rows) {
                  if (row.cards) assert(allowedRevealedPids.has(row.pid), `holdem ${who} leaked row cards for ${row.pid}`);
                }
              }
            }
          };
          checkRevealed(spectator, 'spectator');

          for (const [pid, v] of Object.entries(byPid)) {
            checkNoPrivateFields(v, pid);
            checkRevealed(v, pid);
            if (v.hole) {
              const expected = g.holes[pid];
              assert(
                !!expected && v.hole.length === 2 && v.hole[0] === expected[0] && v.hole[1] === expected[1],
                `holdem view ${pid} hole mismatch`,
              );
            }
          }
        },
      });

      expect(
        res.terminated,
        `Hold'em seed ${seed} did not terminate in ${res.steps} steps (handNum=${res.game.handNum}, phase=${res.game.phase}, chips=${JSON.stringify(res.game.chips)}, left=${JSON.stringify(res.game.left)}, kicked=${JSON.stringify(res.game.kicked)})`,
      ).toBe(true);
      totalMoves += res.counts.moves;
      totalPauses += res.counts.pauses;
      totalReloads += res.counts.reloads;
    }

    expect(totalMoves).toBeGreaterThan(200);
    expect(totalPauses).toBeGreaterThan(10);
    expect(totalReloads).toBeGreaterThan(10);
  }, 30_000);

  it(`fuzzes Spoons across ${SEEDS} seeds with 52-card conservation, secrecy, and chaos`, () => {
    let totalMoves = 0;
    let totalPauses = 0;
    let totalReloads = 0;

    for (let i = 0; i < SEEDS; i++) {
      const seed = 4000 + i * 7919;
      const players = 3 + (i % 6); // 3..8 players

      const res = runSim<Spoons.Game, SpoonsView, SpoonsMove>({
        seed,
        players,
        maxSteps: 1600,
        create: () => Spoons.newGame(`g-${seed}`, 'MNOP', { rounds: i % 2 === 0 ? 3 : 5, speed: i % 3 === 0 ? 'chill' : 'normal' }),
        join: (g, pid, name, online) => Spoons.join(g, pid, name, online),
        start: (g, now, rand) => Spoons.start(g, now, rand),
        view: (g, now, pid, opts) => viewSpoons(g, now, pid, opts),
        brain: spoonsBrain,
        readToHost: readSpoons,
        applyMove: (g, pid, m, now) => Spoons.act(g, pid, m, now).game,
        tick: (g, now) => Spoons.tick(g, now),
        pause: Spoons.pause,
        resume: Spoons.resume,
        afterReload: Spoons.afterReload,
        leave: (g, pid, now) => Spoons.leave(g, pid, now),
        assertInvariants: ({ game: g, views }) => {
          // 1. Exact 52-card conservation across hands + stock + discard during live play.
          if (g.phase === 'passing' || g.phase === 'grab') {
            const handCards = Object.values(g.hands).flat();
            const allCards = assertUniqueCards([...handCards, ...g.stock, ...g.discard], 'spoons live deck');
            assert(allCards.size === DECK_SIZE, `spoons card count ${allCards.size} !== 52`);
            for (const pid of g.seats) {
              assert((g.hands[pid]?.length ?? 0) === 4, `spoons seat ${pid} hand size !== 4`);
            }
            const grabPids = new Set(g.grabs.map((c) => c.pid));
            assert(grabPids.size === g.grabs.length, 'spoons duplicate grabber');
            assert(g.grabs.length <= Spoons.spoonCount(g), `spoons grabs ${g.grabs.length} > spoonCount ${Spoons.spoonCount(g)}`);
          }

          // 2. Strict private-hand & stock/discard secrecy across every serialized view.
          const { byPid, spectator } = views();
          const checkNoPrivateFields = (v: SpoonsView, who: string) => {
            const raw = v as Record<string, unknown>;
            assert(raw.hands === undefined, `spoons ${who} leaked hands`);
            assert(raw.stock === undefined, `spoons ${who} leaked stock`);
            assert(raw.discard === undefined, `spoons ${who} leaked discard`);
            assert(raw.picks === undefined, `spoons ${who} leaked picks`);
            if (g.phase === 'passing' || g.phase === 'grab') {
              assert(v.lastRound === undefined, `spoons ${who} leaked lastRound during ${g.phase}`);
            }
          };
          checkNoPrivateFields(spectator, 'spectator');
          assert(spectator.you === undefined, 'spoons spectator leaked you');

          for (const [pid, v] of Object.entries(byPid)) {
            checkNoPrivateFields(v, pid);
            if (v.you) {
              const expected = g.hands[pid] ?? [];
              assert(v.you.hand.length === expected.length, `spoons view ${pid} hand size mismatch`);
              for (let j = 0; j < expected.length; j++) {
                assert(v.you.hand[j] === expected[j], `spoons view ${pid} leaked foreign card`);
              }
            }
          }
        },
      });

      expect(res.terminated, `Spoons seed ${seed} did not terminate in ${res.steps} steps (phase=${res.game.phase}, round=${res.game.round})`).toBe(true);
      totalMoves += res.counts.moves;
      totalPauses += res.counts.pauses;
      totalReloads += res.counts.reloads;
    }

    expect(totalMoves).toBeGreaterThan(200);
    expect(totalPauses).toBeGreaterThan(10);
    expect(totalReloads).toBeGreaterThan(10);
  }, 30_000);

  it(`fuzzes Last Card (Eights) across ${SEEDS} seeds with 1/2-deck card conservation, secrecy, and chaos`, () => {
    let totalMoves = 0;
    let totalPauses = 0;
    let totalReloads = 0;
    let totalStales = 0;

    for (let i = 0; i < SEEDS; i++) {
      const seed = 5000 + i * 7919;
      const players = 2 + (i % 7); // 2..8 players (1 deck for 2–5, 2 decks for 6–8)
      let currentDeal = 0;
      let expectedDecks = 1;

      const res = runSim<Eights.Game, EightsView, Exclude<EightsToHost, { t: 'host' }>>({
        seed,
        players,
        maxSteps: 1800,
        create: () => Eights.newGame(`g-${seed}`, 'QRST', { target: i % 3 === 0 ? 0 : 100, specials: i % 4 !== 0, seconds: 30 }),
        join: (g, pid, name, online) => Eights.join(g, pid, name, online),
        start: (g, now, rand) => Eights.start(g, now, rand),
        view: (g, now, pid, opts) => viewEights(g, now, pid, opts),
        brain: eightsBrain,
        readToHost: readEights,
        applyMove: (g, pid, m, now, rand) => {
          if (m.t === 'play') return Eights.play(g, pid, m.at, m.card, m.suit, now);
          if (m.t === 'draw') return Eights.draw(g, pid, m.at, now, rand);
          return Eights.pass(g, pid, m.at, now);
        },
        tick: (g, now, rand) => Eights.tick(g, now, rand),
        pause: Eights.pause,
        resume: Eights.resume,
        afterReload: Eights.afterReload,
        leave: (g, pid, now) => Eights.leave(g, pid, now),
        assertInvariants: ({ game: g, views }) => {
          // 1. Track 1-deck (52) or 2-deck (104) conservation within every deal.
          if (g.deal !== currentDeal) {
            currentDeal = g.deal;
            expectedDecks = Eights.decksFor(g.seats.length);
          }
          if (g.phase === 'turn' || g.phase === 'result') {
            const counts = new Map<Card, number>();
            const activeCards = [...Object.values(g.hands).flat(), ...g.stock, ...g.discard];
            for (const c of activeCards) {
              assert(isValidCard(c), `eights invalid card ${String(c)}`);
              const next = (counts.get(c) ?? 0) + 1;
              assert(next <= expectedDecks, `eights card ${c} appeared ${next} times in ${expectedDecks}-deck deal`);
              counts.set(c, next);
            }
            const goneCards = Object.values(g.gone).reduce((sum, x) => sum + x.cards, 0);
            assert(
              activeCards.length + goneCards === expectedDecks * DECK_SIZE,
              `eights card conservation mismatch: ${activeCards.length} + ${goneCards} !== ${expectedDecks * DECK_SIZE}`,
            );
            assert((SUITS as readonly string[]).includes(g.activeSuit), `eights invalid activeSuit ${String(g.activeSuit)}`);
            assert(g.pendingDraw >= 0 && g.pendingDraw % 2 === 0, `eights invalid pendingDraw ${g.pendingDraw}`);
            assert(g.discard.length >= 1, 'eights discard must have at least 1 card');
          }

          // 2. Strict private-hand & drawn-card secrecy across every serialized view.
          const { byPid, spectator } = views();
          const checkNoPrivateFields = (v: EightsView, who: string) => {
            const raw = v as Record<string, unknown>;
            assert(raw.hands === undefined, `eights ${who} leaked hands`);
            assert(typeof v.stock === 'number', `eights ${who} stock must be count`);
          };
          checkNoPrivateFields(spectator, 'spectator');
          assert(spectator.hand === undefined, 'eights spectator leaked hand');
          assert(spectator.drawnCard === undefined, 'eights spectator leaked drawnCard');

          for (const [pid, v] of Object.entries(byPid)) {
            checkNoPrivateFields(v, pid);
            if (v.hand) {
              const expected = Eights.sortHandEights(g.hands[pid] ?? []);
              assert(v.hand.length === expected.length, `eights view ${pid} hand size mismatch`);
              for (let j = 0; j < expected.length; j++) {
                assert(v.hand[j] === expected[j], `eights view ${pid} leaked foreign card`);
              }
            }
            if (v.drawnCard !== undefined) {
              assert(g.phase === 'turn' && g.turn === pid && g.drew && v.drawnCard === g.drawnCard, `eights view ${pid} leaked drawnCard`);
            }
          }
        },
      });

      expect(res.terminated, `Last Card seed ${seed} did not terminate in ${res.steps} steps (phase=${res.game.phase}, deal=${res.game.deal})`).toBe(true);
      totalMoves += res.counts.moves;
      totalPauses += res.counts.pauses;
      totalReloads += res.counts.reloads;
      totalStales += res.counts.stales;
    }

    expect(totalMoves).toBeGreaterThan(200);
    expect(totalPauses).toBeGreaterThan(10);
    expect(totalReloads).toBeGreaterThan(10);
    expect(totalStales).toBeGreaterThan(20);
  }, 30_000);
});
