// What the host screen plays for the room (hostCues.svelte.ts plays it): worked out from two looks
// at the game, so every room game sounds alike and the rule is tested without a speaker.

/** What a step is for the room: everyone busy on their phones, voting, an answer shown, the end, or nothing to mark. */
export type StepKind = 'work' | 'vote' | 'reveal' | 'over' | 'quiet';
export type Moment = {
  /** Changes when the game moves on, and only then. */
  step: string;
  kind: StepKind;
  /** How many players are done (answered, voted, guessed it). */
  got?: number;
  /** Milliseconds left, null without a timer. */
  left?: number | null;
  paused?: boolean;
};
export type Cue = { play: 'go' | 'count' | 'reveal' | 'win' | 'tick' } | { play: 'arrive'; n: number };

const START = { work: 'go', vote: 'count', reveal: 'reveal', over: 'win', quiet: null } as const;
/** The last seconds of a step that tick. */
export const LAST = 5;
const seconds = (m: Moment) => (m.left == null ? null : Math.ceil(m.left / 1000));

/** Nothing for the first look: a screen opened or reloaded mid-game stays silent. */
export function cuesFor(before: Moment | null, now: Moment): Cue[] {
  if (!before) return [];
  if (before.step !== now.step) {
    const play = START[now.kind];
    return play ? [{ play }] : [];
  }
  const out: Cue[] = [];
  if ((now.got ?? 0) > (before.got ?? 0)) out.push({ play: 'arrive', n: now.got! });
  const s = seconds(now);
  if ((now.kind === 'work' || now.kind === 'vote') && !now.paused && s !== null && s > 0 && s <= LAST && s !== seconds(before)) out.push({ play: 'tick' });
  return out;
}
