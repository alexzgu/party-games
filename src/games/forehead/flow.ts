// Starting and leaving a round. `startRound` must run inside the Start tap: iOS only allows
// audio and the motion prompt from a user gesture.
import { unlockAudio } from '../../lib/sound';
import { blurActiveInput, go } from '../../lib/router.svelte';
import { recordPrefs } from '../../lib/prefLearn';
import { newRound } from './round';
import { prefs, setRound, type Input } from './state.svelte';
import { enterPlayMode, exitPlayMode, motion, startMotion, stopMotion } from './sensors.svelte';

/** Unlocks sound, fullscreen and motion from a gesture. */
export function wakeDevice(): void {
  if (!motion.live) void startMotion(); // first: the iOS/iPad prompt needs the untouched gesture
  unlockAudio();
  enterPlayMode();
}

export function startRound(deckIds: string[], seconds: number, input: Input, replace = false, showImages = prefs.showImages): void {
  blurActiveInput();
  // Motion first: the iOS/iPad prompt must be requested before fullscreen or anything else
  // touches the gesture. Restarted every round so the sign is re-learned while the player
  // looks at the screen.
  void startMotion(true);
  unlockAudio();
  enterPlayMode();
  recordPrefs('forehead', { seconds, input }, seconds > 0 ? { seconds: 'roundSecs' } : undefined);
  setRound(newRound(deckIds, seconds, input !== 'tap', input !== 'tilt', showImages));
  go('/forehead/play', replace);
}

/** Restore normal motion and rotation behavior when leaving the play screens. */
export function releaseDevice(): void {
  stopMotion();
  motion.live = false;
  exitPlayMode();
}
