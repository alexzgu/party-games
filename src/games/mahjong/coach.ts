// Instant offline Fizzwick coach for Hong Kong Old Style Mahjong (lives in Mahjong's lazy chunk).
import type { MatchCoach } from '../../lib/fizz/matchHelp.svelte';
import { advise } from './advisor';
import { MAX_FAN } from './logic';
import { tenpaiDiscards, type Meld } from './scoring';
import {
  WIND_NAMES,
  kindOf,
  tileHanzi,
  tileName,
  tileShort,
  type TileId,
  type TileKind,
} from './tiles';
import type { View } from './view';

export const MAHJONG_COACH_CHIPS: readonly { label: string; ask: string }[] = [
  { label: 'What should I play?', ask: 'What should I play?' },
  { label: 'Can I win?', ask: 'Can I win?' },
  { label: 'Pong vs Chow', ask: 'What is the difference between Pong and Chow?' },
  { label: 'How does Fan work?', ask: 'How does Fan work?' },
];

const normalize = (q: string): string =>
  q
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const endsSentence = (s: string): string =>
  /[.!?。！？」)]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`;

const formatKinds = (kinds: readonly TileKind[]): string =>
  kinds.map((k) => tileName(k)).join(', ');

const isDefinitionQuestion = (n: string): boolean =>
  /^(what is|what s|whats|what does|what are|define|explain|meaning of)\b/.test(n);

const ADVICE_PATTERNS: readonly RegExp[] = [
  /\bwhat should i play\b/,
  /\bwhat i should play\b/,
  /\bwhat should i discard\b/,
  /\bwhat should i claim\b/,
  /\bwhat do i discard\b/,
  /\bwhat to discard\b/,
  /\bwhat to play\b/,
  /\bbest tile\b/,
  /\bbest play\b/,
  /\bwhich tile\b/,
  /\bwhich discard\b/,
  /\bbest move\b/,
  /\brecommend\b/,
  /\bhint\b/,
  /\badvice\b/,
];

const WIN_STATUS_PATTERNS: readonly RegExp[] = [
  /\bcan i win\b/,
  /\bcan i call mahjong\b/,
  /\bam i tenpai\b/,
  /\bam i ready\b/,
  /\bwhat am i waiting\b/,
  /\bmy waits\b/,
  /\bready hand\b/,
  /\bhow close\b/,
];

function answerLiveAdvice(v?: View | null): string {
  if (!v || v.spectator || v.mySeat === null) {
    return 'Live hand advice is for seated players during an active hand. Take a seat and ask once tiles are dealt!';
  }

  const advice = advise(v);
  if (!advice) {
    if (v.phase === 'discard' && !v.myTurn) {
      const name = v.seats[v.turn]?.name ?? 'another player';
      return `It’s ${name}’s turn — wait for your draw, then ask again!`;
    }
    return 'No live move to suggest right now.';
  }

  if (advice.selfAction?.kind === 'zimo') {
    return `Call Self-draw (自摸)! ${endsSentence(advice.selfAction.reason)}`;
  }

  const parts: string[] = [];

  if (advice.selfAction) {
    const label = advice.selfAction.kind === 'ankong' ? 'Concealed Kong (暗槓)' : 'Added Kong (加槓)';
    const tilePart =
      advice.selfAction.tileKind !== undefined
        ? ` with ${tileName(advice.selfAction.tileKind)} (${tileHanzi(advice.selfAction.tileKind)})`
        : '';
    parts.push(`You can declare ${label}${tilePart}. ${endsSentence(advice.selfAction.reason)}`);
  }

  if (advice.recommendedDiscard) {
    const d = advice.recommendedDiscard;
    let line = `Try discarding ${tileName(d.kind)} (${tileHanzi(d.kind)}). ${endsSentence(d.reason)}`;
    if (d.tenpaiAfter && d.waitKinds?.length) {
      line += ` That puts you Ready (叫糊), waiting on: ${formatKinds(d.waitKinds)}.`;
    }
    parts.push(line);
  }

  if (advice.recommendedClaim) {
    const c = advice.recommendedClaim;
    const reason = endsSentence(c.reason);
    if (c.kind === 'hu') {
      parts.push(`Call Mahjong (食糊)! ${reason}`);
    } else if (c.kind === 'kong') {
      parts.push(`Claim Kong (槓)! ${reason}`);
    } else if (c.kind === 'pong') {
      parts.push(`Claim Pong (碰)! ${reason}`);
    } else if (c.kind === 'chow') {
      const pair = c.chowTiles
        ? ` (${tileName(kindOf(c.chowTiles[0]))} + ${tileName(kindOf(c.chowTiles[1]))})`
        : '';
      parts.push(`Claim Chow (上)${pair}! ${reason}`);
    } else {
      parts.push(`Pass. ${reason}`);
    }
  }

  return parts.length > 0 ? parts.join(' ') : advice.headline;
}

function answerLiveWinStatus(v?: View | null): string {
  if (!v || v.spectator || v.mySeat === null) {
    return 'To win, build 4 sets (Chows, Pongs, or Kongs) and 1 pair (14 tiles). Once you’re seated in a hand, ask again and I’ll check your exact waits!';
  }

  if (v.phase !== 'discard' && v.phase !== 'claim') {
    return 'No hand is active right now — once tiles are dealt, ask again and I’ll check your waits!';
  }

  if (v.canSelfWin) {
    return `Yes! You can win right now by Self-draw (自摸) for ${v.selfWinFan ?? 0} Fan!`;
  }

  if (v.phase === 'claim' && v.claimOptions?.win) {
    const tileLabel = v.pending ? tileName(kindOf(v.pending.tile)) : 'that discard';
    return `Yes! You can call Mahjong (食糊) on ${tileLabel} right now for ${v.claimOptions.winFan ?? 0} Fan!`;
  }

  if (v.waiting.length > 0) {
    const waits = v.waiting.map((w) => `${tileName(w.kind)} (${w.fan} Fan)`).join(', ');
    return `You’re Ready (叫糊 / Tenpai)! Waiting on: ${waits}.`;
  }

  if (v.myTurn && v.myHand.length % 3 === 2) {
    const mySeatObj = v.seats[v.mySeat];
    let map = v.tenpaiMap;
    if (!map && mySeatObj) {
      map = tenpaiDiscards(
        v.myHand,
        mySeatObj.melds,
        { seatWind: mySeatObj.seatWind, roundWind: v.roundWind, selfDraw: false },
        v.settings.minFan,
        MAX_FAN,
        true,
      );
    }
    const entries = map ? Object.entries(map).filter(([, waits]) => waits.length > 0) : [];
    if (entries.length > 0) {
      const [dkRaw, waitKinds] = entries.sort((a, b) => b[1].length - a[1].length)[0];
      const dk = Number(dkRaw);
      const extra =
        entries.length > 1 ? ` (${entries.length} discard options reach Tenpai.)` : '';
      return `One discard away! Discard ${tileName(dk)} (${tileHanzi(dk)}) to be Ready (叫糊), waiting on: ${formatKinds(waitKinds)}.${extra}`;
    }
  }

  return `Not yet — you’re still building toward 4 sets and a pair (min ${v.settings.minFan} Fan).`;
}

const SETTINGS_BEST_PLAY_RE =
  /\b(beginner hints?|advisor|best play hints?|best tile hints?)\b|^(best play|best tile)$|\b(what is|what are|explain|how does|turn on|toggle)\b.*\b(best play|best tile)\b/;

const LIVE_BEST_RE =
  /\b(my|your|our)\b.*\b(best play|best tile)\b|\bwhats\b.*\b(best play|best tile)\b|\b(best play|best tile)\b.*\b(to keep|to discard|to play|to claim|to throw|to drop|to hold|to pass|should i|do i|for me|here|right now|this turn)\b|\b(which|what)\s+is\s+the\s+(best play|best tile)\b(?!\s+(hints?|features?|toggles?|settings?|options?|advisor|highlights?|mode|button|switch)\b)/;

const SETTINGS_HIGHLIGHT_RE =
  /\b(what does|why are|why is|how does|explain)\b.*\b(highlight|highlights|highlighting|highlighted|matching|cyan|glow|already discarded)\b|\b(selected tile highlight|tile highlighting)\b|^(highlight|highlights|highlighting|matching tiles?|already discarded)$/;

function answerSettingsFaq(n: string, raw: string): string | null {
  // 1. Best-play hints / Beginner advisor (check before highlight & live advice)
  if (SETTINGS_BEST_PLAY_RE.test(n) && !LIVE_BEST_RE.test(n)) {
    return 'Best-play hints (the beginner advisor) highlight the strongest discard or claim using only tiles visible to you on the table — it never peeks at hidden hands or the wall.';
  }

  // 2. Ready-hand / Tenpai hints (叫糊) (check before live win status)
  if (
    /\b(ready hand|tenpai|giu wu)\s+hints?\b/.test(n) ||
    (/\bhints?\b/.test(n) && (/\b(ready hand|tenpai|giu wu)\b/.test(n) || raw.includes('叫糊'))) ||
    (/\bready hand\b/.test(n) && isDefinitionQuestion(n))
  ) {
    return 'Ready-hand hints mark discards that leave you 1 tile away from winning — also called Tenpai (聽牌) or Giu Wu (叫糊) — and show which tiles you’re waiting on.';
  }

  // 3. 3D Board vs Compact view
  if (
    /\b(3d board|compact view|board view|table view|landscape)\b/.test(n) ||
    (/\b3d\b/.test(n) && /\b(compact|view|board|table)\b/.test(n)) ||
    (/\bcompact\b/.test(n) && /\b(3d|board|table|layout|mode)\b/.test(n))
  ) {
    return '3D Board lays out the full 2.5D mahjong table with walls and opponent racks (great in landscape!), while Compact view keeps everything flat and tight for smaller screens.';
  }

  // 4. Tile corner labels
  if (/\b(corner labels?|tile labels?)\b/.test(n)) {
    return 'Tile corner labels add small numbers and letters (1–9, E/S/W/N, R/G/W) to tiles so every suit, Wind, and Dragon is easy to read at a glance.';
  }

  // 5. Selected tile highlight
  if (SETTINGS_HIGHLIGHT_RE.test(n)) {
    return 'Tapping any tile in your hand highlights all already-discarded and melded copies on the table so you can count what’s left!';
  }

  return null;
}

function answerFaq(n: string): string | null {
  // 1. Pong vs Chow (check before individual pong / chow)
  if (
    (/\bpong\b/.test(n) && /\bchow\b/.test(n)) ||
    /\bdifference between pong and chow\b/.test(n)
  ) {
    return 'Pong (碰) completes 3 identical tiles and can be claimed from ANY player’s discard. Chow (上) completes a 3-tile numbered run (like 3–4–5 of the same suit) and can ONLY be claimed from the player to your left. Pong also beats Chow in claim priority.';
  }

  // 2. Claim priority
  if (
    /\bclaim priority\b|\bpriority\b|\btie\b.*\bclaim\b|\bwho wins\b.*\bclaim\b|\bbeat chow\b|\bbeats chow\b/.test(
      n,
    )
  ) {
    return 'Claim priority is Mahjong (Win) > Kong / Pong > Chow. If two players call Mahjong on the same discard, the seat closest counter-clockwise from the discarder wins.';
  }

  // 3. Robbing a Kong (check before generic kong)
  if (/\b(rob|robbing|rob kong)\b|搶槓/.test(n)) {
    return 'Robbing a Kong (搶槓) happens when a player upgrades an exposed Pong into an added Kong. An opponent who needs that exact tile to win can steal it to declare Mahjong for +1 Fan!';
  }

  // 4. All Pongs (check before generic pong)
  if (/\b(all pongs|all pong|duidui)\b|對對糊/.test(n)) {
    return 'All Pongs (對對糊) is a hand made of 4 triplets/kongs and 1 pair with no Chows. It scores 3 Fan in Hong Kong Old Style.';
  }

  // 5. All Chows (check before generic chow)
  if (/\b(all chows|all chow|ping hu)\b|平糊/.test(n)) {
    return 'All Chows (平糊) is a hand made of 4 sequential runs and 1 pair with no Pongs or Kongs. It scores 1 Fan in Hong Kong Old Style.';
  }

  // 6. Half Flush / Pure Suit / Flush
  if (/\b(half flush|pure suit|full flush|flush)\b|混一色|清一色/.test(n)) {
    return 'Half Flush (混一色) uses one numbered suit plus Winds or Dragons for 3 Fan. Pure Suit / Full Flush (清一色) uses only a single numbered suit with no honors for 7 Fan.';
  }

  // 7. Concealed Hand
  if (/\b(concealed hand|concealed|closed hand|mun chin)\b|門前清/.test(n)) {
    return 'Concealed Hand (門前清) means winning without claiming any exposed Chows, Pongs, or open Kongs (concealed Kongs are still allowed). It earns +1 Fan!';
  }

  // 8. Zi Mo vs Sik Wu / Ron / Self-draw
  if (/\b(zi mo|zimo|tsumo|self draw|sik wu|ron)\b|自摸|食糊/.test(n)) {
    return 'Self-draw (自摸 / Zi Mo) is winning on a tile you drew yourself — it adds +1 Fan and all 3 opponents pay you. Sik Wu (食糊, like Ron) is winning off another player’s discard — only the discarder pays the full base payout.';
  }

  // 9. Dead wall & exhaustive draw
  if (/\b(dead wall|exhaustive draw|draw game|no winner|wall runs out)\b|流局/.test(n)) {
    return 'The last 14 tiles form the dead wall, reserved strictly for replacement draws after Kongs. If the live wall empties with no winner, it’s an exhaustive draw (流局) and nobody pays points.';
  }

  // 10. Kong
  if (/\b(kong|gong|ankong|addkong)\b|槓/.test(n)) {
    return 'A Kong (槓) is 4 identical tiles: exposed (claimed from a discard), concealed (暗槓, all 4 from your hand), or added (加槓, upgrading an exposed Pong). Each Kong earns a bonus replacement draw from the dead wall (up to 4 Kongs per hand).';
  }

  // 11. Pong
  if (/\bpong\b|碰/.test(n)) {
    return 'A Pong (碰) is a set of 3 identical tiles. You can claim a Pong from ANY player’s discard — it immediately jumps to your turn and you discard next.';
  }

  // 12. Chow
  if (/\b(chow|seong)\b|上/.test(n)) {
    return 'A Chow (上 / Seong) is a run of 3 consecutive tiles in the same numbered suit (like 4–5–6 Dots). You can ONLY claim a Chow from the player sitting immediately to your left.';
  }

  // 13. Tenpai / Giu Wu
  if (/\b(tenpai|giu wu|waiting)\b|叫糊/.test(n)) {
    return 'Tenpai — called Giu Wu (叫糊) in Cantonese — means your hand is just 1 tile away from winning! Any tile that completes your hand and meets the table’s minimum Fan puts you in Ready status.';
  }

  // 14. Fan & Chicken Hand
  if (/\b(fan|chicken hand|scoring|points|how do you score)\b|雞糊/.test(n)) {
    return 'Hong Kong Old Style scores hands in Fan: 0 Fan is a Chicken Hand (雞糊, allowed when min Fan is 0), 1 Fan basics include Dragon/Wind Pongs, All Chows, Self-draw, and Concealed Hand, 3 Fan covers Half Flush and All Pongs, Pure Suit is 7 Fan, and scores cap at 10 Fan (with special 13-Fan Limit hands).';
  }

  // 15. Winds (Seat Wind vs Round Wind)
  if (/\bwind\b|\bwinds\b|\bseat wind\b|\bround wind\b/.test(n)) {
    return 'Dealer is always East Wind (東), with South, West, and North going counter-clockwise. A Pong or Kong matching your Seat Wind or the Round Wind scores +1 Fan — or +2 Fan if it matches both!';
  }

  // 16. Dragons
  if (/\b(dragon|dragons)\b|中|發|白/.test(n)) {
    return 'The three Dragons are Red (中), Green (發), and White (白). A Pong or Kong of any Dragon automatically scores +1 Fan!';
  }

  // 16b. Win conditions / hands list (after specific Fan, Chicken Hand, Wind, and Dragon rules)
  if (/\b(win conditions?|all hands|hands? list|combinations?|how to score)\b/.test(n)) {
    return 'To win, make 4 sets + 1 pair (14 tiles). Scoring patterns run 1–7 Fan — like Dragons, Winds, All Pongs, Half Flush, and Pure Suit — plus special 13-Fan Limit hands. Tap the 🀄 Hands button in the top bar for the full list!';
  }

  // 17. Winning hand shape
  if (/\bwinning hand\b|\bhand shape\b|\bhow to win\b|\bhow do i win\b|\b14 tiles\b|\bthirteen orphans\b|\blimit hand\b/.test(n)) {
    return 'A standard winning hand has 4 sets (Chows, Pongs, or Kongs) plus 1 pair — 14 tiles total. Special 13-Fan Limit hands also exist, like Thirteen Orphans (one of every 1, 9, Wind, and Dragon, plus one duplicate).';
  }

  // 18. Tile suits & deck
  if (/\bsuit\b|\bsuits\b|\bdeck\b|\bhow many tiles\b|\btile types\b|\bflowers\b|\bseasons\b|\bwan\b|\btong\b|\bsuo\b/.test(n)) {
    return 'This game uses the 136-tile Hong Kong set (no flowers or seasons): 3 numbered suits — Characters (Wan / 萬), Dots (Tong / 筒), and Bamboo (Suo / 索) — plus 4 Winds (東 南 西 北) and 3 Dragons (中 發 白). There are 4 copies of each of the 34 tile kinds.';
  }

  // 19. Dealer rotation / match length
  if (/\bdealer\b|\brotation\b|\brotate\b|\bhow long\b|\bmatch length\b|\bhow many hands\b/.test(n)) {
    return 'East starts as the dealer each match. After every hand, the dealer role rotates counter-clockwise to the next seat until all scheduled hands are finished.';
  }

  return null;
}

/**
 * Answers Mahjong questions instantaneously offline using live visible state (when provided)
 * plus a Hong Kong Old Style rules & terminology FAQ. Returns `null` when no instant match fits.
 */
export function answerMahjongFaq(q: string, v?: View | null): string | null {
  const raw = q.trim();
  if (!raw) return null;
  const n = normalize(raw);
  if (!n) return null;

  // Settings, controls & UI feature FAQs (checked before live patterns to prevent collisions)
  const settingsReply = answerSettingsFaq(n, raw);
  if (settingsReply) return settingsReply;

  // Live hand advice
  if (ADVICE_PATTERNS.some((re) => re.test(n))) {
    return answerLiveAdvice(v);
  }

  // Live win / waits status (let explicit definition questions fall through to FAQ)
  if (
    WIN_STATUS_PATTERNS.some((re) => re.test(n)) ||
    ((/\bgiu wu\b/.test(n) || raw.includes('叫糊')) && !isDefinitionQuestion(n))
  ) {
    return answerLiveWinStatus(v);
  }

  // Live table facts
  if (
    /\b(my wind|what wind am i|which wind am i)\b/.test(n) ||
    (/\bseat wind\b/.test(n) && !/\b(vs|versus|difference|round wind)\b/.test(n))
  ) {
    if (v && !v.spectator && v.mySeat !== null) {
      const seat = v.seats[v.mySeat];
      if (seat) {
        const wind = WIND_NAMES[seat.seatWind];
        const dealerNote = seat.isDealer ? ' (you are the Dealer!)' : '';
        return `Your Seat Wind is ${wind}${dealerNote}. A Pong or Kong of ${wind} Wind gives you +1 Fan.`;
      }
    }
    return answerFaq('seat wind');
  }

  if (
    /\b(round wind|table wind|prevailing wind)\b/.test(n) &&
    !/\b(vs|versus|difference|seat wind)\b/.test(n)
  ) {
    if (v && (v.phase === 'discard' || v.phase === 'claim' || v.phase === 'handOver')) {
      return `The Round Wind is ${WIND_NAMES[v.roundWind]} (Hand ${v.handIndex + 1} of ${v.totalHands}). A Pong or Kong of ${WIND_NAMES[v.roundWind]} Wind scores +1 Fan for everyone.`;
    }
    return answerFaq('round wind');
  }

  if (/\b(min fan|minimum fan|fan minimum)\b/.test(n)) {
    if (v) {
      const note =
        v.settings.minFan === 0
          ? 'Chicken Hands (0 Fan) are allowed!'
          : `You need at least ${v.settings.minFan} Fan to call Mahjong.`;
      return `This table’s minimum is ${v.settings.minFan} Fan. ${note}`;
    }
    return answerFaq('fan');
  }

  if (/\b(wall left|how many tiles left|tiles remaining|tiles left)\b/.test(n)) {
    if (v && (v.phase === 'discard' || v.phase === 'claim')) {
      return `There are ${v.wallLeft} live tiles left in the wall (+ ${v.deadWallLeft} dead wall tiles reserved for Kong draws).`;
    }
    return answerFaq('dead wall');
  }

  return answerFaq(n);
}

function formatMeld(meld: Meld, hideConcealed: boolean): string {
  if (meld.kind === 'ckong' && hideConcealed) return 'concealed kong';
  const labels = meld.tiles.map((t) => (t < 0 ? '?' : tileShort(kindOf(t)))).join('-');
  return `${meld.kind}(${labels})`;
}

/**
 * Builds a strictly visible-only summary of the match for optional AI coaching.
 * Never includes opponents' concealed hands or hidden wall tiles.
 */
function buildContext(v: View | null): string {
  if (!v) return 'No active Mahjong table view.';

  const lines: string[] = [
    `Phase: ${v.phase} | Hand ${v.handIndex + 1}/${v.totalHands} | Round Wind: ${WIND_NAMES[v.roundWind]} | Min Fan: ${v.settings.minFan}`,
    `Wall left: ${v.wallLeft} live (+ ${v.deadWallLeft} dead wall) | Turn: Seat ${v.turn} (${v.seats[v.turn]?.name ?? '?'})`,
  ];

  if (v.spectator || v.mySeat === null) {
    lines.push('Viewer: spectator (no private hand).');
  } else {
    const me = v.seats[v.mySeat];
    lines.push(
      `Viewer: Seat ${v.mySeat} (${me?.name ?? 'You'}), Seat Wind: ${WIND_NAMES[me?.seatWind ?? 0]}${me?.isDealer ? ' (Dealer)' : ''}, My turn: ${v.myTurn ? 'yes' : 'no'}`,
    );
    lines.push(`My hand (${v.myHand.length}): ${v.myHand.map((t) => tileShort(kindOf(t))).join(' ')}`);
    if (v.myDrawn !== null) lines.push(`My drawn tile: ${tileShort(kindOf(v.myDrawn))}`);
    if (v.canSelfWin) lines.push(`Can self-draw win: YES (${v.selfWinFan ?? 0} Fan)`);
    if (v.waiting.length > 0) {
      lines.push(
        `Waiting (Tenpai): ${v.waiting.map((w) => `${tileShort(w.kind)}(${w.fan}F)`).join(', ')}`,
      );
    }
    if (v.phase === 'claim' && v.pending) {
      lines.push(
        `Pending discard: ${tileShort(kindOf(v.pending.tile))} from seat ${v.pending.from}${v.pending.robKong ? ' (rob kong)' : ''}`,
      );
      if (v.claimOptions) {
        const opts: string[] = [];
        if (v.claimOptions.win) opts.push(`win(${v.claimOptions.winFan ?? 0}F)`);
        if (v.claimOptions.kong) opts.push('kong');
        if (v.claimOptions.pong) opts.push('pong');
        if (v.claimOptions.chows.length) opts.push(`chow(${v.claimOptions.chows.length})`);
        lines.push(`My claim options: ${opts.length ? opts.join(', ') : 'none'}`);
      }
    }

    const advice = advise(v);
    if (advice) {
      lines.push(`Advisor: ${advice.headline}`);
    }
  }

  for (const s of v.seats) {
    const isMe = !v.spectator && v.mySeat === s.seat;
    const melds = s.melds.length
      ? s.melds.map((m) => formatMeld(m, !isMe)).join(', ')
      : 'none';
    const discards = s.discards.length
      ? s.discards.map((t) => tileShort(kindOf(t))).join(' ')
      : 'none';
    lines.push(
      `Seat ${s.seat} ${s.name} (${WIND_NAMES[s.seatWind]}, ${s.score} pts, ${s.handCount} concealed): melds=[${melds}] discards=[${discards}]`,
    );
  }

  return lines.join('\n');
}

export function createMahjongCoach(getView: () => View | null): MatchCoach {
  return {
    game: 'mahjong',
    title: 'Mahjong Coach',
    chips: MAHJONG_COACH_CHIPS,
    answer: (q) => answerMahjongFaq(q, getView()),
    context: () => buildContext(getView()),
  };
}
