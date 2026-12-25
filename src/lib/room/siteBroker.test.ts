// A self-hosted copy's own room server is its usual one; a device's typed backup still wins.
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('../../site.config', () => ({ SITE: { wizardServer: '', roomServer: 'wss://rooms.example.com:443/', iceServers: [] } }));
const store = new Map<string, unknown>();
vi.mock('../storage', () => ({
  load: (k: string, d: unknown) => store.get(k) ?? d,
  save: (k: string, v: unknown) => store.set(k, v),
  remove: (k: string) => store.delete(k),
}));
import { brokerSetting, currentBroker, setBroker } from './broker';

beforeEach(() => store.clear());

it('uses the site’s room server, and does not call it a backup', () => {
  expect(currentBroker()).toEqual({ host: 'rooms.example.com', port: 443, path: '/', secure: true });
  expect(brokerSetting()).toBe('');
});
it('a typed backup wins until the device switches back', () => {
  setBroker('wss://backup.example.com:9000');
  expect(currentBroker()?.host).toBe('backup.example.com');
  expect(brokerSetting()).toBe('wss://backup.example.com:9000');
  setBroker('cloud');
  expect(currentBroker()?.host).toBe('rooms.example.com');
});
