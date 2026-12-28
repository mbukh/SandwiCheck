import { isIP, isIPv6 } from 'node:net';
import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import type { AppEnv, RequestMeta } from '#types/app.ts';

/**
 * The address of the client. The app runs behind a single nginx proxy, which adds the address it saw as the last
 * entry of X-Forwarded-For. Everything before it is typed by the client, so never use another entry: it would let
 * anyone dodge the request limits. Count further from the end if more proxies are added.
 */
export const getClientIp = (c: Context): string => {
  const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() ?? '';
  return isIP(forwarded) ? forwarded : (getConnInfo(c).remote.address ?? 'unknown');
};

/** One home owns a whole block of IPv6 addresses, so they count as one: the first 56 bits. */
export const getRateLimitKey = (ip: string): string => {
  const address = ip.replace(/^::ffff:(?=\d+\.)/i, '');
  if (!isIPv6(address)) {
    return address;
  }
  // The URL parser writes every IPv6 address in the same short form.
  const [head = '', tail] = new URL(`http://[${address.replace(/%.*$/, '')}]`).hostname.slice(1, -1).split('::');
  const start = head.split(':').filter(Boolean);
  const end = tail?.split(':').filter(Boolean) ?? [];
  const groups = [...start, ...Array.from({ length: 8 - start.length - end.length }, () => '0'), ...end];
  const lastGroup = (Number.parseInt(groups[3]!, 16) & 0xff_00).toString(16);
  return [...groups.slice(0, 3), lastGroup].join(':');
};

export const getRequestMeta = (c: Context<AppEnv>): RequestMeta => ({
  requestId: c.get('requestId'),
  ip: getClientIp(c),
});
