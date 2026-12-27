import { getCookie } from 'hono/cookie';
import { ROLE, type Role } from '@sandwicheck/shared';
import type { Context, MiddlewareHandler } from 'hono';
import createHttpError from 'http-errors';
import jwt from 'jsonwebtoken';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { Actor, AppEnv } from '#types/app.ts';
import { removeCookie } from '#utils/cookies.ts';

/*
 * A JWT issued before the user's last password change is revoked — this is what
 * lets change/reset-password evict already-stolen sessions. `iat` is in whole
 * seconds (floored at signing) and passwordChangedAt is backdated 1s on save,
 * so tokens issued at or after the change always pass.
 */
export const isIssuedBeforePasswordChange = (decoded: jwt.JwtPayload, passwordChangedAt?: Date): boolean => {
  if (!passwordChangedAt) {
    return false;
  }
  return (decoded.iat ?? 0) * 1000 < passwordChangedAt.getTime();
};

// While a parent uses the app as their child, `token` is the child's and `parentToken` the parent's.
const readTokens = (c: Context): { token?: string; parentToken?: string } => {
  const token = getCookie(c, 'token');
  const childToken = getCookie(c, 'childToken');
  if (token) {
    return childToken ? { token: childToken, parentToken: token } : { token };
  }

  // Token Bearer: `Bearer <token>`, or `Bearer <parentToken> <childToken>`
  const [scheme, first, second] = c.req.header('authorization')?.split(' ') ?? [];
  if (!scheme?.startsWith('Bearer')) {
    return {};
  }
  return second ? { token: second, parentToken: first } : { token: first };
};

const findTokenOwner = async (token: string): Promise<UserDocument> => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }

  const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  const user = await User.findById(decoded.id).select(EXCLUDED_FIELDS);

  if (!user) {
    throw new Error('User not found');
  }

  if (isIssuedBeforePasswordChange(decoded, user.passwordChangedAt)) {
    throw new Error('Token issued before the last password change');
  }

  return user;
};

/** Find out who is asking, or throw a 401. */
export const authenticate = async (c: Context): Promise<Actor> => {
  const { token, parentToken } = readTokens(c);

  if (!token) {
    throw createHttpError.Unauthorized('Not authorized, no token');
  }

  try {
    const user = await findTokenOwner(token);

    // No child-role gate: unlinking a child's last parent also removes its child role.
    if (!parentToken) {
      return { user };
    }

    const parentUser = await findTokenOwner(parentToken);

    // An unlink ends the child session; drop childToken so the parent's own session works again.
    if (!user.parents.some((parentId) => parentId.equals(parentUser._id))) {
      removeCookie(c, 'childToken');
      throw new Error('Parent is not linked to this child');
    }

    return { user, parentUser };
  } catch {
    throw createHttpError.Unauthorized('Not authorized, token failed');
  }
};

export const protect: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set('actor', await authenticate(c));
  await next();
};

/** Whether a user with one of the roles may open a page of this user or sandwich. */
export const canAccess = (
  user: UserDocument,
  roles: Role[],
  { userId, sandwichId }: { userId?: string; sandwichId?: string },
): boolean => {
  // Check if user is an admin
  if (user.roles.includes(ROLE.admin)) {
    return true;
  }

  // Check if user has a valid role
  if (roles.length > 0 && !roles.some((role) => user.roles.includes(role))) {
    return false;
  }

  if (userId) {
    // Check if parent-user is accessing their own or their child's profile
    if (
      roles.includes(ROLE.parent) &&
      user.roles.includes(ROLE.parent) &&
      (user._id.equals(userId) || (user.children && user.children.some((childId) => childId.equals(userId))))
    ) {
      return true;
    }

    // Check if any user is accessing their own profile
    if (user._id.equals(userId)) {
      return true;
    }
  }

  /*
   * Owner access for sandwich-scoped routes ONLY (no :userId param).
   * The `!userId` guard is critical: on any user-scoped route that also
   * carried a :sandwichId, a user could otherwise satisfy authorization by
   * passing a victim's userId together with a sandwichId they own (IDOR).
   * No route currently combines both params — the former
   * `/users/:userId/favorite-sandwiches/:sandwichId` route was folded into the
   * idempotent vote endpoint — so this branch only ever runs for
   * sandwich-scoped routes. The guard stays as defense-in-depth in case such a
   * route is reintroduced.
   */
  if (
    !userId &&
    sandwichId &&
    Array.isArray(user.sandwiches) &&
    user.sandwiches.some(
      (ownedSandwichId) => ownedSandwichId.equals?.(sandwichId) || String(ownedSandwichId) === String(sandwichId),
    )
  ) {
    return true;
  }

  // Let create-child pass for parents. All other access is disallowed.
  return !userId && !sandwichId;
};

export const authorize = (...roles: Role[]): MiddlewareHandler<AppEnv> => {
  return async (c, next) => {
    const resource = { userId: c.req.param('userId'), sandwichId: c.req.param('sandwichId') };
    if (!canAccess(c.get('actor').user, roles, resource)) {
      throw createHttpError.Forbidden('Not authorized to access this resource');
    }
    await next();
  };
};
