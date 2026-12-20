import * as v from 'valibot';
import { parentIdSchema } from '@/schemas/routeParams';
import { readJsonFromStorage } from '@/utils/storage-utils';

/*
 * Kept from signup until the invited child's first, consented login (signup no longer redeems invites).
 * localStorage because the confirmation link opens a new tab; the email ties it to the account that signed up.
 */
const PENDING_INVITE_KEY = 'pendingInvite';
// Matches the server's default invite lifetime (INVITE_TOKEN_EXPIRES_IN); the server stays authoritative.
const PENDING_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface PendingInvite {
  token: string;
  email: string;
  savedAt: number;
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export const savePendingInvite = (token: string, email: string): void => {
  const value: PendingInvite = { token, email: normalizeEmail(email), savedAt: Date.now() };
  globalThis.localStorage?.setItem(PENDING_INVITE_KEY, JSON.stringify(value));
};

export const clearPendingInvite = (): void => {
  globalThis.localStorage?.removeItem(PENDING_INVITE_KEY);
};

/** The stored invite, or null when absent, expired, missing its email or not a valid route param. */
export const readPendingInvite = (): PendingInvite | null => {
  const stored = readJsonFromStorage<Partial<PendingInvite>>(PENDING_INVITE_KEY);
  if (!stored) {
    return null;
  }

  const isFresh = typeof stored.savedAt === 'number' && Date.now() - stored.savedAt < PENDING_INVITE_TTL_MS;
  const hasEmail = typeof stored.email === 'string' && stored.email.length > 0;
  // Same check as the LOGIN_PARENT route, so a tampered value can't break that route's param parsing.
  if (!isFresh || !hasEmail || !v.is(parentIdSchema, { parentId: stored.token })) {
    clearPendingInvite();
    return null;
  }

  return stored as PendingInvite;
};

/** The stored invite token only when it was saved for this (just confirmed) address. */
export const pendingInviteTokenFor = (invite: PendingInvite | null, email?: string): string | null =>
  invite && email && normalizeEmail(email) === invite.email ? invite.token : null;
