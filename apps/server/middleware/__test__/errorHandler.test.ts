import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '#types/app.ts';
import logger from '#utils/logger.ts';
import errorHandler from '../errorHandler.ts';

// vi.mock is hoisted above the import above, so errorHandler picks up the stubbed logger.
vi.mock(import('#utils/logger.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  default: { error: vi.fn() } as never,
}));

interface ErrorPayload {
  success: boolean;
  error: { status?: number; message: string; code?: string | number };
}

const run = async (error: Error, path = '/api/v1/users/u1'): Promise<{ status: number; payload: ErrorPayload }> => {
  const app = new Hono<AppEnv>();
  app.onError(errorHandler);
  app.all('*', () => {
    throw error;
  });
  const res = await app.request(path);
  return { status: res.status, payload: (await res.json()) as ErrorPayload };
};

describe('errorHandler duplicate-key handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a static message and never reflects the duplicated value', async () => {
    const err = Object.assign(
      new Error(
        'E11000 duplicate key error collection: app.users index: email_1 dup key: { email: "victim@example.com" }',
      ),
      { code: 11_000 },
    );

    const { status, payload } = await run(err);

    expect(status).toBe(400);
    expect(payload.error.message).toBe('A record with these details already exists');
    expect(payload.error.message).not.toContain('victim@example.com');
  });
});

describe('errorHandler 5xx detail leak prevention', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns a generic message and omits the code on an unrecognized (500) error', async () => {
    const err = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:5432'), { code: 'ECONNREFUSED' });

    const { status, payload } = await run(err);

    expect(status).toBe(500);
    expect(payload.error.message).toBe('Internal Server Error');
    expect(payload.error.code).toBeUndefined();
  });

  it('keeps the message and structured code on a 4xx error', async () => {
    const err = Object.assign(new Error('Please confirm your email'), {
      status: 401,
      code: 'EMAIL_NOT_CONFIRMED',
    });

    const { status, payload } = await run(err);

    expect(status).toBe(401);
    expect(payload.error.message).toBe('Please confirm your email');
    expect(payload.error.code).toBe('EMAIL_NOT_CONFIRMED');
  });
});

describe('errorHandler log', () => {
  it('records the full error, but never the secret part of a mail link', async () => {
    vi.mocked(logger.error).mockClear();
    await run(new Error('late error'), '/api/v1/auth/confirm-email/secret-token');

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [, details] = vi.mocked(logger.error).mock.calls[0]!;
    expect(details).toMatchObject({
      status: 500,
      path: '/api/v1/auth/confirm-email/***',
      error: { message: 'late error' },
    });
  });
});
