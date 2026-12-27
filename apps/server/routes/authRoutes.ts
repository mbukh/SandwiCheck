import { Hono } from 'hono';
import {
  changePasswordSchema,
  confirmEmailSchema,
  createChildSchema,
  emailSchema,
  loginChildSchema,
  loginSchema,
  resetPasswordSchema,
  ROLE,
  signupSchema,
} from '@sandwicheck/shared';
import {
  createChildUser,
  createInvite,
  getSession,
  loginChildUser,
  switchToParent,
} from '#controllers/authChildController.ts';
import {
  changePassword,
  confirmEmail,
  forgotPassword,
  login,
  resendConfirmation,
  resetPassword,
  signup,
} from '#controllers/authController.ts';
import { finishGoogleLogin } from '#controllers/googleLoginController.ts';
import { authenticate, authorize, protect } from '#middleware/authMiddleware.ts';
import { createRateLimit } from '#middleware/rateLimit.ts';
import type { AppEnv } from '#types/app.ts';
import { getRequestMeta } from '#utils/clientIp.ts';
import { reply } from '#utils/reply.ts';
import { readJson } from '#utils/requestInput.ts';
import { endSession, startSession } from '#utils/sessions.ts';

/*
 * Per-IP rate limiters for sensitive auth endpoints, stricter than the global API
 * limiter, to blunt credential-stuffing / signup & email-flooding abuse. See
 * middleware/rateLimit.ts for the shared factory and the NAT notes.
 */
const resendConfirmationRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3,
  message: 'Too many confirmation email requests, please try again later',
});

const loginRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  message: 'Too many login attempts, please try again later',
});

const signupRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 15,
  message: 'Too many sign-up attempts, please try again later',
});

const forgotPasswordRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: 'Too many password reset requests, please try again later',
});

// change-password verifies the old password, so it's a brute-force surface like login — cap it too.
const changePasswordRateLimit = createRateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: 'Too many password change requests, please try again later',
});

// Token-gated endpoints (email confirmation, password reset, codes from Google) — defense-in-depth atop the high-entropy tokens.
const tokenVerificationRateLimit = createRateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  message: 'Too many attempts, please try again later',
});

const router = new Hono<AppEnv>();

router.post('/signup', signupRateLimit, async (c) =>
  reply(c, await signup(await readJson(c, signupSchema), getRequestMeta(c))),
);

router.post('/login', loginRateLimit, async (c) => {
  const user = await login(await readJson(c, loginSchema), getRequestMeta(c));
  await startSession(c, user._id);
  return reply(c, { data: user });
});

// Google sends the browser here. The login starts with `session.startGoogleLogin` of tRPC.
router.get('/google/callback', tokenVerificationRateLimit, async (c) => c.redirect(await finishGoogleLogin(c)));

router.get('/session', protect, async (c) => reply(c, { data: await getSession(c.get('actor')) }));

router.post('/confirm-email/:token', tokenVerificationRateLimit, async (c) => {
  // Works without a login too. A parent who uses the app as a child does not count as the child.
  const actor = await authenticate(c).catch(() => null);
  const loggedIn = actor?.parentUser ? undefined : actor?.user;
  const input = await readJson(c, confirmEmailSchema);
  return reply(c, await confirmEmail(c.req.param('token'), input, getRequestMeta(c), loggedIn));
});

router.post('/resend-confirmation', resendConfirmationRateLimit, async (c) =>
  reply(c, await resendConfirmation(await readJson(c, emailSchema), getRequestMeta(c))),
);

router.post('/create-child', protect, async (c) =>
  reply(c, { data: await createChildUser(c.get('actor').user, await readJson(c, createChildSchema)) }),
);

router.post('/create-invite', protect, async (c) => reply(c, { data: await createInvite(c.get('actor').user) }));

router.post('/login-child', protect, authorize(ROLE.parent), async (c) =>
  reply(c, { data: await loginChildUser(c.get('actor'), await readJson(c, loginChildSchema)) }),
);

router.post('/switch-to-parent', protect, authorize(ROLE.child), async (c) =>
  reply(c, { data: await switchToParent(c.get('actor')) }),
);

router.put('/change-password', changePasswordRateLimit, protect, async (c) =>
  reply(c, await changePassword(c.get('actor').user, await readJson(c, changePasswordSchema), getRequestMeta(c))),
);

router.post('/forgot-password', forgotPasswordRateLimit, async (c) =>
  reply(c, await forgotPassword(await readJson(c, emailSchema), getRequestMeta(c))),
);

router.put('/reset-password/:resetToken', tokenVerificationRateLimit, async (c) =>
  reply(c, await resetPassword(c.req.param('resetToken'), await readJson(c, resetPasswordSchema), getRequestMeta(c))),
);

// Open to everybody: a browser with an ended session has to get rid of its cookie too.
router.post('/logout', async (c) => {
  await endSession(c);
  return reply(c, { message: 'User logged out' });
});

export default router;
