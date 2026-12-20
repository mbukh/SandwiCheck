import * as v from 'valibot';
import { parentIdSchema } from '@/schemas/routeParams';
import { readJsonFromStorage } from '@/utils/storage-utils';

/*
 * Signup no longer redeems a parent invite (it proves no control of the email). The invite token is
 * kept in this browser from signup until the invited child's first login, where it is redeemed only
 * with explicit consent. localStorage (not sessionStorage) because the confirmation link opens a new tab.
 */
const PENDING_INVITE_KEY = 'pendingInvite';
// Matches the server's default invite lifetime (INVITE_TOKEN_EXPIRES_IN); the server stays authoritative.
const PENDING_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface PendingInvite {
  token: string;
  savedAt: number;
}

export const savePendingInvite = (token: string): void => {
  const value: PendingInvite = { token, savedAt: Date.now() };
  globalThis.localStorage?.setItem(PENDING_INVITE_KEY, JSON.stringify(value));
};

export const clearPendingInvite = (): void => {
  globalThis.localStorage?.removeItem(PENDING_INVITE_KEY);
};

/** The stored invite token, or null when absent, expired or not a valid route param. */
export const readPendingInvite = (): string | null => {
  const stored = readJsonFromStorage<Partial<PendingInvite>>(PENDING_INVITE_KEY);
  if (!stored) {
    return null;
  }

  const isFresh = typeof stored.savedAt === 'number' && Date.now() - stored.savedAt < PENDING_INVITE_TTL_MS;
  // Same check as the LOGIN_PARENT route, so a tampered value can't break that route's param parsing.
  if (!isFresh || !v.is(parentIdSchema, { parentId: stored.token })) {
    clearPendingInvite();
    return null;
  }

  return stored.token as string;
};
