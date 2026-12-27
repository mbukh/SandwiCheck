import { canManageFamily, type CreateChildDto, type CreateInviteData, type LoginChildDto } from '@sandwicheck/shared';
import createHttpError from 'http-errors';
import type mongoose from 'mongoose';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { Actor } from '#types/app.ts';
import * as hashAndTokens from '#utils/hashAndTokens.ts';
import { createUserParentsConnections } from '#utils/manageUserConnections.ts';
import { setActiveChild } from '#utils/sessions.ts';

interface SessionData {
  activeUser: UserDocument;
  parentUser: UserDocument | null;
  actingAsChild: boolean;
}

const populateUserSessionData = async (userId?: mongoose.Types.ObjectId | string): Promise<UserDocument | null> => {
  if (!userId) {
    return null;
  }

  return User.findById(userId)
    .select(EXCLUDED_FIELDS)
    .populate('sandwiches')
    .populate('parents', EXCLUDED_FIELDS)
    .populate('children', EXCLUDED_FIELDS);
};

const assertCanManageFamily = (user: UserDocument): void => {
  if (!canManageFamily(user)) {
    throw createHttpError.Forbidden('Not authorized to access this resource');
  }
};

/*
 * @desc    Create a chid account
 * @route   POST /auth/create-child
 * @access  Private, not for children
 */
export const createChildUser = async (
  { user: parentUser, session }: Actor,
  input: CreateChildDto,
): Promise<UserDocument | null> => {
  assertCanManageFamily(parentUser);
  const { name } = input;

  if (!name) {
    throw createHttpError.BadRequest('Name id required');
  }

  const childUser = await User.create({
    isTetheredChild: true,
    name,
    parents: [parentUser._id],
  });

  await createUserParentsConnections(childUser, parentUser._id);

  await setActiveChild(session, childUser._id);

  return populateUserSessionData(childUser._id);
};

/*
 * @desc    Create a chid account
 * @route   POST /auth/switch-to-parent
 * @access  Private/Child
 */
export const switchToParent = async ({ parentUser, session }: Actor): Promise<UserDocument | null> => {
  if (!parentUser) {
    throw createHttpError.BadRequest('A logged-in parent required to switch back');
  }

  await setActiveChild(session);

  return populateUserSessionData(parentUser._id);
};

/*
 * @desc    Login
 * @route   POST /api/auth/login-child
 * @access  Private/Parent
 */
export const loginChildUser = async (
  { user: parentUser, session }: Actor,
  input: LoginChildDto,
): Promise<UserDocument | null> => {
  const { childId } = input;

  if (!childId) {
    throw createHttpError.BadRequest('Child ID is required');
  }

  if (!parentUser.children.includes(childId as unknown as mongoose.Types.ObjectId)) {
    throw createHttpError.Forbidden('Not authorized to access this child');
  }

  const childUser = await User.findById(childId);

  if (!childUser) {
    throw createHttpError.NotFound('Child account not found');
  }

  await setActiveChild(session, childUser._id);

  return populateUserSessionData(childUser._id);
};

/*
 * @desc    Get active authenticated session
 * @route   GET /api/auth/session
 * @access  Private
 */
export const getSession = async (actor: Actor): Promise<SessionData> => {
  const activeUser = await populateUserSessionData(actor.user._id);

  if (!activeUser) {
    throw createHttpError.NotFound('Active user not found');
  }

  const parentUser = await populateUserSessionData(actor.parentUser?._id);

  return { activeUser, parentUser, actingAsChild: Boolean(parentUser) };
};

/*
 * @desc    Create a parent invite token used to link children on signup/login
 * @route   POST /api/auth/create-invite
 * @access  Private, not for children
 *
 * Replaces the previous flow where any raw parentId in the request body linked a
 * caller to an arbitrary user without consent. Only the (hashed) token is stored;
 * the raw token is returned once so the parent can share an invite link. The token
 * is single-use: it is consumed the first time a child redeems it, and a new call
 * replaces any previous unused token — so only the most recently generated link is
 * live (one link onboards one child).
 */
export const createInvite = async (parentUser: UserDocument): Promise<CreateInviteData> => {
  assertCanManageFamily(parentUser);
  const rawToken = hashAndTokens.generateResetPasswordToken();
  const expiresInMs = Number.parseInt(process.env.INVITE_TOKEN_EXPIRES_IN || '604800000', 10); // default 7 days

  await User.findByIdAndUpdate(parentUser._id, {
    $set: {
      inviteToken: hashAndTokens.hashToken(rawToken),
      inviteTokenExpire: new Date(Date.now() + expiresInMs),
    },
  });

  return { token: rawToken };
};
