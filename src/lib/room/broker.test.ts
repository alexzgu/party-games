// The backup broker's address: an https page must use wss://, an http page (local dev) may use ws://.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SITE } from '../../site.config';
import { TURN_CACHE_TTL_MS, clearTurnCache } from './directory';
import {
  TURN_WAIT_MS,
  awaitTurnServers,
  iceServers,
  isLocalBroker,
  parseBroker,
  patchPeerIce,
  peerOptions,
  resolvePeerOptions,
  setBroker,
  shouldWaitForTurn,
  warmTurnServers,
} from './broker';

function fakeLocalStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

afterEach(() => {
  clearTurnCache();
  vi.useRealTimers();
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

  it('isLocalBroker detects local/LAN hostnames and rejects public ones', () => {
    vi.stubGlobal('localStorage', fakeLocalStorage());
    vi.stubGlobal('location', { protocol: 'http:' });

    setBroker('cloud');
    expect(isLocalBroker()).toBe(false);

    for (const addr of [
      'localhost:9000',
      'LOCALHOST:9000',
      'localhost.:9000',
      '[::1]:9000',
      '[::ffff:127.0.0.1]:9000',
      '[::ffff:127.4.5.6]:9000',
      '0.0.0.0:9000',
      'laptop.local:9000',
      'laptop.local.:9000',
      '127.0.0.1:9000',
      '127.4.5.6:9000',
      '10.0.0.1:9000',
      '192.168.1.5:9000',
      '172.16.0.1:9000',
      '172.31.255.255:9000',
    ]) {
      expect(setBroker(addr), addr).toBe(true);
      expect(isLocalBroker(), addr).toBe(true);
    }

    for (const addr of [
      '172.15.0.1:9000',
      '172.32.0.1:9000',
      '192.169.1.1:9000',
      '[::ffff:8.8.8.8]:9000',
      '[::ffff:127.999.0.1]:9000',
      '0.peerjs.com:443',
      'example.com:9000',
      'local:9000',
    ]) {
      expect(setBroker(addr), addr).toBe(true);
      expect(isLocalBroker(), addr).toBe(false);
    }
  });

  it('shouldWaitForTurn and warmTurnServers skip fetch on local broker', () => {
    vi.stubGlobal('localStorage', fakeLocalStorage());
    vi.stubGlobal('location', { protocol: 'http:' });
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    // No window -> false
    expect(shouldWaitForTurn()).toBe(false);

    // Browser with cloud broker -> true
    vi.stubGlobal('window', {});
    setBroker('cloud');
    expect(shouldWaitForTurn()).toBe(true);

    // Local broker -> false and warmTurnServers does not fetch
    setBroker('127.0.0.1:9000');
    expect(shouldWaitForTurn()).toBe(false);
    warmTurnServers(vi.fn());
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('awaitTurnServers resolves fast, falls back at timeout without rejecting, and resolves instantly when cached', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', fakeLocalStorage());
    vi.stubGlobal('window', {});
    setBroker('cloud');

    // 1. Fast resolve
    const turn: RTCIceServer = { urls: ['turn:turn.example.com:3478'], username: 'u', credential: 'p' };
    let resolveFast!: (r: Response) => void;
    const fastFetch = vi.fn(() => new Promise<Response>((r) => { resolveFast = r; }));
    vi.stubGlobal('fetch', fastFetch);

    let done = false;
    const p1 = awaitTurnServers().then(() => { done = true; });
    expect(done).toBe(false);
    resolveFast(Response.json({ iceServers: [turn] }));
    await p1;
    expect(done).toBe(true);
    expect(shouldWaitForTurn()).toBe(false);

    // 2. Cached instant resolve (no additional fetch)
    await awaitTurnServers();
    expect(fastFetch).toHaveBeenCalledTimes(1);

    // 3. Slow fetch times out at TURN_WAIT_MS without rejecting, and late arrival still caches
    clearTurnCache();
    let resolveSlow!: (r: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { resolveSlow = r; })));
    let timedOut = false;
    const p2 = awaitTurnServers().then(() => { timedOut = true; });
    await vi.advanceTimersByTimeAsync(TURN_WAIT_MS - 1);
    expect(timedOut).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p2;
    expect(timedOut).toBe(true);

    resolveSlow(Response.json({ iceServers: [turn] }));
    await vi.advanceTimersByTimeAsync(0);
    expect(iceServers()).toContainEqual(turn);

    // 4. Rejecting fetch resolves cleanly without rejecting
    clearTurnCache();
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('offline'))));
    await expect(awaitTurnServers()).resolves.toBeUndefined();
  });

  it('treats a fresh empty /ice response as cached until clearTurnCache or TTL expiry', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', fakeLocalStorage());
    vi.stubGlobal('window', {});
    setBroker('cloud');

    const fetchSpy = vi.fn(async () => Response.json({ iceServers: [] }));
    vi.stubGlobal('fetch', fetchSpy);

    expect(shouldWaitForTurn()).toBe(true);
    await awaitTurnServers();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(shouldWaitForTurn()).toBe(false);

    // Subsequent awaitTurnServers resolves immediately without re-fetching.
    await awaitTurnServers();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // After TTL expiry, shouldWaitForTurn turns true again and re-fetches.
    await vi.advanceTimersByTimeAsync(TURN_CACHE_TTL_MS);
    expect(shouldWaitForTurn()).toBe(true);
    await awaitTurnServers();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(shouldWaitForTurn()).toBe(false);

    // clearTurnCache resets it immediately.
    clearTurnCache();
    expect(shouldWaitForTurn()).toBe(true);
    await awaitTurnServers();
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });
});
