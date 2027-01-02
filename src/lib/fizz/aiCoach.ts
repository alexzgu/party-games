// Lazy AI fallback for mid-match Fizzwick coaching. Never statically imported
// from the entry graph or FizzPanel.svelte (loaded via dynamic import only).
import { ClaudeError, streamLines } from '../claude';

const MAX_REPLY_CHARS = 600;
const FALLBACK_REPLY =
  'My crystal ball is fuzzy right now — try one of the quick questions or ask again in a moment.';

const COACH_SYSTEM = [
  'You are Fizzwick, a warm, concise Hong Kong Old Style Mahjong coach at a friendly party game.',
  'Reply in 2 to 4 short plain-English sentences max. No markdown headers, bold markers, or bullet lists.',
  'Stick strictly to the visible match state provided and Hong Kong Old Style Mahjong rules.',
  'Never invent, guess, or reveal hidden tiles, wall order, or opponents’ concealed hands.',
  'If the question is unrelated to the game or impossible to answer from visible info, say so kindly in one sentence.',
].join(' ');

/**
 * Asks the configured fast AI model a question about the current visible match state.
 * Always resolves to a friendly string and never throws.
 */
export async function askMatchCoach(
  question: string,
  context: string,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) return '';

  const q = question.trim();
  if (!q) return FALLBACK_REPLY;

  const lines: string[] = [];
  const prompt = context.trim()
    ? `Visible match state:\n${context.trim()}\n\nPlayer question: ${q}`
    : `Player question: ${q}`;

  try {
    await streamLines({
      system: COACH_SYSTEM,
      prompt,
      isPrivate: true,
      tier: 'fast',
      maxTokens: 240,
      signal,
      onLine(line) {
        const clean = line.trim();
        if (clean) lines.push(clean);
      },
    });
  } catch (err) {
    if (signal?.aborted) return '';
    if (err instanceof ClaudeError && err.message.trim()) return err.message.trim();
    return FALLBACK_REPLY;
  }

  if (signal?.aborted) return '';
  const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
  if (!joined) return FALLBACK_REPLY;
  return joined.length > MAX_REPLY_CHARS ? `${joined.slice(0, MAX_REPLY_CHARS - 1).trimEnd()}…` : joined;
}
