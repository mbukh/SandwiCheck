import { Hono } from 'hono';
import createHttpError from 'http-errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isAllowedOrigin, originCheck } from '../originCheckMiddleware.ts';

// vi.mock is hoisted above the import above, so originCheck picks up the stubbed logger.
vi.mock('#utils/logger.ts', () => ({ default: { warn: vi.fn() }, maskPath: (path: string) => path }));

/** Sends a request through originCheck and returns the status: 200 when it was let through. */
const send = async (method: string, headers: Record<string, string> = {}): Promise<number> => {
  const app = new Hono();
  app.onError((error, c) => c.text('', createHttpError.isHttpError(error) && error.status === 403 ? 403 : 500));
  app.use(originCheck);
  app.all('*', (c) => c.body(null));
  const reply = await app.request('/api/v1/sandwiches', { method, headers });
  return reply.status;
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isAllowedOrigin', () => {
  it('allows requests without an Origin header (mobile apps, curl, server-to-server)', () => {
    const noOrigin = undefined;
    expect(isAllowedOrigin(noOrigin)).toBe(true);
  });

  it('allows the configured CLIENT_URL origin', () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(isAllowedOrigin('https://sandwicheck.app')).toBe(true);
  });

  it('rejects a foreign origin', () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(isAllowedOrigin('https://evil.example')).toBe(false);
  });

  it('rejects the literal "null" origin (sandboxed iframes, redirects)', () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(isAllowedOrigin('null')).toBe(false);
  });

  it('allows localhost origins only when NODE_ENV is local', () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    vi.stubEnv('NODE_ENV', 'local');
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:5173')).toBe(true);

    vi.stubEnv('NODE_ENV', 'production');
    expect(isAllowedOrigin('http://localhost:5173')).toBe(false);
  });

  it('does not treat localhost-prefixed attacker domains as localhost', () => {
    vi.stubEnv('NODE_ENV', 'local');
    expect(isAllowedOrigin('http://localhost.evil.example')).toBe(false);
  });
});

describe('originCheck middleware', () => {
  it('ignores GET requests regardless of origin', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(await send('GET', { origin: 'https://evil.example' })).toBe(200);
  });

  it('ignores OPTIONS preflights', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(await send('OPTIONS', { origin: 'https://evil.example' })).toBe(200);
  });

  it('allows a POST without an Origin header (native mobile app / curl)', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(await send('POST')).toBe(200);
  });

  it('allows a POST from the configured client origin', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    expect(await send('POST', { origin: 'https://sandwicheck.app' })).toBe(200);
  });

  it('allows a browser-attested same-origin POST even when CLIENT_URL is misconfigured', async () => {
    vi.stubEnv('CLIENT_URL', 'https://wrong.example');
    const status = await send('POST', {
      origin: 'https://sandwicheck.app',
      'sec-fetch-site': 'same-origin',
    });
    expect(status).toBe(200);
  });

  it('blocks a cross-site POST with 403 (login CSRF / forged form post)', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    const status = await send('POST', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' });
    expect(status).toBe(403);
  });

  it('blocks cross-site PUT, PATCH, and DELETE too', async () => {
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      expect(await send(method, { origin: 'https://evil.example' })).toBe(403);
    }
  });

  it('does not let a forgeable Sec-Fetch-Site value from a cross-site page bypass the check', async () => {
    /*
     * Browsers own Sec-Fetch-Site (forbidden header) and never send 'same-origin'
     * for a cross-site request; only non-browser clients can spoof it, and those
     * carry no ambient cookie, so nothing is gained. Values a real cross-site
     * request can carry must still be blocked.
     */
    vi.stubEnv('CLIENT_URL', 'https://sandwicheck.app');
    for (const secFetchSite of ['cross-site', 'same-site', 'none']) {
      const status = await send('POST', { origin: 'https://evil.example', 'sec-fetch-site': secFetchSite });
      expect(status).toBe(403);
    }
  });
});
