import { createHash, randomBytes } from 'node:crypto';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { GOOGLE_RESULT, type GoogleLoginDto, googleLoginSchema, type GoogleResult } from '@sandwicheck/shared';
import type { Context } from 'hono';
import createHttpError from 'http-errors';
import * as v from 'valibot';
import type { AppEnv } from '#types/app.ts';
import { getRequestMeta } from '#utils/clientIp.ts';
import { getCookieName, isSecure } from '#utils/cookies.ts';
import { getGooglePerson, getGoogleSettings, getGoogleUrl } from '#utils/google.ts';
import logger from '#utils/logger.ts';
import { startSession } from '#utils/sessions.ts';
import { loginWithGoogle } from './googleAccountController.ts';

const MAX_AGE_SECONDS = 10 * 60;
const MAX_RETURN_TO_LENGTH = 500;

/** What this browser has to bring back from Google. It proves that the login was started here. */
const pendingSchema = v.object({
  ...googleLoginSchema.entries,
  state: v.string(),
  nonce: v.string(),
  verifier: v.string(),
});

// Lax, because the browser comes back from another website.
const getOptions = () => ({ httpOnly: true, path: '/', sameSite: 'Lax', secure: isSecure() }) as const;

const makeSecret = (): string => randomBytes(32).toString('base64url');

/** Remember this login in the browser. Returns the address at Google to go to. */
export const startGoogleLogin = (c: Context, wish: GoogleLoginDto): string => {
  const settings = getGoogleSettings();
  if (!settings) {
    throw createHttpError.NotFound('Login with Google is not available');
  }
  const returnTo = (wish.returnTo?.length ?? 0) <= MAX_RETURN_TO_LENGTH ? wish.returnTo : undefined;
  const pending = { ...wish, returnTo, state: makeSecret(), nonce: makeSecret(), verifier: makeSecret() };

  setCookie(c, getCookieName('google'), Buffer.from(JSON.stringify(pending)).toString('base64url'), {
    ...getOptions(),
    maxAge: MAX_AGE_SECONDS,
  });
  return getGoogleUrl(settings, {
    state: pending.state,
    nonce: pending.nonce,
    challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
  });
};

const readPending = (c: Context): v.InferOutput<typeof pendingSchema> | null => {
  const cookie = getCookie(c, getCookieName('google'));
  try {
    return v.parse(pendingSchema, JSON.parse(Buffer.from(cookie ?? '', 'base64url').toString()));
  } catch {
    return null;
  }
};

/** The page of the site to go on with, which says how it ended. */
const getSiteUrl = (result: GoogleResult, { inviteToken, returnTo }: GoogleLoginDto): string => {
  const invite = inviteToken && result !== GOOGLE_RESULT.done ? `/parent/${encodeURIComponent(inviteToken)}` : '';
  const search = new URLSearchParams({ google: result, ...(returnTo && { returnTo }) });
  return `${process.env.CLIENT_URL}/login${invite}?${search}`;
};

/** Google sent the browser back: log the person in. Returns the address to go to next. */
export const finishGoogleLogin = async (c: Context<AppEnv>): Promise<string> => {
  const pending = readPending(c);
  // One try for each cookie.
  deleteCookie(c, getCookieName('google'), getOptions());

  const settings = getGoogleSettings();
  const { state, code, error: denial } = c.req.query();
  if (!settings || !pending || state !== pending.state) {
    return getSiteUrl(GOOGLE_RESULT.failed, {});
  }
  if (!code) {
    return getSiteUrl(denial === 'access_denied' ? GOOGLE_RESULT.cancelled : GOOGLE_RESULT.failed, pending);
  }

  const meta = getRequestMeta(c);
  try {
    const person = await getGooglePerson(settings, { code, verifier: pending.verifier, nonce: pending.nonce });
    const answer = await loginWithGoogle(person, pending, meta);
    if ('refusal' in answer) {
      return getSiteUrl(answer.refusal, pending);
    }
    await startSession(c, answer.user._id);
    return getSiteUrl(GOOGLE_RESULT.done, pending);
  } catch (error) {
    // The messages of libraries can quote the token or the email, so log only our own.
    const { name, message } = error as Error;
    logger.error('Login with Google failed', { requestId: meta.requestId, reason: name === 'Error' ? message : name });
    return getSiteUrl(GOOGLE_RESULT.failed, pending);
  }
};
