// Where this copy of the app finds its online services: the one place to change them. A copy
// hosted by someone else sets the VITE_ variables when it builds (README.md, "Host your own
// copy") and edits no code. Everything here ships to the browser, so never put a secret in it.
type Vars = Record<string, unknown>;

export interface SiteConfig {
  /** The wizard server (magic words and the Community library), no trailing slash. '' turns both off. */
  wizardServer: string;
  /** The service that introduces phones to the host, "wss://host:port/path". '' is PeerJS's free cloud. */
  roomServer: string;
  /** What phones use to find a direct path to the host (STUN), and to relay when there is none (TURN). */
  iceServers: RTCIceServer[];
}

const WIZARD_SERVER = 'https://jerkbox-wizard.jerkbox.workers.dev';
// STUN only. PeerJS's built-in list also names two turn.peerjs.com relays that are no longer in DNS.
const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

const text = (x: unknown, fallback: string): string => (typeof x === 'string' ? x.trim() : fallback);

/** A bad list stops the app at once, naming the variable, rather than failing quietly in someone's room. */
function iceServers(x: unknown): RTCIceServer[] {
  const raw = text(x, '');
  if (!raw) return ICE_SERVERS;
  let list: unknown;
  try { list = JSON.parse(raw); } catch { /* answered below */ }
  const ok = Array.isArray(list) && list.every((s) => s && (typeof s.urls === 'string' || Array.isArray(s.urls)));
  if (!ok) throw new Error('VITE_ICE_SERVERS must be a JSON list like [{"urls":"stun:example.com:3478"}]');
  return list as RTCIceServer[];
}

/** The same rule: a mistyped address must not quietly send rooms to the public service. */
function roomServer(x: unknown): string {
  const raw = text(x, '');
  if (raw && !/^wss?:\/\/[^\s/?#]+:\d{1,5}(\/[^\s?#]*)?$/i.test(raw)) throw new Error('VITE_ROOM_SERVER must look like wss://rooms.example.com:443/');
  return raw;
}

export const siteConfig = (vars: Vars): SiteConfig => ({
  wizardServer: text(vars.VITE_WIZARD_SERVER, WIZARD_SERVER).replace(/\/+$/, ''),
  roomServer: roomServer(vars.VITE_ROOM_SERVER),
  iceServers: iceServers(vars.VITE_ICE_SERVERS),
});

export const SITE = siteConfig(import.meta.env);
