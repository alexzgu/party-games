import { describe, expect, it } from 'vitest';
import { siteConfig } from './site.config';

describe('site config', () => {
  it('uses the published services when nothing is set', () => {
    const site = siteConfig({});
    expect(site.wizardServer).toMatch(/^https:\/\/[^/]+$/);
    expect(site.roomServer).toBe('');
    expect(JSON.stringify(site.iceServers)).not.toContain('turn.peerjs.com');
  });
  it('takes a self-hosted copy’s own services', () => {
    const ice = [{ urls: 'turn:relay.example.com:3478', username: 'u', credential: 'c' }];
    expect(siteConfig({ VITE_WIZARD_SERVER: ' https://w.example.com/ ', VITE_ROOM_SERVER: 'wss://rooms.example.com:443/', VITE_ICE_SERVERS: JSON.stringify(ice) }))
      .toEqual({ wizardServer: 'https://w.example.com', roomServer: 'wss://rooms.example.com:443/', iceServers: ice });
  });
  it('an empty wizard server turns the online wizard and Community off', () => {
    expect(siteConfig({ VITE_WIZARD_SERVER: '' }).wizardServer).toBe('');
  });
  it('names the variable when the room server is mistyped', () => {
    for (const bad of ['rooms.example.com', 'wss://rooms.example.com', 'https://rooms.example.com:443']) {
      expect(() => siteConfig({ VITE_ROOM_SERVER: bad })).toThrow(/VITE_ROOM_SERVER/);
    }
  });
  it('names the variable when the relay list is malformed', () => {
    for (const bad of ['nonsense', '{}', '[null]', '[{"url":"x"}]']) {
      expect(() => siteConfig({ VITE_ICE_SERVERS: bad })).toThrow(/VITE_ICE_SERVERS/);
    }
  });
});
