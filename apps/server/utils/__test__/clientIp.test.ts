import { describe, expect, it } from 'vitest';
import { getRateLimitKey } from '../clientIp.ts';

describe('getRateLimitKey', () => {
  it.each([
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['2001:db8:1:1ff::1', '2001:db8:1:100'],
    ['2001:0db8:0001:0100:aaaa:bbbb:cccc:dddd', '2001:db8:1:100'],
    ['2001:db8::1', '2001:db8:0:0'],
    ['::1', '0:0:0:0'],
    ['fe80::1%eth0', 'fe80:0:0:0'],
    ['unknown', 'unknown'],
  ])('counts %s as %s', (ip, key) => {
    expect(getRateLimitKey(ip)).toBe(key);
  });

  it('keeps neighbours with another network apart', () => {
    expect(getRateLimitKey('2001:db8:1:200::1')).not.toBe(getRateLimitKey('2001:db8:1:100::1'));
  });
});
