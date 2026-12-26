import type { MiddlewareHandler } from 'hono';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import type { AppEnv } from '#types/app.ts';
import { getClientIp, getRateLimitKey } from '#utils/clientIp.ts';
import logger, { maskPath } from '#utils/logger.ts';

/*
 * Factory for per-IP rate limiters: one for the whole API and stricter ones on sensitive endpoints, to blunt
 * credential-stuffing / signup & email-flooding abuse. Limits are intentionally tolerant because a whole household
 * typically shares one public (NAT) IP. The counts live in memory (reset on restart) — acceptable for this
 * single-instance deploy.
 */
export const createRateLimit = (options: {
  windowMs: number;
  max: number;
  message: string;
}): MiddlewareHandler<AppEnv> => {
  const limiter = new RateLimiterMemory({ points: options.max, duration: options.windowMs / 1000 });

  return async (c, next) => {
    const ip = getClientIp(c);
    try {
      await limiter.consume(getRateLimitKey(ip));
    } catch (error) {
      if (!(error instanceof RateLimiterRes)) {
        throw error;
      }
      // Log rate limit violation (PII will be automatically masked)
      logger.warn('Rate limit exceeded', { requestId: c.get('requestId'), ip, path: maskPath(c.req.path) });
      c.header('Retry-After', String(Math.ceil(error.msBeforeNext / 1000)));
      return c.json({ success: false, error: { status: 429, message: options.message } }, 429);
    }
    return next();
  };
};
