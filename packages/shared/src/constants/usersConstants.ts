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

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
