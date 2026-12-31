// The backup broker's address: an https page must use wss://, an http page (local dev) may use ws://.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE } from '../../site.config';
import { clearTurnCache } from './directory';
import { iceServers, parseBroker, patchPeerIce, peerOptions, resolvePeerOptions, warmTurnServers } from './broker';

afterEach(() => {
  clearTurnCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('backup broker address', () => {
  it('on an https page is always secure, scheme or not', () => {
    expect(parseBroker('quick-name.trycloudflare.com:443', true)).toEqual({ host: 'quick-name.trycloudflare.com', port: 443, path: '/', secure: true });
    expect(parseBroker('192.168.1.20:9000', true)!.secure).toBe(true);
    expect(parseBroker('ws://192.168.1.20:9000/myapp', true)).toEqual({ host: '192.168.1.20', port: 9000, path: '/myapp', secure: true });
    expect(parseBroker('wss://peer.example.com:9000', true)!.secure).toBe(true);
  });
  it('on an http page keeps ws:// and is secure only for wss:// or port 443', () => {
    expect(parseBroker('localhost:9000', false)).toEqual({ host: 'localhost', port: 9000, path: '/', secure: false });
    expect(parseBroker('ws://localhost:9000', false)!.secure).toBe(false);
    expect(parseBroker('wss://localhost:9000', false)!.secure).toBe(true);
    expect(parseBroker('peer.example.com:443', false)!.secure).toBe(true);
  });
  it("reads the page's own scheme by default", () => {
    vi.stubGlobal('location', { protocol: 'https:' });
    expect(parseBroker('192.168.1.20:9000')!.secure).toBe(true);
    vi.stubGlobal('location', { protocol: 'http:' });
    expect(parseBroker('192.168.1.20:9000')!.secure).toBe(false);
  });
  it('still refuses what is not an address', () => {
    expect(parseBroker('nonsense', true)).toBeNull();
    expect(parseBroker('host:70000', true)).toBeNull();
  });
});

describe('peerOptions with optional TURN relay', () => {
  it('merges fetched TURN servers alongside SITE.iceServers without changing broker behavior when empty', async () => {
    expect(peerOptions()).toBeNull();

    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ iceServers: [turn] })));

    const resolved = await resolvePeerOptions();
    expect(resolved).toEqual({ config: { iceServers: [...SITE.iceServers, turn] } });
    expect(peerOptions()).toEqual({ config: { iceServers: [...SITE.iceServers, turn] } });
  });

  it('patchPeerIce updates a live peer config with TURN servers and warmTurnServers notifies once resolved', async () => {
    const turn: RTCIceServer = { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'p' };
    let resolveFetch!: (r: Response) => void;
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveFetch = r; })));

    const livePeer = {
      destroyed: false,
      options: { config: { iceServers: SITE.iceServers, iceCandidatePoolSize: 2 } as RTCConfiguration },
    };
    const deadPeer = { destroyed: true, options: { config: { iceServers: SITE.iceServers } } };

    // Before TURN resolves, nothing is patched.
    expect(patchPeerIce(livePeer)).toBe(false);

    const ready = vi.fn(() => { patchPeerIce(livePeer); patchPeerIce(deadPeer); });
    warmTurnServers(ready);
    expect(ready).not.toHaveBeenCalled();

    resolveFetch(Response.json({ iceServers: [turn] }));
    await vi.waitFor(() => expect(ready).toHaveBeenCalledTimes(1));

    expect(livePeer.options.config).toEqual({
      iceCandidatePoolSize: 2,
      iceServers: iceServers(),
    });
    expect(livePeer.options.config.iceServers).toContainEqual(turn);
    expect(deadPeer.options.config.iceServers).toEqual(SITE.iceServers);
  });
});
