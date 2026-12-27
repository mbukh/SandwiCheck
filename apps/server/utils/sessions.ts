import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type mongoose from 'mongoose';
import Session, { type SessionDocument } from '#models/SessionModel.ts';
import { generateSessionId, hashToken } from './hashAndTokens.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const IDLE_DAYS = 30;
/** However often it is used, a login ends after this time. */
const MAX_DAYS = 180;

const isSecure = (): boolean => process.env.NODE_ENV === 'production';
// Browsers accept the `__Host-` name only over https and only from this very host.
const getCookieName = (): string => (isSecure() ? '__Host-session' : 'session');
const getCookieOptions = () => ({ httpOnly: true, path: '/', sameSite: 'Strict', secure: isSecure() }) as const;

const sendCookie = (c: Context, id: string, expires: Date): void => {
  setCookie(c, getCookieName(), id, { ...getCookieOptions(), expires });
};

const getExpiry = (createdAt: Date): Date =>
  new Date(Math.min(Date.now() + IDLE_DAYS * DAY_MS, createdAt.getTime() + MAX_DAYS * DAY_MS));

/** The id from the cookie, or from `Authorization: Bearer <id>`. */
const readId = (c: Context): { id?: string; isCookie: boolean } => {
  const cookie = getCookie(c, getCookieName());
  if (cookie) {
    return { id: cookie, isCookie: true };
  }
  const [scheme, id] = c.req.header('authorization')?.split(' ') ?? [];
  return { id: scheme === 'Bearer' ? id : undefined, isCookie: false };
};

export const hasSessionId = (c: Context): boolean => Boolean(readId(c).id);

/** Log a user in on this browser. It takes the place of the session that the browser had. */
export const startSession = async (c: Context, userId: mongoose.Types.ObjectId): Promise<void> => {
  const id = generateSessionId();
  const createdAt = new Date();
  const expiresAt = getExpiry(createdAt);
  await Session.create({ _id: hashToken(id), userId, createdAt, expiresAt });

  const { id: oldId } = readId(c);
  if (oldId) {
    await Session.deleteOne({ _id: hashToken(oldId) });
  }
  sendCookie(c, id, expiresAt);
};

/** The running session of this request, or null. Using it moves its end. */
export const findSession = async (c: Context): Promise<SessionDocument | null> => {
  const { id, isCookie } = readId(c);
  const session = id ? await Session.findOne({ _id: hashToken(id), expiresAt: { $gt: new Date() } }) : null;
  if (!id || !session) {
    return null;
  }

  // Once a day is enough: not every request has to write.
  const expiresAt = getExpiry(session.createdAt);
  if (expiresAt.getTime() - session.expiresAt.getTime() >= DAY_MS) {
    await Session.updateOne({ _id: session._id }, { $set: { expiresAt } });
    if (isCookie) {
      sendCookie(c, id, expiresAt);
    }
  }
  return session;
};

/** Log out. Also cleans up when the session is already gone. */
export const endSession = async (c: Context): Promise<void> => {
  const { id } = readId(c);
  if (id) {
    await Session.deleteOne({ _id: hashToken(id) });
  }
  deleteCookie(c, getCookieName(), getCookieOptions());
};

/** Let a parent use the app as this child, or as themselves again. */
export const setActiveChild = async (session: SessionDocument, childId?: mongoose.Types.ObjectId): Promise<void> => {
  await Session.updateOne({ _id: session._id }, childId ? { $set: { childId } } : { $unset: { childId: 1 } });
};

/** For a deleted account: end its sessions, and those that a parent has as this child. */
export const forgetUserSessions = async (userId: mongoose.Types.ObjectId): Promise<void> => {
  await Session.deleteMany({ userId });
  await Session.updateMany({ childId: userId }, { $unset: { childId: 1 } });
};
