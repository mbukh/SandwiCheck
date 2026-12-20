import { ERROR_CODE } from '@sandwicheck/shared';
import type { Request, Response } from 'express';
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

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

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

const runConfirm = async (
  user: MockUser,
  body?: Record<string, unknown>,
): Promise<{ json: ReturnType<typeof vi.fn>; next: ReturnType<typeof vi.fn> }> => {
  vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(user) } as never);

  const req = { params: { token: 'raw-token' }, body, requestId: 'r1' } as unknown as Request;
  const json = vi.fn();
  const res = { status: vi.fn(() => res), json } as unknown as Response;
  const next = vi.fn();

  confirmEmail(req, res, next);
  await flush();

  return { json, next };
};

describe('confirmEmail for a flagged account (signup or email change)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('refuses to confirm without the account password', async () => {
    const user = makeUser({ emailOwnerUnverified: true });

    const { json, next } = await runConfirm(user, {});

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401, code: ERROR_CODE.confirmPasswordRequired }),
    );
    expect(json).not.toHaveBeenCalled();
    expect(user.emailConfirmed).toBe(false);
    expect(user.save).not.toHaveBeenCalled();
  });

  it('refuses to confirm when the link holder does not know the account password', async () => {
    // The victim clicks the link sent to their inbox, but the attacker chose the password.
    const user = makeUser({ emailOwnerUnverified: true });
    vi.mocked(bcrypt.compare).mockResolvedValue(false as never);

    const { next } = await runConfirm(user, { password: 'not-the-attackers' });

    expect(bcrypt.compare).toHaveBeenCalledWith('not-the-attackers', 'signup-hash');
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401, code: ERROR_CODE.confirmPasswordRequired }),
    );
    expect(user.emailConfirmed).toBe(false);
    expect(user.emailOwnerUnverified).toBe(true);
    expect(user.save).not.toHaveBeenCalled();
  });

  it('rejects a non-string password without comparing it', async () => {
    const user = makeUser({ emailOwnerUnverified: true });

    const { next } = await runConfirm(user, { password: { $ne: null } });

    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: ERROR_CODE.confirmPasswordRequired }));
    expect(user.emailConfirmed).toBe(false);
  });

  it('confirms and clears the flag when the account password matches', async () => {
    const user = makeUser({ emailOwnerUnverified: true });
    vi.mocked(bcrypt.compare).mockResolvedValue(true as never);

    const { json, next } = await runConfirm(user, { password: 'secret1' });

    expect(next).not.toHaveBeenCalled();
    // The address lets the client hand a stored invite only to the account it was saved for.
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ success: true, data: { email: 'kid@example.com' } }));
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

    const { json, next } = await runConfirm(user);

    expect(next).not.toHaveBeenCalled();
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(user.emailConfirmed).toBe(true);
  });
});
