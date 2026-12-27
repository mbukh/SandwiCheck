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
import { authorize, protect } from '#middleware/authMiddleware.ts';
import { createRateLimit } from '#middleware/rateLimit.ts';
import type { AppEnv } from '#types/app.ts';
import { getRequestMeta } from '#utils/clientIp.ts';
import { removeCookie, setTokenCookie } from '#utils/cookies.ts';
import { reply } from '#utils/reply.ts';
import { readJson } from '#utils/requestInput.ts';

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

// Token-gated endpoints (email confirmation, password reset) — defense-in-depth atop the high-entropy tokens.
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
  const { token, user } = await login(await readJson(c, loginSchema), getRequestMeta(c));
  setTokenCookie(c, 'token', token);
  return reply(c, { data: user });
});

router.get('/session', protect, async (c) => reply(c, { data: await getSession(c.get('actor')) }));

router.post('/confirm-email/:token', tokenVerificationRateLimit, async (c) =>
  reply(c, await confirmEmail(c.req.param('token'), await readJson(c, confirmEmailSchema), getRequestMeta(c))),
);

router.post('/resend-confirmation', resendConfirmationRateLimit, async (c) =>
  reply(c, await resendConfirmation(await readJson(c, emailSchema), getRequestMeta(c))),
);

router.post('/create-child', protect, authorize(ROLE.parent), async (c) => {
  const { token, user } = await createChildUser(c.get('actor').user, await readJson(c, createChildSchema));
  setTokenCookie(c, 'childToken', token);
  return reply(c, { data: user });
});

router.post('/create-invite', protect, authorize(ROLE.parent), async (c) =>
  reply(c, { data: await createInvite(c.get('actor').user) }),
);

router.post('/login-child', protect, authorize(ROLE.parent), async (c) => {
  const { token, user } = await loginChildUser(c.get('actor').user, await readJson(c, loginChildSchema));
  setTokenCookie(c, 'childToken', token);
  return reply(c, { data: user });
});

router.post('/switch-to-parent', protect, authorize(ROLE.child), async (c) => {
  const { token, user } = await switchToParent(c.get('actor'));
  removeCookie(c, 'childToken');
  setTokenCookie(c, 'token', token);
  return reply(c, { data: user });
});

router.put('/change-password', changePasswordRateLimit, protect, async (c) =>
  reply(c, await changePassword(c.get('actor').user, await readJson(c, changePasswordSchema), getRequestMeta(c))),
);

router.post('/forgot-password', forgotPasswordRateLimit, async (c) =>
  reply(c, await forgotPassword(await readJson(c, emailSchema), getRequestMeta(c))),
);

router.put('/reset-password/:resetToken', tokenVerificationRateLimit, async (c) =>
  reply(c, await resetPassword(c.req.param('resetToken'), await readJson(c, resetPasswordSchema), getRequestMeta(c))),
);

router.post('/logout', protect, (c) => {
  removeCookie(c, 'token');
  removeCookie(c, 'childToken');
  return reply(c, { message: 'User logged out' });
});

export default router;
