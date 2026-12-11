import { normalise } from './match';
import { categories, leaksAnswer, levels, opening, shared, type Secret, type Slot } from './words';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && !!value.trim();
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText);
const choiceKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ');

function readSecret(raw: unknown): Secret | string {
  if (!isRecord(raw) || !isText(raw.answer) || !normalise(raw.answer)) return 'needs an answer';
  const category = categories.find((value) => value === raw.category);
  if (!category) return 'unknown category';
  const level = levels.find((value) => value === raw.level);
  if (!level) return 'unknown difficulty';
  if (!isTextList(raw.also) || raw.also.some((alias) => !normalise(alias))) return 'invalid accepted variants';
  if (!isRecord(raw.words)) return 'needs a word bank';

  const answer = raw.answer.trim();
  const names = [answer, ...raw.also];
  const words: Secret['words'] = {};
  for (const [slot, choices] of Object.entries(raw.words)) {
    if (!Object.hasOwn(shared, slot)) return `unknown slot "${slot}"`;
    if (!isTextList(choices) || choices.length < 3 || choices.length > 8) {
      return `"${slot}" needs 3–8 nonempty choices`;
    }
    if (new Set(choices.map(choiceKey)).size !== choices.length) return `"${slot}" has repeated choices`;
    if (choices.some((choice) => names.some((name) => leaksAnswer(choice, name)))) {
      return `"${slot}" contains an answer or accepted variant word`;
    }
    words[slot as Slot] = choices.map((choice) => choice.trim());
  }
  for (const slot of opening[category].slots) {
    if (slot !== 'guess' && !words[slot]) return `opening frame needs "${slot}" choices`;
  }

  const keys = new Set([normalise(answer)]);
  const also = raw.also.map((alias) => alias.trim()).filter((alias) => {
    const key = normalise(alias);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  return { answer, category, level, also, words };
}

/** Keep the first usable secret for each answer or accepted variant, in input order. */
export function sanitizeSaladSecrets(input: unknown): { secrets: Secret[]; skipped: { index: number; reason: string }[] } {
  if (!Array.isArray(input)) return { secrets: [], skipped: [{ index: -1, reason: 'needs a list of secrets' }] };
  const secrets: Secret[] = [];
  const skipped: { index: number; reason: string }[] = [];
  const seen = new Set<string>();
  for (const [index, raw] of input.entries()) {
    const secret = readSecret(raw);
    if (typeof secret === 'string') {
      skipped.push({ index, reason: secret });
      continue;
    }
    const names = [secret.answer, ...secret.also].map(normalise);
    if (names.some((name) => seen.has(name))) {
      skipped.push({ index, reason: 'repeated answer or accepted variant' });
      continue;
    }
    names.forEach((name) => seen.add(name));
    secrets.push(secret);
  }
  return { secrets, skipped };
}
