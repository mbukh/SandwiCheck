import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({ default: { findOne: vi.fn() } }));
vi.mock('#utils/delay.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/mailer.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('#utils/hashAndTokens.ts', () => ({
  generateResetPasswordToken: vi.fn(() => 'raw-token'),
  hashToken: vi.fn(() => 'hashed-token'),
}));
vi.mock('#constants/mailing.ts', () => ({
  generateEmailConfirmationHtml: vi.fn(() => '<html>'),
  generateEmailConfirmationText: vi.fn(() => 'text'),
  generateHtmlMessage: vi.fn(() => '<html>'),
  generateTextMessage: vi.fn(() => 'text'),
}));
vi.mock('#utils/manageUserConnections.ts', () => ({ createUserParentsConnections: vi.fn() }));

const { forgotPassword } = await import('../authController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { default: delay } = await import('#utils/delay.ts');

const META = { requestId: 'r1', ip: '127.0.0.1' };
const MASKED = { message: 'Reset password email sent' };

describe('forgotPassword for an unknown email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('gives the masked reply, as slowly as for a known one', async () => {
    vi.mocked(User.findOne).mockResolvedValue(null);

    expect(await forgotPassword({ email: 'nobody@example.com' }, META)).toEqual(MASKED);
    expect(delay).toHaveBeenCalled();
  });
});

describe('forgotPassword for a registered email', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the same masked reply as an unknown email when the reset email fails to send', async () => {
    const save = vi.fn(async () => {});
    vi.mocked(User.findOne).mockResolvedValue({
      email: 'known@example.com',
      _id: { toString: () => 'u1' },
      save,
    } as never);
    const { default: sendEmail } = await import('#utils/mailer.ts');
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error('smtp down'));

    expect(await forgotPassword({ email: 'known@example.com' }, META)).toEqual(MASKED);
  });

  it('does not reply until the same floor the unknown-email branch waits for', async () => {
    let releaseFloor: () => void = () => {};
    vi.mocked(delay).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releaseFloor = resolve;
        }),
    );
    vi.mocked(User.findOne).mockResolvedValue({
      email: 'known@example.com',
      _id: { toString: () => 'u1' },
      save: vi.fn(async () => {}),
    } as never);

    const onReply = vi.fn();
    const reply = forgotPassword({ email: 'known@example.com' }, META).then(onReply);
    await vi.waitFor(() => expect(delay).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onReply).not.toHaveBeenCalled();

    releaseFloor();
    await reply;
    expect(onReply).toHaveBeenCalledWith(MASKED);
    vi.mocked(delay).mockImplementation(async () => {});
  });
});
