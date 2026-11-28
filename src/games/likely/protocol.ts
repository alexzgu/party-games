// The one message a phone sends the host: a tap on a player. `at` ties it to the phase it was
// meant for and `n` names the prompt, so a tap that arrives late counts for nothing.
export type ToHost = { t: 'vote'; at: number; n: number; to: string };

const whole = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 1;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.t !== 'vote' || !whole(m.at) || !whole(m.n) || typeof m.to !== 'string' || !m.to || m.to.length > 64) return null;
  return { t: 'vote', at: m.at, n: m.n, to: m.to };
}
