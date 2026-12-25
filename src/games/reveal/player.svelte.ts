import type { Drawing } from '../../lib/ink';
import { LatestMove } from '../../lib/room/latest';
import { PhoneLink } from '../../lib/room/phone-link.svelte';
import { readShown, type Shown } from './picture';
import type { HostCmd, ToHost } from './protocol';
import type { PhoneView } from './view';

type Move = Exclude<ToHost, { t: 'host' }>;
type Tracked = { at: number; msg: Move };
const moves = new LatestMove<Tracked>(['draw', 'reveal']);
let latest: Tracked | null = null;

/** The host turned down this phone's last move (counted, so each one is noticed). */
class Refusals { count = $state(0); }
export const refusals = new Refusals();

/** The picture as the host last sent it: only what the room may see so far. */
class Picture { now = $state.raw<Shown | null>(null); }
export const picture = new Picture();

export const phone = new PhoneLink<ToHost, PhoneView>('reveal', {
  keep: (m, v) => {
    if (!latest || m !== latest.msg || !moves.keep(latest, v)) return false;
    if (m.t === 'draw' && (v.phase !== 'draw' || !v.drawPrompt)) return false;
    if (m.t === 'guess' && (v.phase !== 'reveal' || v.you.solved || v.you.isAuthor || (m.round !== undefined && m.round !== v.round))) return false;
    return true;
  },
  other: (m) => {
    const shown = readShown(m);
    if (shown) { picture.now = shown; return; }
    if (m.t !== 'refused') return;
    moves.drop();
    latest = null;
    refusals.count++;
  },
});

export function sendGuess(text: string, round?: number): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const r = round ?? phone.view?.round;
  const msg: Move = typeof r === 'number' && Number.isSafeInteger(r) && r >= 1
    ? { t: 'guess', text: trimmed, round: r }
    : { t: 'guess', text: trimmed };
  latest = moves.set({ at: phone.view?.at ?? 0, msg });
  phone.send(msg);
}

export function sendDraw(drawing: Drawing): void {
  if (!drawing.length) return;
  const msg: Move = { t: 'draw', drawing };
  latest = moves.set({ at: phone.view?.at ?? 0, msg });
  phone.send(msg);
}

export const hostCmd = (cmd: HostCmd) => phone.send({ t: 'host', cmd });
