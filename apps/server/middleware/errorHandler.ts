import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { ApiErrorResponse } from '@sandwicheck/shared';
import type { Context } from 'hono';
import createHttpError from 'http-errors';
import type { AppEnv } from '#types/app.ts';
import logger, { maskPath } from '#utils/logger.ts';

interface AppError extends Error {
  status?: number;
  code?: string | number;
  value?: unknown;
  errors?: Record<string, { properties?: { message?: string } }>;
  cooldownRemainingMs?: number;
}

/** Log an error with its request. The logger masks personal data. */
export const logError = (err: AppError, c: Context<AppEnv>): void => {
  logger.error('Request error', {
    requestId: c.get('requestId'),
    userId: c.get('actor')?.user._id.toString(),
    path: maskPath(c.req.path),
    method: c.req.method,
    status: err.status || 500,
    error: {
      name: err.name,
      message: err.message,
      code: err.code,
      stack: err.stack,
    },
  });
};

/** What the person who asked may know about an error. */
export const toPublicError = (err: AppError): ApiErrorResponse['error'] => {
  let error: AppError = { ...err, message: err.message, status: err.status };

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    const message = `Resource not found with id ending ...${String(err.value).slice(-6)} not found`;
    error = createHttpError.NotFound(message);
  }
  /*
   * Mongoose duplicate key — never reflect the offending field/value back to the client. The old
   * `Duplicate data {email: ...}` message was an enumeration oracle: any authenticated user could
   * probe arbitrary emails via a profile update. The duplicated value is still captured in the
   * log for debugging.
   */
  if (err.code === 11_000) {
    error = createHttpError.BadRequest('A record with these details already exists');
  }
  // It was deleted or changed in the meantime (see also the save hook of UserModel)
  if (err.name === 'DocumentNotFoundError' || err.name === 'VersionError') {
    error = createHttpError.Conflict('This has just been changed. Please try again');
  }
  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const message = Object.values(error.errors ?? {})
      .map((val) => val.properties?.message)
      .join('; ');
    error = createHttpError.BadRequest(message);
  }

  /*
   * Never return the internal message/code on a server error (5xx): unrecognized errors fall
   * through here carrying their raw err.message/err.code, which would leak implementation details.
   * The full detail is already captured in the log. 4xx responses keep their
   * message and structured code (e.g. emailNotConfirmed) — the client keys UX on those.
   */
  const isServerError = (error.status || 500) >= 500;

  return {
    status: error.status,
    message: isServerError ? 'Internal Server Error' : error.message || 'Server Error',
    // Cooldown time if present (for email resend cooldown)
    ...(error.cooldownRemainingMs !== undefined && { cooldownRemainingMs: error.cooldownRemainingMs }),
    // 4xx only — never expose an internal code on a 5xx
    ...(!isServerError && error.code !== undefined && { code: error.code }),
  };
};

const errorHandler = (err: AppError, c: Context<AppEnv>): Response => {
  logError(err, c);
  const error = toPublicError(err);
  return c.json({ success: false, error }, (error.status || 500) as ContentfulStatusCode);
};

export default errorHandler;
