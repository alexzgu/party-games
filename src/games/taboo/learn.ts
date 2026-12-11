// "Learn from a round" for Don't Say It: picks the editable custom pack that supplied the most
// played cards and builds a bounded steer string for AddMore from cards that worked (got) vs.
// cards that got skipped (skip). Buzzes and time-outs are neutral: a buzz means the banned words
// did their job, and a time-out was simply unfinished at the buzzer.
import type { TabooPack } from '../../lib/packTypes';
import type { Turn } from './state';

/** The most a learned steer takes of AddMore's 120 characters, so the player has room to type more. */
export const STEER_MAX = 96;

/** A played word as a steer may carry it: no angle brackets or line breaks, spaces squeezed, at most 24 characters. */
const cleanWord = (w: string): string => w.replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

/**
 * "More like …; avoid ones like …" from the words got and skipped, taking one of each in turn so
 * both halves get a say, and only whole words: a word that would take it past `STEER_MAX` ends its side.
 */
export function steerFrom(gotWords: readonly string[], skippedWords: readonly string[]): string {
  const tidy = (list: readonly string[]) => {
    const seen = new Map<string, string>();
    for (const raw of list) {
      const w = cleanWord(raw);
      const k = w.toLowerCase();
      if (w && !seen.has(k)) seen.set(k, w);
    }
    return [...seen.values()];
  };
  const lists = [tidy(gotWords), tidy(skippedWords)];
  const picked: string[][] = [[], []];
  const text = (p: string[][]) => [p[0].length ? `More like ${p[0].join(', ')}` : '', p[1].length ? `avoid ones like ${p[1].join(', ')}` : ''].filter(Boolean).join('; ');
  const open = [lists[0].length > 0, lists[1].length > 0];
  for (let turn = 0; open[0] || open[1]; turn = 1 - turn) {
    if (!open[turn]) continue;
    const next = lists[turn][picked[turn].length];
    const tried = picked.map((p, k) => (k === turn ? [...p, next] : p));
    if (text(tried).length > STEER_MAX) { open[turn] = false; continue; }
    picked[turn].push(next);
    if (picked[turn].length >= lists[turn].length) open[turn] = false;
  }
  return text(picked);
}

export interface LearnTarget {
  pack: TabooPack;
  steer: string;
  gotCount: number;
  skipCount: number;
}

/**
 * Picks the custom pack this game should learn for, plus its bounded steer string, or null when
 * only built-in packs were played, no cards were played, or no unique custom pack can be identified.
 */
export function learnTargetFor(
  turns: readonly Turn[],
  packIds: readonly string[],
  packs: readonly TabooPack[],
  isBuiltin: (id: string) => boolean,
): LearnTarget | null {
  const played = turns.flatMap((t) => t.cards);
  if (!played.length) return null;

  const editable = new Map(packs.filter((p) => !isBuiltin(p.id)).map((p) => [p.id, p]));
  const counts = new Map<string, number>();
  for (const c of played) {
    if (c.packId && !isBuiltin(c.packId) && editable.has(c.packId)) {
      counts.set(c.packId, (counts.get(c.packId) ?? 0) + 1);
    }
  }

  const order = (id: string) => {
    const i = packIds.indexOf(id);
    return i < 0 ? packIds.length : i;
  };
  let bestId = [...counts.entries()].sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]))[0]?.[0];

  const uniquePackIds = [...new Set(packIds)];
  const customIds = uniquePackIds.filter((id) => !isBuiltin(id));
  const hasUntagged = played.some((c) => !c.packId);
  if (!bestId && hasUntagged && customIds.length === 1) {
    bestId = customIds[0];
  }

  const pack = bestId ? editable.get(bestId) : undefined;
  if (!pack) return null;

  const includeUntagged = customIds.length === 1 && uniquePackIds.length === 1 && customIds[0] === bestId;
  const items = played.filter((c) => c.packId === bestId || (includeUntagged && !c.packId));
  const got = items.filter((c) => c.mark === 'got').map((c) => c.word);
  const skipped = items.filter((c) => c.mark === 'skip').map((c) => c.word);
  return { pack, steer: steerFrom(got, skipped), gotCount: got.length, skipCount: skipped.length };
}
