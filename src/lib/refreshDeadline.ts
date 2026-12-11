/** Bound work even when a browser API ignores cancellation or never settles. */
export async function withRefreshDeadline<T>(
  ms: number,
  work: (signal: AbortSignal, check: () => void) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const expires = Date.now() + ms;
  const error = new Error('The app refresh timed out');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(error), ms);
  });
  function check() {
    if (controller.signal.aborted || Date.now() >= expires) throw error;
  }
  try {
    return await Promise.race([timeout, work(controller.signal, check)]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
