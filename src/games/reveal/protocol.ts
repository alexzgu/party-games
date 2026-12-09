import { INKS, readDrawing, type Drawing } from '../../lib/ink';
import { GUESS_MAX } from './state';

const HOST_CMDS = ['start', 'pause', 'skip', 'rematch'] as const;
export type HostCmd = typeof HOST_CMDS[number];
export type ToHost =
  | { t: 'guess'; text: string; round?: number }
  | { t: 'draw'; drawing: Drawing }
  | { t: 'host'; cmd: HostCmd };

const whole = (x: unknown, min: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min;

/** Validates data only. The caller must authorize the sender of host commands. */
export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  if (m.t === 'guess' && typeof m.text === 'string' && m.text.length <= GUESS_MAX && m.text.trim()) {
    if (m.round !== undefined && !whole(m.round, 1)) return null;
    return m.round !== undefined ? { t: 'guess', text: m.text.trim(), round: m.round } : { t: 'guess', text: m.text.trim() };
  }
  if (m.t === 'draw') {
    const drawing = readDrawing(m.drawing, INKS.length);
    return drawing?.length ? { t: 'draw', drawing } : null;
  }
  const cmd = HOST_CMDS.find((cmd) => cmd === m.cmd);
  return m.t === 'host' && cmd ? { t: 'host', cmd } : null;
}
