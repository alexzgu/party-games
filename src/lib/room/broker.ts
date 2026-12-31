// Which matchmaking service ("broker") phones use to find the host. Default: this site's own
// (site.config.ts), else PeerJS's free cloud broker. A `?peer=host:port` in the address (or `wss://host:port/path`) switches this
// device to another one; `?peer=cloud` switches back. The choice is remembered on the device and
// carried in the join link and QR code. An https page (the published site) can only reach a
// broker over wss://, so there it always connects securely, e.g. to a laptop's `npx peer --port
// 9000` behind a quick tunnel (`cloudflared tunnel --url http://localhost:9000`, then
// `?peer=<name>.trycloudflare.com:443`). Plain ws:// is for an http page only (local dev).
import { load, remove, save } from '../storage';
import { SITE } from '../../site.config';
import { cachedTurnServers, fetchTurnServers } from './directory';

export interface BrokerAddress { host: string; port: number; path: string; secure: boolean }
export type Broker = BrokerAddress | (Partial<BrokerAddress> & { config?: { iceServers: RTCIceServer[] } });

// Stored under Snark Tank's old key so a choice made before the other own-phones games carries over.
const KEY = 'snark:broker';

const httpsPage = () => typeof location !== 'undefined' && location.protocol === 'https:';

/**
 * Reads "host:port", "host:port/path" or "ws(s)://host:port/path"; null when it is not one.
 * On an https page it is always secure (a browser blocks ws:// there); on an http page a
 * scheme-less one is secure only on port 443.
 */
export function parseBroker(raw: string, pageIsHttps = httpsPage()): BrokerAddress | null {
  const m = /^(?:(wss?|https?):\/\/)?([a-z0-9.-]+|\[[0-9a-f:]+\]):(\d{1,5})(\/[^\s?#]*)?$/i.exec(raw.trim());
  if (!m) return null;
  const port = Number(m[3]);
  if (port < 1 || port > 65535) return null;
  const scheme = m[1]?.toLowerCase();
  const secure = pageIsHttps || (scheme ? scheme === 'wss' || scheme === 'https' : port === 443);
  return { host: m[2], port, path: m[4] || '/', secure };
}

/** The backup broker chosen on this device, if any. */
const chosen = (): BrokerAddress | null => parseBroker(load<string>(KEY, ''));

/** The broker this device uses: its own choice, else the site's; null means PeerJS's cloud broker. */
export function currentBroker(): BrokerAddress | null {
  return chosen() ?? parseBroker(SITE.roomServer);
}

/** Merged ICE servers: site STUN/TURN defaults plus any cached ephemeral TURN relay servers. */
export function iceServers(): RTCIceServer[] {
  const turn = cachedTurnServers();
  return turn.length ? [...SITE.iceServers, ...turn] : SITE.iceServers;
}

/**
 * PeerJS options for `makePeer`: includes the active broker and merges cached ephemeral TURN
 * servers into `config.iceServers` alongside `SITE.iceServers`.
 */
export function peerOptions(): Broker | null {
  const broker = currentBroker();
  const turn = cachedTurnServers();
  if (!turn.length) return broker;
  return { ...(broker ?? {}), config: { iceServers: [...SITE.iceServers, ...turn] } };
}

/** Fetches (or reuses cached) TURN relay servers and returns the merged PeerJS options. */
export async function resolvePeerOptions(): Promise<Broker | null> {
  await fetchTurnServers();
  return peerOptions();
}

/** Minimal Peer shape whose ICE configuration can be updated once TURN credentials resolve. */
export interface IceConfigurablePeer {
  destroyed?: boolean;
  options?: { config?: RTCConfiguration };
}

/**
 * Updates an active PeerJS instance's `options.config.iceServers` with `iceServers()` once TURN
 * servers are cached and the peer is still alive. Returns true when updated.
 */
export function patchPeerIce(peer: IceConfigurablePeer | null | undefined): boolean {
  if (!peer || peer.destroyed || !peer.options) return false;
  const turn = cachedTurnServers();
  if (!turn.length) return false;
  peer.options.config = { ...(peer.options.config ?? {}), iceServers: iceServers() };
  return true;
}

/**
 * Non-blocking warm-up of ephemeral TURN relay credentials in browser sessions.
 * When `onReady` is supplied and non-empty TURN servers resolve, invokes `onReady()` so an active
 * Peer can patch its `options.config.iceServers` for subsequent WebRTC connections.
 */
export function warmTurnServers(onReady?: () => void): void {
  if (typeof window === 'undefined') return;
  void fetchTurnServers().then((servers) => {
    if (servers.length) onReady?.();
  });
}

/** The device's own choice as typed, for links and the connection popup ('' for the site's usual one). */
export const brokerSetting = (): string => (chosen() ? load<string>(KEY, '') : '');

/** Saves a setting typed by hand or found in the address. Returns false when it is not valid. */
export function setBroker(raw: string): boolean {
  const t = raw.trim();
  if (!t || /^(cloud|default)$/i.test(t)) { remove(KEY); return true; }
  if (!parseBroker(t)) return false;
  save(KEY, t);
  return true;
}

/** Picks up `?peer=` from the real query string or the hash route's. */
export function brokerFromAddress(hashParams: URLSearchParams): void {
  const raw = hashParams.get('peer') ?? new URLSearchParams(location.search).get('peer');
  if (raw !== null) setBroker(raw);
}

export const brokerLabel = (): string => {
  const b = currentBroker();
  return b ? `${b.host}:${b.port}` : 'PeerJS cloud';
};
