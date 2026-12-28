import type { ParamsDictionary } from 'express-serve-static-core';
import {
  type ChangePasswordDto,
  type ConfirmEmailData,
  type ConfirmEmailDto,
  ERROR_CODE,
  type ForgotPasswordDto,
  formatDuration,
  type LoginDto,
  MAX_USER_NAME_LENGTH,
  type ResendConfirmationDto,
  type ResetPasswordDto,
  ROLE,
  type SignupDto,
  type SignupPendingData,
} from '@sandwicheck/shared';
import bcrypt from 'bcryptjs';
import createHttpError from 'http-errors';
import type mongoose from 'mongoose';
import EXCLUDED_FIELDS from '#constants/excludeFields.ts';
import {
  generateEmailConfirmationHtml,
  generateEmailConfirmationText,
  generateHtmlMessage,
  generateTextMessage,
} from '#constants/mailing.ts';
import { EMAIL_PATTERN } from '#constants/usersConstants.ts';
import User, { type UserDocument } from '#models/UserModel.ts';
import asyncHandler from '#utils/asyncHandler.ts';
import { removeCookie, setTokenCookie } from '#utils/cookies.ts';
import delay from '#utils/delay.ts';
import * as hashAndTokens from '#utils/hashAndTokens.ts';
import logger from '#utils/logger.ts';
import sendEmail from '#utils/mailer.ts';
import { createUserParentsConnections, removeUserConnections } from '#utils/manageUserConnections.ts';
import { verifyPassword } from '#utils/passwords.ts';

/*
 * Email-confirmation resend budget. Shared by the signup re-attempt path, resendConfirmation,
 * and confirmEmail so the endpoints draw from the SAME limit — re-signing up can't be used to
 * bypass the resend cap.
 */
const MAX_EMAIL_CONFIRMATION_RESENDS = 5;
const getEmailConfirmationResendCooldownMs = (): number =>
  Number.parseInt(process.env.EMAIL_CONFIRMATION_RESEND_COOLDOWN_MS || '900000', 10);

/*
 * Masked signup response. Returned byte-for-byte identically for a brand-new pending account, a
 * refreshed unconfirmed account, and an attempt against an already-confirmed account, so signup
 * leaks nothing about whether an email is registered or how much resend budget it has left.
 */
const SIGNUP_PENDING_MESSAGE = 'Please check your email to confirm your account';
const signupPendingData = (): SignupPendingData => ({
  requiresEmailConfirmation: true,
});

/*
 * Masked resend-confirmation response. Returned identically for a not-found email, an
 * already-confirmed account, and a freshly (re)sent unconfirmed account — so a caller cannot use
 * this endpoint to learn whether an email is registered, and in particular cannot learn that an
 * email belongs to a *confirmed* account (signup itself never discloses that). The cooldown (429)
 * and resend-cap (403) responses stay distinct: they concern only an already-unconfirmed account
 * and are bounded by the per-IP resend rate limiter.
 */
const RESEND_MASKED_MESSAGE =
  'If an account with this email still needs confirmation, a new confirmation email has been sent.';

// One jittered 2–4 s deadline per request; awaiting it before every reply keeps all branches equally slow.
const startResponseFloor = (): (() => Promise<void>) => {
  const deadline = Date.now() + 2000 + Math.random() * 2000;
  return () => delay(Math.max(0, deadline - Date.now()));
};

/**
 * Link a freshly authenticated user to the parent that issued a still-valid invite
 * token, atomically consuming the token so it is single-use: the matching parent is
 * found and its token cleared in one operation, so a link cannot be redeemed twice
 * (and a concurrent double-redeem resolves to a single winner). Returns true when a
 * link is made. Best-effort by design: login does not fail on a missing/expired/
 * already-used token — the user is still logged in and the parent can issue a new invite.
 * Only login calls this (with explicit consent): signup proves no control of the email, so
 * redeeming there would let anyone pre-link a victim's address to their own invite.
 */
const linkParentByInviteToken = async (user: UserDocument, rawToken: string): Promise<boolean> => {
  const inviteToken = hashAndTokens.hashToken(rawToken);
  const parent = await User.findOneAndUpdate(
    { inviteToken, inviteTokenExpire: { $gt: Date.now() } },
    { $unset: { inviteToken: 1, inviteTokenExpire: 1 } },
  );
  if (!parent) {
    return false;
  }
  await createUserParentsConnections(user, parent._id);
  return true;
};

/*
 * @desc    Signup
 * @route   POST /api/auth/signup
 * @access  Public
 */
export const signup = asyncHandler<ParamsDictionary, unknown, SignupDto>(async (req, res, next) => {
  // Sanitize and trim inputs
  const name = req.body.name?.trim();
  const email = req.body.email?.trim().toLowerCase();
  const password = req.body.password;
  const role = req.body.role?.trim();

  if (!name || !email || !password || !role) {
    return next(createHttpError.BadRequest('All fields are required'));
  }

  if (role !== ROLE.child && role !== ROLE.parent) {
    return next(createHttpError.BadRequest('Choose a valid user role: either child or parent'));
  }

  if (password.length < 5 || password.length > 30) {
    return next(createHttpError.BadRequest('A password must contain between 5 and 30 characters'));
  }

  // Mirror the schema checks here so an invalid field fails the same way whether or not the email is registered.
  if (name.length < 3) {
    return next(createHttpError.BadRequest('Name must be at least 3 characters long'));
  }
  if (name.length > MAX_USER_NAME_LENGTH) {
    return next(createHttpError.BadRequest(`Name must be at most ${MAX_USER_NAME_LENGTH} characters long`));
  }
  if (!EMAIL_PATTERN.test(email)) {
    return next(createHttpError.BadRequest('Email is invalid'));
  }

  const waitForResponseFloor = startResponseFloor();
  const userExists = await User.findOne({ email });

  // Handle an email that is already registered, without revealing that it is.
  if (userExists) {
    /*
     * Already-confirmed account: do NOT disclose that it exists (the old 400 'User already exists'
     * was an enumeration oracle). Mirror a real pending signup — jittered delay, identical body,
     * no DB write, no email.
     */
    if (userExists.emailConfirmed) {
      await waitForResponseFloor();
      logger.info('Signup attempt for an already-confirmed email (masked)', { requestId: req.requestId });
      return res.status(200).json({
        success: true,
        message: SIGNUP_PENDING_MESSAGE,
        data: signupPendingData(),
      });
    }

    /*
     * Unconfirmed account: signup proves no control of the inbox, so never change its name,
     * password, roles or parent links here — only re-send the confirmation email (same budget as
     * resendConfirmation). A forgotten password is recovered via forgot-password.
     */
    const resendCount = userExists.emailConfirmationResendCount || 0;
    const lastResendTime = userExists.emailConfirmationResendCooldown
      ? new Date(userExists.emailConfirmationResendCooldown).getTime()
      : 0;
    const withinCooldown = lastResendTime > 0 && Date.now() - lastResendTime < getEmailConfirmationResendCooldownMs();

    if (resendCount < MAX_EMAIL_CONFIRMATION_RESENDS && !withinCooldown) {
      const confirmationToken = hashAndTokens.generateResetPasswordToken();
      const confirmationURL = `${process.env.CLIENT_URL}/confirm-email/${confirmationToken}`;
      try {
        await sendEmail({
          to: userExists.email!,
          subject: 'Email Confirmation',
          html: generateEmailConfirmationHtml({ user: userExists, confirmationURL }),
          text: generateEmailConfirmationText({ user: userExists, confirmationURL }),
        });

        // Only after the email is sent: rotate the token and consume one unit of resend budget.
        userExists.emailConfirmationToken = hashAndTokens.hashToken(confirmationToken);
        userExists.emailConfirmationExpire = new Date(
          Date.now() + Number.parseInt(process.env.EMAIL_CONFIRMATION_EXPIRES_IN || '86400000', 10),
        );
        userExists.emailConfirmationResendCount = resendCount + 1;
        userExists.emailConfirmationResendCooldown = new Date();
        await userExists.save();

        logger.info('Confirmation email resent for an unconfirmed account on re-signup', {
          requestId: req.requestId,
          userId: userExists._id.toString(),
          resendCount: resendCount + 1,
        });
      } catch (emailError) {
        // Log only; the masked response must be identical whether or not the email went out.
        logger.error('Failed to send confirmation email during re-signup', {
          requestId: req.requestId,
          userId: userExists._id.toString(),
          error: emailError,
        });
      }
    } else {
      logger.info('Re-signup for an unconfirmed account was rate-limited (no email sent)', {
        requestId: req.requestId,
        userId: userExists._id.toString(),
      });
    }

    await waitForResponseFloor();
    return res.status(200).json({
      success: true,
      message: SIGNUP_PENDING_MESSAGE,
      data: signupPendingData(),
    });
  }

  const passwordHash = await bcrypt.hash(password, Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10));

  const user = await User.create({
    name,
    email,
    roles: [ROLE.user, role],
    password: passwordHash,
    emailConfirmed: false,
    emailOwnerUnverified: true,
  });

  if (!user) {
    return next(createHttpError.BadRequest('Invalid user data'));
  }

  // Skip email confirmation for tethered children (no email)
  const isTetheredChild = user.isTetheredChild || !user.email;

  if (isTetheredChild) {
    // Tethered children don't need email confirmation - log them in immediately
    user.emailConfirmed = true;
    await user.save();

    const token = {
      name: 'token',
      value: hashAndTokens.generatePasswordToken({ id: user._id }),
    };

    setTokenCookie(token, res);

    return res.status(200).json({
      success: true,
      data: user,
    });
  }

  // Generate email confirmation token for regular users
  const confirmationToken = hashAndTokens.generateResetPasswordToken();
  user.emailConfirmationToken = hashAndTokens.hashToken(confirmationToken);
  user.emailConfirmationExpire = new Date(
    Date.now() + Number.parseInt(process.env.EMAIL_CONFIRMATION_EXPIRES_IN || '86400000', 10),
  );

  await user.save();

  const confirmationURL = `${process.env.CLIENT_URL}/confirm-email/${confirmationToken}`;

  try {
    await sendEmail({
      to: user.email!,
      subject: 'Email Confirmation',
      html: generateEmailConfirmationHtml({ user, confirmationURL }),
      text: generateEmailConfirmationText({ user, confirmationURL }),
    });

    // DO NOT log user in - they need to confirm email first
    await waitForResponseFloor();
    res.status(200).json({
      success: true,
      message: SIGNUP_PENDING_MESSAGE,
      data: signupPendingData(),
    });
  } catch (emailError) {
    // Log email sending error (PII will be automatically masked)
    logger.error('Failed to send confirmation email during signup', {
      requestId: req.requestId,
      userId: user._id.toString(),
      error: emailError,
    });

    /*
     * Return the SAME masked body as every other pending-signup branch. A distinct message here
     * would let a caller tell a brand-new email (mail just failed) apart from an already-registered
     * one — re-opening enumeration while SMTP is down. The account is created; the user recovers via
     * the resend-confirmation flow, offered in-band on the signup-pending screen.
     */
    await waitForResponseFloor();
    res.status(200).json({
      success: true,
      message: SIGNUP_PENDING_MESSAGE,
      data: signupPendingData(),
    });
  }
});

/*
 * @desc    Login
 * @route   POST /api/auth/login
 * @access  Public
 */
export const login = asyncHandler<ParamsDictionary, unknown, LoginDto>(async (req, res, next) => {
  // Sanitize and trim inputs
  const email = req.body.email?.trim().toLowerCase();
  const password = req.body.password;
  const inviteToken = req.body.inviteToken?.trim();

  if (!email || !password) {
    return next(new createHttpError.BadRequest('Please provide an email and password'));
  }

  // Only fetch user data needed for authentication - don't populate unnecessary relations
  const user = await User.findOne({ email }).select('+password');

  if (!(await verifyPassword(user, password)) || !user) {
    return next(createHttpError.Unauthorized('Invalid email or password'));
  }

  // Check email confirmation (skip for tethered children)
  const isTetheredChild = user.isTetheredChild || !user.email;
  if (!isTetheredChild && !user.emailConfirmed) {
    // Stamp a structured code so the client can show the resend-confirmation UI without parsing prose.
    const error = createHttpError.Unauthorized('Please confirm your email before logging in');
    error.code = ERROR_CODE.emailNotConfirmed;
    return next(error);
  }

  /*
   * Redeem the invite only when the user explicitly consented to being linked as a dependent
   * (the client sends `acceptInvite` alongside the token). Without consent the token is ignored,
   * so a victim logging in through an attacker's invite link is not silently attached to the
   * attacker's account. The client also withholds the token unless consent is given; this is the
   * server-side backstop.
   */
  if (inviteToken && req.body.acceptInvite === true) {
    const linked = await linkParentByInviteToken(user, inviteToken);
    if (!linked) {
      logger.warn('Login used an invalid or expired invite token', {
        requestId: req.requestId,
        userId: user._id.toString(),
      });
    }
  }

  const token = {
    name: 'token',
    value: hashAndTokens.generatePasswordToken({ id: user._id }),
  };

  setTokenCookie(token, res);

  /*
   * Return user data without sensitive fields (password already excluded by model transform)
   * Fetch fresh user data without password field to ensure clean response
   */
  const userData = await User.findById(user._id).select(EXCLUDED_FIELDS);

  res.status(200).json({
    success: true,
    data: userData,
  });
});

/*
 * @desc    Change password
 * @route   PUT /api/auth/change-password
 * @access  Private
 */
export const changePassword = asyncHandler<ParamsDictionary, unknown, ChangePasswordDto>(async (req, res, next) => {
  const { oldPassword, newPassword } = req.body;

  const user = await User.findById(req.user!.id).select('+password');

  if (!user) {
    return next(createHttpError.NotFound('User not found'));
  }

  if (!oldPassword || !newPassword) {
    return next(createHttpError.BadRequest('Both old and new passwords are required to change password'));
  }

  if (newPassword.length < 5 || newPassword.length > 30) {
    return next(createHttpError.BadRequest('A password must contain between 5 and 30 characters'));
  }

  const isPasswordMatch = await verifyPassword(user, oldPassword);

  if (!isPasswordMatch) {
    return next(createHttpError.Unauthorized('Old password is incorrect'));
  }

  user.password = await bcrypt.hash(newPassword, Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10));

  await user.save();

  res.status(200).json({
    success: true,
    message: 'Password updated successfully, you may log in now',
  });
});

/*
 * @desc    Request forgot password
 * @route   POST /api/auth/forgot-password
 * @access  Public
 */
export const forgotPassword = asyncHandler<ParamsDictionary, unknown, ForgotPasswordDto>(async (req, res, next) => {
  // Sanitize and trim email input
  const email = req.body.email?.trim().toLowerCase();

  if (!email) {
    return next(createHttpError.BadRequest('Email is required'));
  }

  const waitForResponseFloor = startResponseFloor();
  const user = await User.findOne({ email });
  if (!user) {
    // SECURITY REASON NOT TO REPORT ABOUT NON EXISTING USER AND FAKE SENDING EMAIL
    await waitForResponseFloor();

    res.status(200).json({
      success: true,
      message: 'Reset password email sent',
    });

    /*
     * Response already sent — do NOT call next(), which would fall into the /api 404 catch-all
     * and have the error handler attempt a second response on this request.
     */
    return;
  }

  const resetToken = hashAndTokens.generateResetPasswordToken();

  user.resetPasswordToken = hashAndTokens.hashToken(resetToken);
  user.resetPasswordExpire = new Date(
    Date.now() + Number.parseInt(process.env.RESET_PASSWORD_EXPIRES_IN || '3600000', 10),
  ); // Default 1 hour

  await user.save();

  const resetURL = `${process.env.CLIENT_URL}/reset-password/${resetToken}`;

  try {
    await sendEmail({
      to: user.email!,
      subject: 'Password Reset',
      html: generateHtmlMessage({ user, resetURL }),
      text: generateTextMessage({ user, resetURL }),
    });
  } catch (emailError) {
    // Log only: a distinct error here would reveal that the email is registered.
    logger.error('Failed to send password reset email', {
      requestId: req.requestId,
      userId: user._id.toString(),
      error: emailError,
    });
  }

  await waitForResponseFloor();
  res.status(200).json({
    success: true,
    message: 'Reset password email sent',
  });
});

/*
 * @desc    Request reset password
 * @route   PUT /api/auth/reset-password/:resetToken
 * @access  Public
 */
export const resetPassword = asyncHandler<ParamsDictionary, unknown, ResetPasswordDto>(async (req, res, next) => {
  const { newPassword } = req.body;

  if (!newPassword) {
    return next(createHttpError.BadRequest('A new password is required'));
  }

  /*
   * Enforce the same length policy as signup and change-password. The typeof guard
   * matters because the body is untrusted JSON: a non-string value (e.g. a number)
   * has an undefined `.length`, so the bounds check below would silently pass.
   */
  if (typeof newPassword !== 'string' || newPassword.length < 5 || newPassword.length > 30) {
    return next(createHttpError.BadRequest('A password must contain between 5 and 30 characters'));
  }

  const resetPasswordToken = hashAndTokens.hashToken(String(req.params.resetToken));

  const user = await User.findOne({
    resetPasswordToken,
    resetPasswordExpire: { $gt: Date.now() },
  });

  if (!user) {
    return next(createHttpError.Unauthorized('Invalid token'));
  }

  // Hash the new password before saving
  user.password = await bcrypt.hash(newPassword, Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10));
  user.resetPasswordToken = undefined;
  user.resetPasswordExpire = undefined;

  /*
   * Completing a password reset proves control of the inbox — strictly stronger evidence than a
   * confirmation-link click. So confirm the email here and reset the resend budget. This is the
   * only self-service recovery for an account that exhausted its confirmation-email resends
   * (forgotPassword already serves unconfirmed accounts), which would otherwise be permanently
   * unable to activate.
   */
  user.emailConfirmed = true;
  user.emailConfirmationResendCount = 0;
  user.emailConfirmationResendCooldown = undefined;
  user.emailConfirmationToken = undefined;
  user.emailConfirmationExpire = undefined;
  /*
   * Still flagged: whoever set the password and the parent links may not be the address owner now
   * recovering the account, so drop those links (a parent can edit a child's profile and email).
   * Child links are kept for now: see "Unlink children on a flagged password reset" in Ideas/TODO.md.
   */
  if (user.emailOwnerUnverified && user.parents.length > 0) {
    await removeUserConnections(user, 'parents');
    user.set('parents', []);
    (user.roles as mongoose.Types.Array<string>).pull(ROLE.child);
  }
  user.emailOwnerUnverified = undefined;
  // The child has now set a password, so a later email change is a regular (flagged) one.
  user.activationPending = undefined;

  await user.save();

  res.status(200).json({
    success: true,
    message: 'Password updated successfully. You may log in now',
  });
});

/*
 * @desc    Logout
 * @route   POST /api/auth/logout
 * @access  Private
 */

export const logout = asyncHandler(async (req, res, _next) => {
  removeCookie('token', res);
  removeCookie('childToken', res);

  res.status(200).json({
    success: true,
    message: 'User logged out',
  });
});

/*
 * @desc    Confirm email
 * @route   POST /api/auth/confirm-email/:token
 * @access  Public
 */
export const confirmEmail = asyncHandler<ParamsDictionary, unknown, ConfirmEmailDto>(async (req, res, next) => {
  const confirmationToken = hashAndTokens.hashToken(String(req.params.token));
  const MAX_RESEND_COUNT = MAX_EMAIL_CONFIRMATION_RESENDS;

  // First, try to find user with valid (non-expired) token
  let user = await User.findOne({
    emailConfirmationToken: confirmationToken,
    emailConfirmationExpire: { $gt: Date.now() },
  }).select('+password');

  // If not found with valid token, check for expired token (token exists but expired)
  if (!user) {
    user = await User.findOne({
      emailConfirmationToken: confirmationToken,
      emailConfirmationExpire: { $exists: true, $lte: Date.now() },
    });

    // If found with expired token and already confirmed, return success (idempotent)
    if (user && user.emailConfirmed) {
      return res.status(200).json({
        success: true,
        message: 'Email already confirmed. You can log in now.',
        data: { email: user.email ?? '' } satisfies ConfirmEmailData,
      });
    }

    // If found with expired token but not confirmed, return expired error
    if (user && !user.emailConfirmed) {
      // Use delay for timing attack prevention
      await delay(2000 + Math.random() * 2000);
      const error = createHttpError.Unauthorized(
        'This confirmation link has expired and is no longer valid. Confirmation links are valid for a limited time. Please request a new confirmation email from the login page.',
      );
      error.code = ERROR_CODE.tokenExpired;
      return next(error);
    }

    /*
     * Token not found - invalid token
     * Use delay for timing attack prevention
     */
    await delay(2000 + Math.random() * 2000);
    const error = createHttpError.Unauthorized('Invalid confirmation token. Please check your confirmation link.');
    error.code = ERROR_CODE.tokenInvalid;
    return next(error);
  }

  // User found with valid token - check if already confirmed (idempotent)
  if (user.emailConfirmed) {
    return res.status(200).json({
      success: true,
      message: 'Email already confirmed. You can log in now.',
      data: { email: user.email ?? '' } satisfies ConfirmEmailData,
    });
  }

  // Check if max resend count reached - prevent confirmation even with valid token
  const resendCount = user.emailConfirmationResendCount || 0;
  if (resendCount >= MAX_RESEND_COUNT) {
    // Log security event (PII will be automatically masked)
    logger.warn('Email confirmation attempted after max resends', {
      requestId: req.requestId,
      userId: user._id.toString(),
      ip: req.ip || 'unknown',
    });

    // Invalidate token
    user.emailConfirmationToken = undefined;
    user.emailConfirmationExpire = undefined;
    await user.save();

    const error = createHttpError.Forbidden(
      'Maximum number of confirmation email resends reached. Please contact support for assistance.',
    );
    error.code = ERROR_CODE.maxResends;
    return next(error);
  }

  /*
   * After signup or an email change the password predates proof of the inbox, so whoever set it could
   * be an attacker squatting the victim's address. Confirm only when the link holder also knows that
   * password; otherwise the owner recovers via forgot-password, which replaces it.
   */
  if (user.emailOwnerUnverified) {
    const { password } = req.body ?? {};
    const passwordMatches =
      typeof password === 'string' && password.length > 0 && (await verifyPassword(user, password));
    if (!passwordMatches) {
      logger.info('Email confirmation needs the account password', {
        requestId: req.requestId,
        userId: user._id.toString(),
        passwordProvided: typeof password === 'string' && password.length > 0,
      });
      const error = createHttpError.Unauthorized(
        password ? 'That password does not match this account' : 'Enter your account password',
      );
      error.code = ERROR_CODE.confirmPasswordRequired;
      return next(error);
    }
    user.emailOwnerUnverified = undefined;
  }

  /*
   * Confirm email - keep token for idempotent checks (will expire naturally)
   * This allows us to identify the user if they click the link again
   */
  user.emailConfirmed = true;
  // Reset resend count and cooldown on successful confirmation
  user.emailConfirmationResendCount = 0;
  user.emailConfirmationResendCooldown = undefined;
  /*
   * Note: We keep the token so we can identify the user if they click the link again
   * The token will expire naturally based on emailConfirmationExpire
   */

  await user.save();

  // Log successful confirmation (PII will be automatically masked in production)
  logger.info('Email confirmed successfully', {
    requestId: req.requestId,
    userId: user._id.toString(),
  });

  // The address lets the client match a pending invite to this account (the caller already holds its inbox link).
  res.status(200).json({
    success: true,
    message: 'Email confirmed successfully. You can now log in.',
    data: { email: user.email ?? '' } satisfies ConfirmEmailData,
  });
});

/*
 * @desc    Resend email confirmation
 * @route   POST /api/auth/resend-confirmation
 * @access  Public
 */
export const resendConfirmation = asyncHandler<ParamsDictionary, unknown, ResendConfirmationDto>(
  async (req, res, next) => {
    // Sanitize and trim email input
    const email = req.body.email?.trim().toLowerCase();
    const MAX_RESEND_COUNT = MAX_EMAIL_CONFIRMATION_RESENDS;
    // Cooldown period (default 15 minutes) - shared with the signup re-attempt path.
    const RESEND_COOLDOWN_MS = getEmailConfirmationResendCooldownMs();

    if (!email) {
      return next(createHttpError.BadRequest('Email is required'));
    }

    const user = await User.findOne({ email });

    // Security: Don't reveal if user exists - use delay + masked success
    if (!user) {
      await delay(2000 + Math.random() * 2000);
      return res.status(200).json({
        success: true,
        message: RESEND_MASKED_MESSAGE,
      });
    }

    /*
     * Already confirmed: send nothing (never email a confirmed user), but return the SAME masked
     * body as the not-found branch AND the same jittered delay — otherwise a fast, distinctly-worded
     * response would reveal that this email belongs to a confirmed account, the one fact signup is
     * careful never to disclose.
     */
    if (user.emailConfirmed) {
      await delay(2000 + Math.random() * 2000);
      return res.status(200).json({
        success: true,
        message: RESEND_MASKED_MESSAGE,
      });
    }

    // Check if max resend count reached - reject before cooldown check
    const currentResendCount = user.emailConfirmationResendCount || 0;
    if (currentResendCount >= MAX_RESEND_COUNT) {
      // Log security event (PII will be automatically masked)
      logger.warn('Email confirmation resend limit exceeded', {
        requestId: req.requestId,
        userId: user._id.toString(),
        ip: req.ip || 'unknown',
      });

      // Invalidate existing token to prevent confirmation
      user.emailConfirmationToken = undefined;
      user.emailConfirmationExpire = undefined;
      await user.save();

      const error = createHttpError.Forbidden(
        'Maximum number of confirmation email resends reached. Please contact support for assistance.',
      );
      error.code = ERROR_CODE.maxResends;
      return next(error);
    }

    // Check cooldown period - must wait before resending
    const now = Date.now();
    const lastResendTime = user.emailConfirmationResendCooldown
      ? new Date(user.emailConfirmationResendCooldown).getTime()
      : 0;
    const timeSinceLastResend = now - lastResendTime;

    if (lastResendTime > 0 && timeSinceLastResend < RESEND_COOLDOWN_MS) {
      const remainingCooldownMs = RESEND_COOLDOWN_MS - timeSinceLastResend;

      // Log cooldown violation (PII will be automatically masked)
      logger.warn('Email confirmation resend cooldown violation', {
        requestId: req.requestId,
        userId: user._id.toString(),
        ip: req.ip || 'unknown',
        remainingSeconds: Math.ceil(remainingCooldownMs / 1000),
      });

      // Show precise time remaining
      const timeMessage = formatDuration(remainingCooldownMs);

      const error = createHttpError.TooManyRequests(
        `Please wait ${timeMessage} before requesting another confirmation email.`,
      );
      // Attach cooldown time in milliseconds to the error for UI countdown
      error.cooldownRemainingMs = remainingCooldownMs;
      return next(error);
    }

    // Generate token first (before any DB updates)
    const confirmationToken = hashAndTokens.generateResetPasswordToken();
    const hashedToken = hashAndTokens.hashToken(confirmationToken);
    const tokenExpire = Date.now() + Number.parseInt(process.env.EMAIL_CONFIRMATION_EXPIRES_IN || '86400000', 10);

    /*
     * Refresh user data one more time before attempting to send email to catch race conditions
     * This ensures we have the latest count before sending email
     */
    const refreshedUser = await User.findById(user._id).select('emailConfirmationResendCount');
    if (!refreshedUser) {
      return next(createHttpError.NotFound('User not found'));
    }

    const currentResendCountCheck = refreshedUser.emailConfirmationResendCount || 0;
    if (currentResendCountCheck >= MAX_RESEND_COUNT) {
      logger.warn('Email confirmation resend limit exceeded (race condition)', {
        requestId: req.requestId,
        userId: user._id.toString(),
        ip: req.ip || 'unknown',
      });
      const error = createHttpError.Forbidden(
        'Maximum number of confirmation email resends reached. Please contact support for assistance.',
      );
      error.code = ERROR_CODE.maxResends;
      return next(error);
    }

    const confirmationURL = `${process.env.CLIENT_URL}/confirm-email/${confirmationToken}`;

    // Try to send email FIRST - only increment count and set cooldown if email succeeds
    try {
      await sendEmail({
        to: user.email!,
        subject: 'Email Confirmation',
        html: generateEmailConfirmationHtml({ user, confirmationURL }),
        text: generateEmailConfirmationText({ user, confirmationURL }),
      });

      // Email sent successfully - NOW update count, cooldown, and token atomically
      const updateResult = await User.findOneAndUpdate(
        {
          _id: user._id,
          emailConfirmationResendCount: { $lt: MAX_RESEND_COUNT }, // Double-check count hasn't changed
        },
        {
          $inc: { emailConfirmationResendCount: 1 },
          $set: {
            emailConfirmationResendCooldown: new Date(now),
            emailConfirmationToken: hashedToken,
            emailConfirmationExpire: tokenExpire,
          },
        },
        { new: true },
      );

      /*
       * If update failed (count was already at max), this is a race condition
       * Invalidate the token we just sent to prevent its use, and log security event
       */
      if (updateResult) {
        // Log successful resend attempt (PII will be automatically masked)
        logger.info('Email confirmation resent', {
          requestId: req.requestId,
          userId: user._id.toString(),
          resendCount: updateResult.emailConfirmationResendCount,
        });
      } else {
        logger.warn('Email sent but count update failed (race condition)', {
          requestId: req.requestId,
          userId: user._id.toString(),
          ip: req.ip || 'unknown',
        });

        /*
         * Invalidate the token we just sent since count was already at max
         * This prevents the user from using a token sent after limit was reached
         */
        await User.findByIdAndUpdate(user._id, {
          $set: {
            emailConfirmationToken: undefined,
            emailConfirmationExpire: undefined,
          },
        });

        /*
         * Still return success since email was sent, but token is now invalid
         * This is a rare race condition edge case
         */
      }

      res.status(200).json({
        success: true,
        message: RESEND_MASKED_MESSAGE,
      });
    } catch (emailError) {
      // Log email sending error (PII will be automatically masked)
      logger.error('Failed to send confirmation email', {
        requestId: req.requestId,
        userId: user._id.toString(),
        error: emailError,
      });

      /*
       * Email failed - do NOT increment count or set cooldown
       * User can retry immediately without penalty
       */
      return next(
        new createHttpError.InternalServerError('Failed to send confirmation email. Please try again later.'),
      );
    }
  },
);
