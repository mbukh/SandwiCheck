/*
 * User domain value sets + derived types shared by client and server.
 *
 * Nobody is asked for a role: an account becomes `parent` with its first child, and `child` when it joins a family.
 */
export const ROLE = {
  user: 'user',
  child: 'child',
  parent: 'parent',
  admin: 'admin',
} as const;

export type Role = (typeof ROLE)[keyof typeof ROLE];

export const MAX_USER_NAME_LENGTH = 25;

/** How a login with Google ended: the value of `?google=` on the page of the site that it leads back to. */
export const GOOGLE_RESULT = {
  done: 'done',
  cancelled: 'cancelled',
  failed: 'failed',
  /** An account in use has this email, and only the link in our mail can confirm it. */
  unconfirmed: 'unconfirmed',
  /** The same, and the account belongs to a parent's family. */
  invited: 'invited',
  /** Google does not run this mailbox, so its word is not enough. */
  usePassword: 'use-password',
} as const;

export type GoogleResult = (typeof GOOGLE_RESULT)[keyof typeof GOOGLE_RESULT];

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
