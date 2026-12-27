import * as crypto from 'node:crypto';

export const generateResetPasswordToken = (): string => {
  return crypto.randomBytes(20).toString('hex');
};

/** What the session cookie holds: 256 random bits. */
export const generateSessionId = (): string => crypto.randomBytes(32).toString('base64url');

/*
 * Hash a high-entropy random token (session / reset-password / email-confirmation /
 * parent invite) for storage. The raw token is emailed/linked or in a cookie; only this digest is stored,
 * so a DB leak never exposes a usable token. A 160-bit `randomBytes` token needs no
 * per-token salt (salting defends low-entropy passwords against rainbow tables —
 * Argon2 already does that for our passwords); plain SHA-256 is the standard here.
 *
 * TOKEN_HASH_PEPPER is an OPTIONAL, server-side global pepper for defense-in-depth:
 * a DB leak alone can't be matched against tokens without it. Unset → empty pepper →
 * a no-op, so local dev / CI need no config; set a value in production to enable it.
 * Changing the pepper invalidates any unredeemed tokens and logs everybody out
 * (acceptable — users just request a new one, or log in again).
 */
export const hashToken = (token: string): string => {
  const pepper = process.env.TOKEN_HASH_PEPPER ?? '';
  return crypto.createHash('sha256').update(`${pepper}${token}`).digest('hex');
};
