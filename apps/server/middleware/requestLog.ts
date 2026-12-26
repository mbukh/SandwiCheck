import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '#types/app.ts';
import { getClientIp } from '#utils/clientIp.ts';
import logger, { maskPath } from '#utils/logger.ts';

/** One log line per request, without the query string or any header: they may carry secrets. */
export const requestLog: MiddlewareHandler<AppEnv> = async (c, next) => {
  const start = performance.now();
  await next();
  logger.debug(`${c.req.method} ${maskPath(c.req.path)} ${c.res.status}`, {
    requestId: c.get('requestId'),
    ip: getClientIp(c),
    ms: Math.round(performance.now() - start),
  });
};
