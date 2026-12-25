import { describe, expect, it } from 'vitest';
import { deviceOf, isDeviceKind, kindOf, soundHint, vibrationHint } from './device';

describe('device', () => {
  it('tells iPhone, iPad (even posing as a Mac), Android and the rest apart', () => {
    expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari', 5)).toBe('iphone');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5)).toBe('ipad');
    expect(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0)).toBe('other');
    expect(deviceOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome Mobile', 5)).toBe('android');
    expect(deviceOf('Mozilla/5.0 (X11; Linux x86_64) Firefox', 0)).toBe('other');
  });

  it('tells phones, tablets, computers and TVs apart', () => {
    expect(kindOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile Safari', 5)).toBe('phone');
    expect(kindOf('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome Mobile Safari', 5)).toBe('phone');
    expect(kindOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 5)).toBe('tablet');
    expect(kindOf('Mozilla/5.0 (Linux; Android 15; SM-X910) Chrome Safari', 5)).toBe('tablet');
    expect(kindOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 0)).toBe('computer');
    expect(kindOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome', 10)).toBe('computer'); // a laptop with a touchscreen
    expect(kindOf('Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0) Safari', 0)).toBe('tv');
    expect(kindOf('Mozilla/5.0 (Linux; Android 12; BRAVIA 4K) Chrome', 0)).toBe('tv');
    expect(kindOf('Mozilla/5.0 (Web0S; Linux/SmartTV) Chrome', 0)).toBe('tv');
  });

  it('takes only the kinds it knows from another page', () => {
    expect(['phone', 'tv'].every(isDeviceKind)).toBe(true);
    expect([undefined, null, 'fridge', 1, {}].some(isDeviceKind)).toBe(false);
  });

  it('only mentions what applies to the device', () => {
    expect(soundHint('iphone')).toMatch(/silent switch/);
    expect(soundHint('android')).toBeUndefined();
    expect(vibrationHint('android')).not.toMatch(/iPhone/);
    expect(vibrationHint('iphone')).not.toMatch(/Android/);
  });
});
