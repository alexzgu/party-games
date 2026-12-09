import { doodle } from '../../lib/doodle';
import { BUILTIN_PICTURES } from '../../lib/pictures/builtin';
import type { Brain, BotView, Look, Plan } from '../../lib/room/bots';
import { DRAW_PROMPTS } from './state';
import type { PhoneView } from './view';

const WORDS = [...BUILTIN_PICTURES.map((p) => p.answer), ...DRAW_PROMPTS];
const matchesShape = (word: string, shape: string) => {
  const chars = [...word.toLowerCase()], mask = [...shape.toLowerCase()];
  return chars.length === mask.length && mask.every((ch, i) =>
    ch === '_' ? /\p{L}|\d/u.test(chars[i]) : ch === chars[i]);
};
const wait = (rand: () => number, left: number | null, max: number) =>
  Math.max(250, Math.min(1000 + rand() * max, (left ?? Infinity) - 800));

/** Only phone-safe fields inform the decision. In particular, the bot never receives picture refs. */
export function decide({ view, rand, mem, left }: Look<PhoneView>): Plan | null {
  if (view.phase === 'lobby') { delete mem.reveal; return null; }
  if (view.phase === 'draw' && view.drawPrompt) {
    return { key: 'draw', wait: wait(rand, left, 7000), act: () => [{ t: 'draw', drawing: doodle(rand) }] };
  }
  if (view.phase !== 'reveal' || view.you.isAuthor || view.you.solved || view.stage < 1) return null;
  let turn = mem.reveal as { round: number; earliest: number; tried: Set<string> } | undefined;
  if (!turn || turn.round !== view.round) {
    turn = { round: view.round, earliest: 1 + Math.floor(rand() * 4), tried: new Set() };
    mem.reveal = turn;
  }
  if (view.stage < turn.earliest) return null;
  const tried = turn.tried;
  const candidates = WORDS.filter((word) => !tried.has(word) && matchesShape(word, view.wordShape));
  if (!candidates.length) return null;
  return { key: `guess:${view.round}:${view.stage}`, wait: wait(rand, left, 2200), act: () => {
    const text = candidates[Math.floor(rand() * candidates.length)];
    tried.add(text);
    return [{ t: 'guess', text, round: view.round }];
  } };
}

/** The shared runner needs local clock metadata. Add it on the host, not to the wire projection. */
export const botView = (view: PhoneView, paused: boolean): PhoneView & BotView =>
  ({ ...view, left: view.timeLeft, paused });
export const brain: Brain<PhoneView & BotView> = { decide };
