import createHttpError from 'http-errors';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';
import { hashToken } from './hashAndTokens.ts';

/*
 * The limits per IP do not stop somebody with many of them, so these count per typed email, whether or not it has an
 * account.
 */

const count = async (limiter: RateLimiterMemory, email: string, message: string): Promise<void> => {
  try {
    await limiter.consume(hashToken(email));
  } catch (error) {
    if (!(error instanceof RateLimiterRes)) {
      throw error;
    }
    throw createHttpError.TooManyRequests(message);
  }
};

// "Forgot password" and a running session keep working when this limit is reached.
const wrongPasswords = new RateLimiterMemory({ points: 30, duration: 60 * 60 });

/** Counted before the check, so that many tries at once cannot slip through. */
export const countLoginAttempt = (email: string): Promise<void> =>
  count(
    wrongPasswords,
    email,
    'Too many wrong passwords for this email. Try again in an hour, or use "Forgot password?"',
  );

export const forgetLoginAttempts = async (email: string): Promise<void> => {
  await wrongPasswords.delete(hashToken(email));
};

// As long as a reset link works: whoever reaches the limit for these still has a working link in the mailbox.
const mailLimit = (): RateLimiterMemory =>
  new RateLimiterMemory({
    points: 3,
    duration: Number.parseInt(process.env.RESET_PASSWORD_EXPIRES_IN || '3600000', 10) / 1000,
  });
// Counted apart, so that nobody can use up the reset links of an address by moving their own account to it.
const mails = { reset: mailLimit(), addressChange: mailLimit() };

/** For mails that anybody can have sent to somebody else. */
export const countMail = (kind: keyof typeof mails, email: string): Promise<void> =>
  count(mails[kind], email, 'Too many emails were requested for this address. Use the newest one, or try again later.');
