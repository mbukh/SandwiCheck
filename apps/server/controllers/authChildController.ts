import type { CreateChildDto, CreateInviteData, LoginChildDto } from '@sandwicheck/shared';
import createHttpError from 'http-errors';
import type mongoose from 'mongoose';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { Actor, NewSession } from '#types/app.ts';
import * as hashAndTokens from '#utils/hashAndTokens.ts';
import { createUserParentsConnections } from '#utils/manageUserConnections.ts';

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

/*
 * @desc    Create a chid account
 * @route   POST /auth/create-child
 * @access  Private/Parent
 */
export const createChildUser = async (parentUser: UserDocument, input: CreateChildDto): Promise<NewSession> => {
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

  const token = hashAndTokens.generatePasswordToken({ id: childUser._id });

  return { token, user: await populateUserSessionData(childUser._id) };
};

/*
 * @desc    Create a chid account
 * @route   POST /auth/switch-to-parent
 * @access  Private/Child
 */
export const switchToParent = async ({ user, parentUser }: Actor): Promise<NewSession> => {
  if (!parentUser) {
    throw createHttpError.BadRequest('A logged-in parent required to switch back');
  }

  /*
   * Defense-in-depth: parentUser already derives from a verified parentToken, but assert the current
   * child is still linked to that parent (the link could have been removed mid-session) before
   * minting a parent session.
   */
  const stillLinked = user.parents.some((parentId) => parentId.equals(parentUser._id));
  if (!stillLinked) {
    throw createHttpError.Forbidden('Not authorized to switch to this parent');
  }

  const token = hashAndTokens.generatePasswordToken({ id: parentUser._id });

  return { token, user: await populateUserSessionData(parentUser._id) };
};

/*
 * @desc    Login
 * @route   POST /api/auth/login-child
 * @access  Private/Parent
 */
export const loginChildUser = async (parentUser: UserDocument, input: LoginChildDto): Promise<NewSession> => {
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

  const token = hashAndTokens.generatePasswordToken({ id: childUser._id });

  return { token, user: await populateUserSessionData(childUser._id) };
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
 * @access  Private/Parent
 *
 * Replaces the previous flow where any raw parentId in the request body linked a
 * caller to an arbitrary user without consent. Only the (hashed) token is stored;
 * the raw token is returned once so the parent can share an invite link. The token
 * is single-use: it is consumed the first time a child redeems it, and a new call
 * replaces any previous unused token — so only the most recently generated link is
 * live (one link onboards one child).
 */
export const createInvite = async (parentUser: UserDocument): Promise<CreateInviteData> => {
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
