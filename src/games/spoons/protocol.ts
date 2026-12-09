import { isCard } from '../../lib/cards/deck';

export type HostCmd = 'start' | 'pause' | 'skip' | 'rematch';
export type PassMsg = { t: 'pass'; deal: number; beat: number; card: string };
export type GrabMsg = { t: 'grab'; deal: number; open: boolean; dt?: number };
export type Move = PassMsg | GrabMsg;
export type ToHost = Move | { t: 'host'; cmd: HostCmd };

/** Cards are numeric in the deck kit and canonical decimal strings on the pass wire. */
export function readCard(raw: unknown): number | null {
  return typeof raw === 'string' && /^[0-9]{1,2}$/.test(raw) && isCard(Number(raw)) && String(Number(raw)) === raw
    ? Number(raw) : null;
}

const whole = (x: unknown, min: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= min;

export function readToHost(raw: unknown): ToHost | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const keys = Object.keys(m);
  if (m.t === 'host' && keys.every((k) => k === 't' || k === 'cmd')) {
    const cmd = m.cmd;
    if (cmd === 'start' || cmd === 'pause' || cmd === 'skip' || cmd === 'rematch') return { t: 'host', cmd };
  }
  if (m.t === 'pass' && keys.every((k) => k === 't' || k === 'deal' || k === 'beat' || k === 'card')
      && whole(m.deal, 1) && whole(m.beat, 0) && readCard(m.card) !== null) {
    return { t: 'pass', deal: m.deal, beat: m.beat, card: m.card as string };
  }
  if (m.t === 'grab' && keys.every((k) => k === 't' || k === 'deal' || k === 'open' || k === 'dt')
      && whole(m.deal, 1) && typeof m.open === 'boolean') {
    if (!Object.hasOwn(m, 'dt')) return { t: 'grab', deal: m.deal, open: m.open };
    if (typeof m.dt === 'number' && Number.isFinite(m.dt)) {
      return { t: 'grab', deal: m.deal, open: m.open, dt: Math.max(0, Math.min(7_000, m.dt)) };
    }
  }
  return null;
}
