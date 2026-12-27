import { ROLE, type Role } from '@sandwicheck/shared';
import type { Context, MiddlewareHandler } from 'hono';
import createHttpError from 'http-errors';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { Actor, AppEnv } from '#types/app.ts';
import { findSession, hasSessionId, setActiveChild } from '#utils/sessions.ts';

/** Find out who is asking, or throw a 401. */
export const authenticate = async (c: Context): Promise<Actor> => {
  if (!hasSessionId(c)) {
    throw createHttpError.Unauthorized('Not authorized, no token');
  }
  const refused = createHttpError.Unauthorized('Not authorized, token failed');

  const session = await findSession(c);
  const owner = session && (await User.findById(session.userId).select(EXCLUDED_FIELDS));

  // A new password ends every session that is older: this is what throws out somebody who stole one.
  if (!session || !owner || (owner.passwordChangedAt && session.createdAt < owner.passwordChangedAt)) {
    throw refused;
  }

  // No child-role gate: unlinking a child's last parent also removes its child role.
  if (!session.childId) {
    return { user: owner, session };
  }

  const child = await User.findById(session.childId).select(EXCLUDED_FIELDS);

  // This request was meant for the child, so refuse it. The next one is the parent's again.
  if (!child?.parents.some((parentId) => parentId.equals(owner._id))) {
    await setActiveChild(session);
    throw refused;
  }

  return { user: child, parentUser: owner, session };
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
