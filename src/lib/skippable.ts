/** Only timed CSS animations may consume a tap. Scroll effects such as
 * the pinned header can stay "running" at zero progress indefinitely. */
export function skippable(a: Animation): boolean {
  return 'animationName' in a && a.timeline === document.timeline &&
    a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity;
}
