import { ERROR_CODE } from '@sandwicheck/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({
  default: { findOne: vi.fn(), findById: vi.fn(), findOneAndUpdate: vi.fn(), findByIdAndUpdate: vi.fn() },
}));
vi.mock('#utils/mailer.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/delay.ts', () => ({ default: vi.fn(async () => {}) }));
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
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { resendConfirmation } = await import('../authController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { default: sendEmail } = await import('#utils/mailer.ts');
const { default: delay } = await import('#utils/delay.ts');

/*
 * The single masked body every successful branch must return byte-for-byte. Pinning it here is the
 * point of the security test: not-found, already-confirmed, and freshly-sent must be identical so
 * the endpoint can't be used to tell whether an email is registered (or already confirmed).
 */
const MASKED_BODY = {
  message: 'If an account with this email still needs confirmation, a new confirmation email has been sent.',
};

const run = (email: string): Promise<unknown> => resendConfirmation({ email }, { requestId: 'r1', ip: '127.0.0.1' });

describe('resendConfirmation enumeration masking', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the masked body (and never emails) for an unregistered address', async () => {
    vi.mocked(User.findOne).mockResolvedValue(null);

    expect(await run('nobody@example.com')).toEqual(MASKED_BODY);
    expect(delay).toHaveBeenCalledTimes(1); // timing-masked like a real send
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('returns the SAME masked body (and never emails) for an already-confirmed account', async () => {
    vi.mocked(User.findOne).mockResolvedValue({
      _id: 'u1',
      email: 'confirmed@example.com',
      emailConfirmed: true,
    } as never);

    expect(await run('confirmed@example.com')).toEqual(MASKED_BODY);
    // Identical body + jittered delay → indistinguishable from the not-found branch.
    expect(delay).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('returns the SAME masked body after actually sending to an unconfirmed account', async () => {
    vi.mocked(User.findOne).mockResolvedValue({
      _id: 'u1',
      email: 'pending@example.com',
      emailConfirmed: false,
      emailConfirmationResendCount: 0,
      emailConfirmationResendCooldown: undefined,
    } as never);
    // Race-check refetch, then the atomic count bump on a successful send.
    vi.mocked(User.findById).mockReturnValue({
      select: () => Promise.resolve({ emailConfirmationResendCount: 0 }),
    } as never);
    vi.mocked(User.findOneAndUpdate).mockResolvedValue({ emailConfirmationResendCount: 1 });

    // Same body the not-found / confirmed branches returned — no "email sent" tell.
    expect(await run('pending@example.com')).toEqual(MASKED_BODY);

    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(User.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('resendConfirmation rate-limit signals (unconfirmed accounts only)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers a recent resend with a 429 carrying the remaining cooldown', async () => {
    vi.mocked(User.findOne).mockResolvedValue({
      _id: 'u1',
      email: 'pending@example.com',
      emailConfirmed: false,
      emailConfirmationResendCount: 1,
      emailConfirmationResendCooldown: new Date(), // just sent → inside the cooldown window
    } as never);

    const refusal = run('pending@example.com');
    await expect(refusal).rejects.toMatchObject({ status: 429, cooldownRemainingMs: expect.any(Number) });
    await expect(refusal).rejects.toHaveProperty(
      'cooldownRemainingMs',
      expect.toSatisfy((ms: number) => ms > 0),
    );
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('answers an exhausted resend budget with a 403 MAX_RESENDS and invalidates the token', async () => {
    const save = vi.fn(async () => {});
    const user = {
      _id: 'u1',
      email: 'pending@example.com',
      emailConfirmed: false,
      emailConfirmationResendCount: 5,
      emailConfirmationToken: 'still-set',
      emailConfirmationExpire: new Date(),
      save,
    };
    vi.mocked(User.findOne).mockResolvedValue(user as never);

    await expect(run('pending@example.com')).rejects.toMatchObject({ status: 403, code: ERROR_CODE.maxResends });
    // The still-valid token is cleared so it can't be used past the cap.
    expect(user.emailConfirmationToken).toBeUndefined();
    expect(save).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
