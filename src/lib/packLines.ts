// How one game's pack reads as plain text lines, for "Remake" (remake.ts): each game declares it
// next to its pack code, and the shared remake code sends those lines to Fizzwick. Pure, so the
// rules files that declare it stay importable anywhere (the wizard server's checks included).

export interface PackLines<P> {
  /** What the lines are, for the prompt ("words to guess", "category: answer"). */
  what: string;
  /** The pack's items as lines, in the pack's order. */
  lines(pack: P): string[];
}
