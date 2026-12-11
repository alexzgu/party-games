// On-demand offline AI fact-check for Smarty Pants and Big Board packs: Fizzwick audits numbered
// questions or clues in batches and streams back only flagged items (`wrong` or `stale`) with a
// concise one-line reason, ready to hand straight into FixCards.
import { ClaudeError, streamLines } from './claude';
import { aboutOf, MAX_REQUEST_BYTES } from './addMore';
import { CARD_MAX, headLines, packBlock, packText } from './packText';
import { PROBLEM_MAX, type FixContext } from './fixCards';
import { SERVER_MAX_TOKENS } from './wizard';

/** Fact-check classification for one card. */
export type FactStatus = 'ok' | 'stale' | 'wrong';

/** One flagged card from a fact-check run (`index` is the card's 0-based index in the input list). */
export interface FactFlag {
  index: number;
  status: 'stale' | 'wrong';
  reason: string;
}

/** The most characters a flag's one-line reason may have. */
export const FACT_REASON_MAX = 140;

/** Max items per fact-check request, keeping every batch well inside request and output token caps. */
export const FACT_BATCH = 30;

/**
 * Output tokens reserved for one fact-check batch: a short fixed overhead plus about one flag line
 * per item (only flagged items are written), never above the server's cap. A full 30-item batch
 * reserves 2,200 tokens rather than the whole server cap.
 */
export const factCheckMaxTokens = (items: number): number => Math.min(SERVER_MAX_TOKENS, 400 + Math.max(0, items) * 60);

const bytes = (s: string) => new TextEncoder().encode(JSON.stringify(s)).length;

/** Explains a game's line format to the fact-checker so it knows which cell is the marked right answer. */
export const FACT_FORMATS: Readonly<Record<string, string>> = {
  trivia: 'Each item is formatted as "Question: Category | Question | Right answer | Wrong 1 | Wrong 2 | Wrong 3" — the first choice right after the question is the marked right answer, and the last three are wrong distractors.',
  quiz: 'Each item is formatted as "Category | Level | Clue | Answer" — level 1 is easiest, and the final cell is the marked right answer.',
};

/**
 * Builds the system and user prompt for one batch of numbered items (`startNum` is 1-based).
 * Pack text is wrapped in `packBlock` / `packText` so player-written cards stay material only.
 */
export function factCheckPrompt(
  gameLabel: string,
  ctx: Pick<FixContext, 'name' | 'blurb' | 'about'>,
  batchLines: readonly string[],
  startNum: number,
  itemFormat?: string,
): { system: string; prompt: string } {
  const formatLine = itemFormat ? `\n\nItem format: ${itemFormat}` : '';
  const system = `You are a strict fact-checker auditing ${gameLabel} questions and clues for a party trivia game.${formatLine}

Audit every numbered item carefully into one of three categories:
1. wrong — factually incorrect marked right answer, misstated clue or question, or multiple right answers among the choices.
2. stale — time-sensitive claim that may have changed ("current" title holder, recent sports/awards record, population, price, ranking) or a genuinely uncertain niche fact.
3. ok — solidly accurate and unambiguous.

Output ONLY the flagged items (wrong or stale), one per line in this exact format:
<number> | <wrong|stale> | <concise 1-line reason>

Rules:
- Use the item's exact number from the list.
- Keep each reason concise, specific, and under ${FACT_REASON_MAX} characters on one line.
- Do NOT output items that are ok.
- If every item is ok, output a single line: ALL OK
- No headings, no commentary, no markdown, no extra text before or after.`;

  const numbered = batchLines.map((line, i) => `${startNum + i}. ${packText(line, CARD_MAX)}`);
  const parts = [
    packBlock('The pack being checked', 'pack', headLines(ctx.name, aboutOf(ctx.about ?? ctx.blurb))),
    packBlock('The numbered items to fact-check', 'items', numbered),
    'Check every numbered item above. Output only flagged items as "<number> | <wrong|stale> | <concise 1-line reason>", or "ALL OK" if none are flagged.',
  ];
  return { system, prompt: parts.join('\n\n') };
}

/** Matches `<number> | <status> | <reason>`, tolerating optional markdown bold/dot around the number or status. */
const FACT_LINE = /^\s*(?:[-*•]\s*)?(?:\*\*)?\s*#?(\d{1,4})\.?\s*(?:\*\*)?\s*\|\s*(?:\*\*)?\s*([a-zA-Z]+)\s*(?:\*\*)?\s*\|\s*(.+)$/;

function cleanReason(raw: string): string {
  const cleaned = raw.replace(/\p{Cf}/gu, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  if (!cleaned) return '';
  const chars = [...cleaned];
  if (chars.length <= FACT_REASON_MAX) return cleaned;
  return `${chars.slice(0, FACT_REASON_MAX - 1).join('').trimEnd()}…`;
}

/**
 * Parses one streamed line into a `FactFlag` whose 0-based `index` lies in `[minIdx, maxIdx]`.
 * Numbers in the line are 1-based (`1` -> index `0`). Returns `null` for `ALL OK`, `ok`,
 * out-of-range numbers, empty reasons, preambles, or malformed lines.
 */
export function parseFactLine(line: string, minIdx: number, maxIdx: number): FactFlag | null {
  const trimmed = line.trim();
  if (!trimmed || /^all\s+ok\.?$/i.test(trimmed)) return null;
  const m = FACT_LINE.exec(trimmed);
  if (!m) return null;
  const index = Number(m[1]) - 1;
  if (!Number.isInteger(index) || index < minIdx || index > maxIdx) return null;
  const status = m[2].toLowerCase();
  if (status !== 'wrong' && status !== 'stale') return null;
  const reason = cleanReason(m[3]);
  if (!reason) return null;
  return { index, status, reason };
}

/** Sorts flags with `'wrong'` before `'stale'`, then ascending `index`. */
export function sortFactFlags(flags: readonly FactFlag[]): FactFlag[] {
  return [...flags].sort((a, b) => {
    const rank = (a.status === 'wrong' ? 0 : 1) - (b.status === 'wrong' ? 0 : 1);
    return rank !== 0 ? rank : a.index - b.index;
  });
}

const ALL_OK = /^all\s+ok\.?$/i;

export interface FactCheckRun<T> {
  gameLabel: string;
  /** Optional format explanation telling the checker which cell is the marked right answer. */
  itemFormat?: string;
  items: readonly T[];
  lineOf: (item: T) => string;
  context: FixContext;
  /** Optional live privacy check re-evaluated before each batch (fails closed when omitted or non-false). */
  isPrivate?: () => boolean;
  signal?: AbortSignal;
  onFlag?: (flag: FactFlag) => void;
  onProgress?: (checked: number, total: number) => void;
}

/**
 * Splits `items` into batches of up to `FACT_BATCH` (honoring `MAX_REQUEST_BYTES`), streams each
 * batch through Fizzwick at `'thorough'` tier, deduplicates flags by `index` (`'wrong'` beats
 * `'stale'`), emits live updates via `onFlag` / `onProgress`, and returns sorted `FactFlag[]`.
 * Throws a `ClaudeError` if a batch is cut off by the token limit or produces no readable verdict
 * (neither a valid flag nor `ALL OK`), so unchecked items are never misreported as solid.
 */
export async function runFactCheck<T>(o: FactCheckRun<T>): Promise<FactFlag[]> {
  const total = o.items.length;
  o.onProgress?.(0, total);
  if (total === 0) return [];

  const byIndex = new Map<number, FactFlag>();
  const budget = MAX_REQUEST_BYTES - 1024;
  let offset = 0;

  while (offset < total) {
    if (o.signal?.aborted) break;

    const base = factCheckPrompt(o.gameLabel, o.context, [], offset + 1, o.itemFormat);
    let used = bytes(base.system) + bytes(base.prompt);
    const batchLines: string[] = [];

    while (offset + batchLines.length < total && batchLines.length < FACT_BATCH) {
      const idx = offset + batchLines.length;
      const line = o.lineOf(o.items[idx]);
      const entry = `${idx + 1}. ${packText(line, CARD_MAX)}`;
      const extra = bytes(entry) + 2;
      if (batchLines.length > 0 && used + extra > budget) break;
      used += extra;
      batchLines.push(line);
    }

    const start = offset;
    const end = offset + batchLines.length - 1;
    const { system, prompt } = factCheckPrompt(o.gameLabel, o.context, batchLines, start + 1, o.itemFormat);
    const batchPrivate = o.isPrivate ? o.isPrivate() !== false : o.context.isPrivate !== false;
    let sawAllOk = false;
    let sawFlag = false;

    const stop = await streamLines({
      system,
      prompt,
      tier: 'thorough',
      maxTokens: factCheckMaxTokens(batchLines.length),
      isPrivate: batchPrivate,
      signal: o.signal,
      onLine: (raw) => {
        if (ALL_OK.test(raw.trim())) {
          sawAllOk = true;
          return;
        }
        const flag = parseFactLine(raw, start, end);
        if (!flag) return;
        sawFlag = true;
        const prev = byIndex.get(flag.index);
        if (!prev || (prev.status === 'stale' && flag.status === 'wrong')) {
          byIndex.set(flag.index, flag);
          o.onFlag?.(flag);
        }
      },
    });

    if (o.signal?.aborted) break;
    if (stop === 'cut') {
      throw new ClaudeError(`Fizzwick's check for items ${start + 1}–${end + 1} was cut short. Try again.`);
    }
    if (!sawFlag && !sawAllOk) {
      throw new ClaudeError(`Fizzwick's answer for items ${start + 1}–${end + 1} couldn't be read. Try again.`);
    }
    offset += batchLines.length;
    o.onProgress?.(offset, total);
  }

  return sortFactFlags([...byIndex.values()]);
}

function capProblem(s: string): string {
  return packText(s, PROBLEM_MAX);
}

/**
 * Builds a static, bounded `"What's wrong?"` prompt for `FixCards` (capped to `PROBLEM_MAX`).
 * Uses fixed safe summaries rather than model-authored text so untrusted card text can never
 * steer `FixCards` outside its `<pack>` / `<cards>` blocks.
 */
export function problemSummaryFrom(flags: readonly FactFlag[]): string {
  if (!flags.length) return '';
  const hasWrong = flags.some((f) => f.status === 'wrong');
  const hasStale = flags.some((f) => f.status === 'stale');
  if (hasWrong && hasStale) return capProblem('Fix inaccurate answers, outdated claims, or ambiguous clues');
  if (hasWrong) {
    return capProblem(
      flags.length === 1
        ? 'Fix the inaccurate answer or ambiguous clue so it has one clear verified answer'
        : 'Fix inaccurate answers or ambiguous clues so each has one clear verified answer',
    );
  }
  return capProblem(
    flags.length === 1
      ? 'Replace the outdated or uncertain claim with a clear, timeless, verified fact'
      : 'Replace outdated or uncertain claims with clear, timeless, verified facts',
  );
}
