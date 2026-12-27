import { GOOGLE_RESULT, type GoogleLoginDto, type GoogleResult, MAX_USER_NAME_LENGTH, ROLE } from '@sandwicheck/shared';
import { generateGoogleAddedHtml, generateGoogleAddedText } from '#constants/mailing.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import type { RequestMeta } from '#types/app.ts';
import type { GooglePerson } from '#utils/google.ts';
import logger from '#utils/logger.ts';
import sendEmail from '#utils/mailer.ts';
import { linkParentByInviteToken, markEmailProven } from './authController.ts';

type Answer = { user: UserDocument } | { refusal: GoogleResult };

const MIN_NAME_LENGTH = 3;

/** Google allows any name, we do not. The first name is public, so never use a part of the email instead. */
const getName = ({ name }: GooglePerson): string => {
  const ours = name.trim().slice(0, MAX_USER_NAME_LENGTH).trim();
  return ours.length >= MIN_NAME_LENGTH ? ours : 'Friend';
};

/** Whether somebody has shown that the email of this account is theirs. */
const isProven = (user: UserDocument): boolean => Boolean(user.emailConfirmed) && !user.emailOwnerUnverified;

/** Nobody can log in before the email is confirmed, so an account that was only signed up for holds nothing. */
const isUnused = (user: UserDocument): boolean =>
  !user.googleId &&
  !user.weekMenu &&
  [user.sandwiches, user.favoriteSandwiches, user.parents, user.children].every(({ length }) => length === 0);

const addGoogleLogin = async (user: UserDocument, googleId: string, meta: RequestMeta): Promise<void> => {
  const isPasswordKept = isProven(user);
  if (!isPasswordKept) {
    // Whoever chose the password, or made an invite, has never shown that the email is theirs.
    user.password = undefined;
    user.inviteToken = undefined;
    user.inviteTokenExpire = undefined;
    markEmailProven(user);
  }
  // An invited child has a login now, so a later email change is a regular one.
  user.activationPending = undefined;
  user.googleId = googleId;
  await user.save();
  sendEmail({
    to: user.email!,
    subject: 'You can now log in with Google',
    html: generateGoogleAddedHtml({ user, isPasswordKept }),
    text: generateGoogleAddedText({ user, isPasswordKept }),
  }).catch((emailError) => {
    logger.error('Failed to send Google login email', {
      requestId: meta.requestId,
      userId: user._id.toString(),
      error: emailError,
    });
  });
};

const findOrCreateUser = async (person: GooglePerson, meta: RequestMeta): Promise<Answer> => {
  const known = await User.findOne({ googleId: person.googleId });
  if (known) {
    return { user: known };
  }

  const user = await User.findOne({ email: person.email }).select('+password');
  if (!user) {
    if (!person.isEmailVerified) {
      return { refusal: GOOGLE_RESULT.usePassword };
    }
    return {
      user: await User.create({
        name: getName(person),
        email: person.email,
        googleId: person.googleId,
        roles: [ROLE.user],
        emailConfirmed: true,
        // Google may still know a former owner of the mailbox: a password reset leaves nothing of theirs.
        emailOwnerUnverified: person.isEmailProven ? undefined : true,
      }),
    };
  }

  // People can use any address with Google. Only for its own mailboxes does its word prove who owns them today.
  if (!person.isEmailProven) {
    return { refusal: GOOGLE_RESULT.usePassword };
  }
  // An account in use can belong to somebody who mistyped a new address, or be managed by an unknown parent.
  if (!isProven(user) && !isUnused(user)) {
    const isInvited = user.parents.length > 0 && !user.emailOwnerUnverified;
    return { refusal: isInvited ? GOOGLE_RESULT.invited : GOOGLE_RESULT.unconfirmed };
  }
  // The address has moved to another Google account, so its owner may be somebody else.
  if (user.googleId) {
    return { refusal: GOOGLE_RESULT.usePassword };
  }
  await addGoogleLogin(user, person.googleId, meta);
  return { user };
};

/** Find the account of a person whom Google knows, or make one. */
export const loginWithGoogle = async (
  person: GooglePerson,
  wish: GoogleLoginDto,
  meta: RequestMeta,
): Promise<Answer> => {
  const answer = await findOrCreateUser(person, meta);

  // As with a password: an invite counts only with the person's own consent.
  if ('user' in answer && wish.inviteToken && wish.acceptInvite) {
    const isLinked = await linkParentByInviteToken(answer.user, wish.inviteToken);
    if (!isLinked) {
      logger.warn('Google login used an invalid or expired invite token', {
        requestId: meta.requestId,
        userId: answer.user._id.toString(),
      });
    }
  }
  return answer;
};
