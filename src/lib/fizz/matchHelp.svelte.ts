// Tiny reactive slot where a live game (loaded lazily) registers an optional
// mid-match Fizzwick coach. Zero runtime imports of game chunks or AI modules.
import type { GameId } from '../../app.config';

export interface MatchCoach {
  game: GameId;
  title?: string;
  chips: readonly { label: string; ask: string }[];
  answer: (q: string) => string | null;
  context?: () => string;
}

let current = $state<MatchCoach | null>(null);

export const matchCoach = {
  get current(): MatchCoach | null {
    return current;
  },
  register(coach: MatchCoach): () => void {
    current = coach;
    return () => {
      if (current === coach) current = null;
    };
  },
};
