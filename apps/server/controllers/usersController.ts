import { ROLE, type UpdateUserDto } from '@sandwicheck/shared';
import createHttpError from 'http-errors';
import type mongoose from 'mongoose';
import { PROFILE_PICTURES_DIR } from '#config/dir.ts';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import {
  generateChildActivationHtml,
  generateChildActivationText,
  generateEmailConfirmationHtml,
  generateEmailConfirmationText,
} from '#constants/mailing.ts';
import { NO_USER_SANDWICH_USERNAME } from '#constants/sandwichConstants.ts';
import Sandwich from '#models/SandwichModel.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { Actor } from '#types/app.ts';
import { countMail } from '#utils/emailLimits.ts';
import { removeFile, saveBufferToFile } from '#utils/fileUtils.ts';
import * as hashAndTokens from '#utils/hashAndTokens.ts';
import logger from '#utils/logger.ts';
import sendEmail from '#utils/mailer.ts';
import { removeUserConnections } from '#utils/manageUserConnections.ts';
import { hashPassword } from '#utils/passwords.ts';
import { forgetUserSessions } from '#utils/sessions.ts';

/*
 * @desc    Get all users
 * @route   tRPC users.list
 * @access  Private/Admin
 */
export const getUsers = async (): Promise<UserDocument[]> => {
  const users = await User.find({}).select(EXCLUDED_FIELDS);
  return users;
};

/*
 * @desc    Get single user
 * @route   tRPC users.byId, users.current
 * @access  Private +Parents
 */
export const getUser = async (userId: string): Promise<UserDocument> => {
  const user = await User.findById(userId)
    .select(EXCLUDED_FIELDS)
    .populate('sandwiches')
    .populate('parents', EXCLUDED_FIELDS)
    .populate('children', EXCLUDED_FIELDS);

  if (!user) {
    throw createHttpError.NotFound('User not found');
  }

  return user;
};

/*
 * @desc    Update user
 * @route   tRPC users.update, and PUT /api/v1/users/:userId with a picture
 * @access  Private +Parents
 */
export const updateUser = async (
  actor: Actor,
  userId: string,
  input: UpdateUserDto,
  picture?: Buffer,
): Promise<UserDocument> => {
  const { name, email, role, dietaryPreferences, canChangeDiet, removeProfilePicture, unlinkParentId, unlinkChildId } =
    input;

  const user = await User.findById(userId);

  if (!user) {
    throw createHttpError.NotFound('User not found');
  }

  /*
   * Parents decide whether a child may change their diet. A parent logged in as the child counts as
   * the child: that is how children without an email use the app. Without a parent everyone may.
   */
  if ((dietaryPreferences || canChangeDiet !== undefined) && actor.user._id.equals(user._id)) {
    if (canChangeDiet !== undefined) {
      throw createHttpError.Forbidden('Only a parent can decide who changes the diet');
    }
    if (!user.canChangeDiet && user.parents.length > 0) {
      throw createHttpError.Forbidden('Only a parent can change this diet');
    }
  }

  const oldName = user.name;
  const initialEmail = user.email;
  const wasTetheredChild = Boolean(user.isTetheredChild && !user.email);
  // A re-email before the child set a password (e.g. a parent fixing a typo) is still an activation.
  const needsActivation = wasTetheredChild || Boolean(user.activationPending);

  /*
   * Normalize to match the schema's `lowercase: true`. Without this, changing only the casing of
   * one's own email would look like a new address and needlessly trigger re-confirmation below.
   */
  const normalizedEmail = email?.trim().toLowerCase();
  // Sent only after the save: a refused change must not mail anyone.
  let sendMail: (() => void) | undefined;

  if (name) {
    user.name = name;
  }

  if (normalizedEmail && normalizedEmail !== initialEmail) {
    /*
     * Reject a duplicate email up front with a neutral message instead of letting the unique-index
     * violation (E11000) surface — that used to reflect the probed address, making profile update an
     * email-enumeration oracle for any authenticated user. Exclude the user's own _id so a self-match
     * can never produce a false 400; the static errorHandler message covers the residual save-time race.
     */
    const emailTaken = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } }).select('_id');
    if (emailTaken) {
      throw createHttpError.BadRequest('Unable to update to that email address');
    }
    await countMail('addressChange', normalizedEmail);

    user.email = normalizedEmail;
    // Email changed - require re-confirmation
    user.emailConfirmed = false;
    // A reset link in the old mailbox must not prove the new address
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    // Reset resend count and cooldown when email changes
    user.emailConfirmationResendCount = 0;
    user.emailConfirmationResendCooldown = undefined;

    // Generate new confirmation token and send email
    const confirmationToken = hashAndTokens.generateResetPasswordToken();
    user.emailConfirmationToken = hashAndTokens.hashToken(confirmationToken);
    user.emailConfirmationExpire = new Date(
      Date.now() + Number.parseInt(process.env.EMAIL_CONFIRMATION_EXPIRES_IN || '86400000', 10),
    );

    const confirmationURL = `${process.env.CLIENT_URL}/confirm-email/${confirmationToken}`;

    if (needsActivation) {
      // Nobody knows it: the child chooses the real one through the mail link.
      user.password = await hashPassword(hashAndTokens.generateResetPasswordToken());
      user.isTetheredChild = undefined;
      user.activationPending = true;

      const resetToken = hashAndTokens.generateResetPasswordToken();
      user.resetPasswordToken = hashAndTokens.hashToken(resetToken);
      user.resetPasswordExpire = new Date(
        Date.now() + Number.parseInt(process.env.RESET_PASSWORD_EXPIRES_IN || '3600000', 10),
      );

      let inviterName: string | undefined;
      if (user.parents?.length) {
        const primaryParent = await User.findById(user.parents[0]).select('name').lean();
        inviterName = primaryParent?.name || undefined;
      } else if (actor.parentUser?.name) {
        inviterName = actor.parentUser.name;
      } else if (actor.user.roles.includes(ROLE.parent)) {
        inviterName = actor.user.name;
      }

      const resetURL = `${process.env.CLIENT_URL}/reset-password/${resetToken}`;
      const emailPayload = {
        childName: user.name,
        parentName: inviterName,
        confirmationURL,
        resetURL,
      };

      sendMail = () => {
        sendEmail({
          to: normalizedEmail,
          subject: inviterName ? `${inviterName} invited you to SandwiCheck` : 'Activate your SandwiCheck account',
          html: generateChildActivationHtml(emailPayload),
          text: generateChildActivationText(emailPayload),
        }).catch((error) => {
          logger.error('Failed to send child activation email:', error);
        });
      };
    } else {
      // The new address's owner has not shown they know this password; see confirmEmail and resetPassword.
      user.emailOwnerUnverified = true;
      sendMail = () => {
        // Send confirmation email (don't await to avoid blocking the response)
        sendEmail({
          to: normalizedEmail,
          subject: 'Email Confirmation',
          html: generateEmailConfirmationHtml({ user, confirmationURL }),
          text: generateEmailConfirmationText({ user, confirmationURL }),
        }).catch((error) => {
          // Log error but don't fail the request
          logger.error('Failed to send email confirmation:', error);
        });
      };
    }
  }

  if (role) {
    if (role === ROLE.parent && !user.isTetheredChild) {
      user.roles.push(ROLE.parent);
    }
    if (role === ROLE.child) {
      if (user.children && user.children.length > 0) {
        throw createHttpError.BadRequest(
          'This account already has children. Remove all children before changing to a child user',
        );
      } else {
        (user.roles as mongoose.Types.Array<string>).pull(ROLE.parent);
        user.roles.push(ROLE.child);
      }
    }
  }

  if (dietaryPreferences) {
    user.dietaryPreferences = dietaryPreferences;
  }

  if (canChangeDiet !== undefined) {
    user.canChangeDiet = canChangeDiet;
  }

  if (unlinkParentId) {
    const res = await removeUserConnections(user, 'parents', unlinkParentId);
    if (res?.error) {
      throw createHttpError.Forbidden(res.error);
    }
  }

  if (unlinkChildId) {
    const res = await removeUserConnections(user, 'children', unlinkChildId);
    if (res?.error) {
      throw createHttpError.Forbidden(res.error);
    }
  }

  if (picture && !removeProfilePicture) {
    const fileName = `${user._id}.${process.env.PROFILE_IMAGE_EXTENSION}`;
    const res = await saveBufferToFile(picture, PROFILE_PICTURES_DIR, fileName);
    if (res) {
      user.profilePicture = fileName;
    }
  }

  if (removeProfilePicture) {
    const fileName = user.profilePicture;
    await removeFile(PROFILE_PICTURES_DIR, fileName);
    user.profilePicture = undefined;
  }

  const updatedUser = await user.save();
  sendMail?.();

  if (oldName !== updatedUser.name) {
    await Sandwich.updateMany({ authorId: user.id }, { authorName: updatedUser.firstName });
  }

  return updatedUser;
};

/*
 * @desc    Delete user
 * @route   tRPC users.remove
 * @access  Private / User
 */
export const deleteUser = async (userId: string): Promise<void> => {
  const user = await User.findById(userId);

  if (!user) {
    throw createHttpError.NotFound('User not found');
  }

  // Remove user from parents' children arrays
  if (user.parents && user.parents.length > 0) {
    await removeUserConnections(user, 'parents');
  }

  // Remove user from children's parents arrays
  if (user.children && user.children.length > 0) {
    await removeUserConnections(user, 'children');
  }

  if (user.sandwiches && user.sandwiches.length > 0) {
    await Sandwich.updateMany({ _id: { $in: user.sandwiches } }, { authorName: NO_USER_SANDWICH_USERNAME });
  }

  // Delete the user
  await User.findByIdAndDelete(userId);
  await forgetUserSessions(user._id);

  const fileName = `${userId}.${process.env.PROFILE_IMAGE_EXTENSION}`;
  await removeFile(PROFILE_PICTURES_DIR, fileName);
};
