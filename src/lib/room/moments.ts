// What a player's own phone marks for them (components/room/Moments.svelte shows it): their turn,
// their move going in, and points won. Worked out from two looks at their view, like hostCues.ts.
export interface Mine {
  /** The room and player: another seat starts afresh. '' or null marks nothing. */
  seat: string;
  /** Changes when the game moves on. */
  step: string | number;
  /** Something is waiting for this player. */
  need?: boolean;
  /** Their answer, vote or drawing for this step is in. */
  done?: boolean;
  score?: number;
}
export interface Marks { turn?: true; sent?: true; won?: number }

/** Nothing for the first look: a phone that joins or reloads mid-game stays quiet. */
export function marksFor(before: Mine | null, now: Mine | null): Marks {
  if (!before || !now || !now.seat || before.seat !== now.seat) return {};
  const same = before.step === now.step;
  const won = (now.score ?? 0) - (before.score ?? 0);
  return {
    ...(now.need && (!before.need || !same) ? { turn: true as const } : {}),
    ...(now.done && !before.done && same ? { sent: true as const } : {}),
    ...(won > 0 && before.score !== undefined ? { won } : {}),
  };
}
