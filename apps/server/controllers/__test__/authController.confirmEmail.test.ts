import { ERROR_CODE } from '@sandwicheck/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({ default: { findOne: vi.fn() } }));
vi.mock('bcryptjs', () => ({ default: { compare: vi.fn() } }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('#utils/mailer.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/delay.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/hashAndTokens.ts', () => ({ hashToken: vi.fn(() => 'hashed-token') }));
vi.mock('#constants/mailing.ts', () => ({}));
vi.mock('#utils/manageUserConnections.ts', () => ({ createUserParentsConnections: vi.fn() }));

const { confirmEmail } = await import('../authController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { default: bcrypt } = await import('bcryptjs');

interface MockUser {
  _id: { toString: () => string };
  password: string;
  email: string;
  emailConfirmed: boolean;
  emailOwnerUnverified?: boolean;
  emailConfirmationResendCount?: number;
  save: ReturnType<typeof vi.fn>;
}

const makeUser = (overrides: Partial<MockUser> = {}): MockUser => ({
  _id: { toString: () => 'user-id' },
  password: 'signup-hash',
  email: 'kid@example.com',
  emailConfirmed: false,
  save: vi.fn(async () => {}),
  ...overrides,
});

const runConfirm = async (user: MockUser, password?: string): Promise<unknown> => {
  vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(user) } as never);
  return confirmEmail('raw-token', { password }, { requestId: 'r1', ip: '127.0.0.1' });
};

const PASSWORD_REQUIRED = { status: 401, code: ERROR_CODE.confirmPasswordRequired };

describe('confirmEmail for a flagged account (signup or email change)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses to confirm without the account password', async () => {
    const user = makeUser({ emailOwnerUnverified: true });

    await expect(runConfirm(user)).rejects.toMatchObject(PASSWORD_REQUIRED);
    expect(user.emailConfirmed).toBe(false);
    expect(user.save).not.toHaveBeenCalled();
  });

  it('refuses to confirm when the link holder does not know the account password', async () => {
    // The victim clicks the link sent to their inbox, but the attacker chose the password.
    const user = makeUser({ emailOwnerUnverified: true });
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

    await expect(runConfirm(user, 'not-the-attackers')).rejects.toMatchObject(PASSWORD_REQUIRED);
    expect(bcrypt.compare).toHaveBeenCalledWith('not-the-attackers', 'signup-hash');
    expect(user.emailConfirmed).toBe(false);
    expect(user.emailOwnerUnverified).toBe(true);
    expect(user.save).not.toHaveBeenCalled();
  });

  it('confirms and clears the flag when the account password matches', async () => {
    const user = makeUser({ emailOwnerUnverified: true });
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);

    // The address lets the client hand a stored invite only to the account it was saved for.
    expect(await runConfirm(user, 'secret1')).toMatchObject({ data: { email: 'kid@example.com' } });
    expect(user.emailConfirmed).toBe(true);
    expect(user.emailOwnerUnverified).toBeUndefined();
    expect(user.save).toHaveBeenCalledTimes(1);
  });
});

describe('confirmEmail for an unflagged account (tethered-child activation, pre-deploy accounts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('confirms without asking for a password, as before', async () => {
    const user = makeUser();

    await runConfirm(user);

    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(user.emailConfirmed).toBe(true);
  });
});
