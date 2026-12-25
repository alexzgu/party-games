import { load, save } from '../storage';

/** How well bots play in the games where it matters (*house*); remembered on the host's device for all of them. */
export type BotLevel = 'easy' | 'hard';

const KEY = 'bots:level';
const kept = $state<{ level: BotLevel }>({ level: load<string>(KEY, '') === 'easy' ? 'easy' : 'hard' });

export const botLevel = {
  get now(): BotLevel { return kept.level; },
  /** Counts at once, for the bots already seated too. */
  set(level: BotLevel): void { kept.level = level; save(KEY, level); },
};
