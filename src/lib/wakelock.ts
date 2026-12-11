// Keeps the screen on during play. Re-acquired when the page becomes visible again,
// since browsers drop the lock whenever the tab is hidden, and on the next tap or key press
// after a request failed (some browsers refuse one made without a recent user gesture).
//
// Each hold keeps the screen awake until its owner releases it.
let sentinel: WakeLockSentinel | null = null;
let pending: Promise<void> | null = null;
let retryAfterPending = false;
let switchOn = false;
const holds = new Set<symbol>();
let retryArmed = false;

const RETRY_EVENTS = ['pointerdown', 'keydown'] as const;

const wanted = () => switchOn || holds.size > 0;
const hasDocument = () => typeof document !== 'undefined';

function onGesture(): void {
  disarmRetry();
  if (wanted()) acquire();
}

/** After a failed request (or a lock the system took back while visible): try again on the next gesture. */
function armRetry(): void {
  if (retryArmed || !hasDocument()) return;
  retryArmed = true;
  for (const e of RETRY_EVENTS) document.addEventListener(e, onGesture, { capture: true, passive: true });
}

function disarmRetry(): void {
  if (!retryArmed) return;
  retryArmed = false;
  for (const e of RETRY_EVENTS) document.removeEventListener(e, onGesture, { capture: true });
}

function acquire(): void {
  if (pending || (sentinel && !sentinel.released) || !hasDocument() || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
  if (document.visibilityState !== 'visible') return; // visibilitychange asks again
  const request = navigator.wakeLock
    .request('screen')
    .then((lock) => {
      if (!wanted() || document.visibilityState !== 'visible' || lock.released) {
        void lock.release().catch(() => {});
        if (wanted() && document.visibilityState === 'visible') armRetry();
        return;
      }
      sentinel = lock;
      disarmRetry();
      lock.addEventListener('release', () => {
        if (sentinel !== lock) return;
        sentinel = null;
        // Taken back while still on screen (e.g. battery saver): the next tap asks again.
        if (wanted() && document.visibilityState === 'visible') armRetry();
      });
    })
    .catch(() => {
      // Denied or failed for now: the next tap or key press tries again.
      if (wanted()) armRetry();
    })
    .finally(() => {
      if (pending === request) pending = null;
      const retry = retryAfterPending;
      retryAfterPending = false;
      if (retry && wanted() && document.visibilityState === 'visible') acquire();
    });
  pending = request;
}

function release(): void {
  disarmRetry();
  const lock = sentinel;
  sentinel = null;
  if (lock) void lock.release().catch(() => {});
}

/** Brings the lock in line with what is wanted now. */
function sync(): void {
  if (wanted()) acquire();
  else release();
}

if (hasDocument()) {
  document.addEventListener('visibilitychange', () => {
    if (!wanted() || document.visibilityState !== 'visible') return;
    if (pending) retryAfterPending = true;
    else acquire();
  });
}

/** @deprecated Use holdAwake(). Retained for the shared-switch tests. */
export function keepAwake(on: boolean): void {
  switchOn = on;
  sync();
}

/** Keeps the screen awake until the returned function is called; calling it again does nothing. */
export function holdAwake(): () => void {
  const token = Symbol('wakelock');
  holds.add(token);
  sync();
  return () => {
    if (!holds.delete(token)) return;
    sync();
  };
}
