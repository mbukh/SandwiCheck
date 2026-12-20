import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({
  default: { findOne: vi.fn(), create: vi.fn(), findOneAndUpdate: vi.fn() },
}));
vi.mock('#utils/mailer.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/delay.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('bcryptjs', () => ({ default: { hash: vi.fn().mockResolvedValue('hashed-password') } }));
vi.mock('#utils/hashAndTokens.ts', () => ({
  generateResetPasswordToken: vi.fn(() => 'raw-token'),
  hashToken: vi.fn(() => 'hashed-token'),
  generatePasswordToken: vi.fn(() => 'jwt'),
}));
vi.mock('#constants/mailing.ts', () => ({
  generateEmailConfirmationHtml: vi.fn(() => '<html>'),
  generateEmailConfirmationText: vi.fn(() => 'text'),
  generateHtmlMessage: vi.fn(() => '<html>'),
  generateTextMessage: vi.fn(() => 'text'),
}));
vi.mock('#utils/manageUserConnections.ts', () => ({ createUserParentsConnections: vi.fn() }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { signup } = await import('../authController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { default: sendEmail } = await import('#utils/mailer.ts');
const { default: delay } = await import('#utils/delay.ts');
const { createUserParentsConnections } = await import('#utils/manageUserConnections.ts');

const VALID_BODY = { name: 'Test User', email: 'user@example.com', password: 'secret1', role: 'parent' };

/** The masked body that every "pending account" branch must return byte-for-byte. */
const MASKED_PENDING = {
  success: true,
  message: 'Please check your email to confirm your account',
  data: { requiresEmailConfirmation: true },
};

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface MockUser {
  emailConfirmed: boolean;
  email: string;
  _id: { toString: () => string };
  emailConfirmationResendCount?: number;
  emailConfirmationResendCooldown?: Date;
  name?: string;
  password?: string;
  roles?: string[];
  isTetheredChild?: boolean;
  emailConfirmationToken?: string;
  emailConfirmationExpire?: Date;
  save: ReturnType<typeof vi.fn>;
}

const runSignup = async (
  existing: MockUser | null,
  created?: MockUser,
  bodyOverrides: Record<string, unknown> = {},
): Promise<{
  res: { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> };
  next: ReturnType<typeof vi.fn>;
}> => {
  vi.mocked(User.findOne).mockResolvedValue(existing as never);
  if (created) {
    vi.mocked(User.create).mockResolvedValue(created as never);
  }

  const req = { body: { ...VALID_BODY, ...bodyOverrides }, requestId: 'req-1' } as unknown as Request;
  const status = vi.fn();
  const json = vi.fn();
  const res = { status, json } as unknown as Response;
  status.mockReturnValue(res);
  json.mockReturnValue(res);
  const next = vi.fn();

  signup(req, res, next);
  await flush();

  return { res: { status, json }, next };
};

const makeExisting = (overrides: Partial<MockUser>): MockUser => ({
  emailConfirmed: false,
  email: 'user@example.com',
  _id: { toString: () => 'existing-id' },
  save: vi.fn(async () => {}),
  ...overrides,
});

describe('signup masking and resend rate-limiting', () => {
  beforeEach(() => {
    // Clears call history but keeps the mock implementations set in the vi.mock factories above.
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('masks an already-confirmed account: delay, no email, no write, identical body', async () => {
    const existing = makeExisting({ emailConfirmed: true });

    const { res, next } = await runSignup(existing);

    expect(delay).toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(existing.save).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });

  it('re-signup on a fresh unconfirmed account sends and increments the count (does not reset it)', async () => {
    const existing = makeExisting({ emailConfirmationResendCount: 2 });

    const { res } = await runSignup(existing);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    // Incremented from 2 -> 3, NOT reset to 0/1.
    expect(existing.emailConfirmationResendCount).toBe(3);
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });

  it('re-signup never overwrites the unconfirmed account (name, password, roles)', async () => {
    const existing = makeExisting({ name: 'Owner', password: 'owner-hash', roles: ['user', 'parent'] });

    await runSignup(existing, undefined, { name: 'Attacker', password: 'attacker1', role: 'child' });

    expect(existing.name).toBe('Owner');
    expect(existing.password).toBe('owner-hash');
    expect(existing.roles).toEqual(['user', 'parent']);
  });

  it('re-signup never redeems an invite token against the unconfirmed account', async () => {
    const existing = makeExisting({});

    await runSignup(existing, undefined, { inviteToken: 'attacker-invite' });

    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('re-signup within the cooldown writes nothing and sends no email, same masked body', async () => {
    const existing = makeExisting({ emailConfirmationResendCount: 1, emailConfirmationResendCooldown: new Date() });

    const { res } = await runSignup(existing);

    expect(sendEmail).not.toHaveBeenCalled();
    expect(existing.save).not.toHaveBeenCalled();
    expect(existing.emailConfirmationResendCount).toBe(1);
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });

  it('re-signup at the resend cap sends no email and returns the same masked body', async () => {
    const existing = makeExisting({ emailConfirmationResendCount: 5 });

    const { res } = await runSignup(existing);

    expect(sendEmail).not.toHaveBeenCalled();
    expect(existing.emailConfirmationResendCount).toBe(5);
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });

  it('a brand-new account returns the signal payload only (no user fields leaked)', async () => {
    const created: MockUser = {
      emailConfirmed: false,
      email: 'user@example.com',
      _id: { toString: () => 'new-id' },
      isTetheredChild: false,
      save: vi.fn(async () => {}),
    };

    const { res } = await runSignup(null, created);

    expect(User.create).toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
    const payload = res.json.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(payload.data).toEqual({ requiresEmailConfirmation: true });
    expect(payload.data).not.toHaveProperty('email');
    expect(payload.data).not.toHaveProperty('roles');
  });

  it('a brand-new account never redeems an invite token (no parent link before the email is proven)', async () => {
    const created: MockUser = {
      emailConfirmed: false,
      email: 'user@example.com',
      _id: { toString: () => 'new-id' },
      isTetheredChild: false,
      save: vi.fn(async () => {}),
    };

    const { res } = await runSignup(null, created, { role: 'child', inviteToken: 'attacker-invite' });

    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({ roles: ['user', 'child'], signupPasswordUnverified: true }),
    );
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
    expect(createUserParentsConnections).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });

  it('a brand-new account whose confirmation email FAILS returns the identical masked body', async () => {
    const created: MockUser = {
      emailConfirmed: false,
      email: 'user@example.com',
      _id: { toString: () => 'new-id' },
      isTetheredChild: false,
      save: vi.fn(async () => {}),
    };
    // SMTP outage: the send rejects. The response must not betray that this email was brand new.
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error('smtp down'));

    const { res, next } = await runSignup(null, created);

    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });
});

describe('signup field validation runs before the account lookup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['a too-short name', { name: 'Ab' }, 'Name must be at least 3 characters long'],
    ['a too-long name', { name: 'x'.repeat(26) }, 'Name must be at most 25 characters long'],
    ['a malformed email', { email: 'not-an-email' }, 'Email is invalid'],
  ])('rejects %s identically for a registered and an unregistered email', async (_label, overrides, message) => {
    const confirmed = await runSignup(makeExisting({ emailConfirmed: true }), undefined, overrides);
    const unregistered = await runSignup(null, undefined, overrides);

    for (const { next, res } of [confirmed, unregistered]) {
      expect(res.json).not.toHaveBeenCalled();
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400, message }));
    }
    expect(User.findOne).not.toHaveBeenCalled();
  });
});

describe('signup response timing floor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.mocked(delay).mockImplementation(async () => {});
  });

  const newAccount = (): MockUser => ({
    emailConfirmed: false,
    email: 'user@example.com',
    _id: { toString: () => 'new-id' },
    isTetheredChild: false,
    save: vi.fn(async () => {}),
  });

  const cases: Array<[string, () => { existing: MockUser | null; created?: MockUser; smtpFails?: boolean }]> = [
    ['confirmed account', () => ({ existing: makeExisting({ emailConfirmed: true }) })],
    ['unconfirmed account, email resent', () => ({ existing: makeExisting({}) })],
    ['unconfirmed account at the resend cap', () => ({ existing: makeExisting({ emailConfirmationResendCount: 5 }) })],
    ['brand-new account', () => ({ existing: null, created: newAccount() })],
    ['brand-new account whose email fails', () => ({ existing: null, created: newAccount(), smtpFails: true })],
  ];

  it.each(cases)('%s: does not reply until the shared floor elapses', async (_label, setup) => {
    let releaseFloor: () => void = () => {};
    const floor = new Promise<void>((resolve) => {
      releaseFloor = resolve;
    });
    vi.mocked(delay).mockImplementation(() => floor);

    const { existing, created, smtpFails } = setup();
    if (smtpFails) {
      vi.mocked(sendEmail).mockRejectedValueOnce(new Error('smtp down'));
    }

    const { res } = await runSignup(existing, created);
    expect(delay).toHaveBeenCalledTimes(1);
    expect(res.json).not.toHaveBeenCalled();

    releaseFloor();
    await flush();
    expect(res.json).toHaveBeenCalledWith(MASKED_PENDING);
  });
});
