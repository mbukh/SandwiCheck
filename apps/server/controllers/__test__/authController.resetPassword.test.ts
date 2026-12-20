import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({ default: { findOne: vi.fn() } }));
vi.mock('bcryptjs', () => ({ default: { hash: vi.fn(async () => 'new-hashed') } }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('#utils/hashAndTokens.ts', () => ({
  hashToken: vi.fn(() => 'hashed-token'),
}));
vi.mock('#constants/mailing.ts', () => ({
  generateEmailConfirmationHtml: vi.fn(() => '<html>'),
  generateEmailConfirmationText: vi.fn(() => 'text'),
  generateHtmlMessage: vi.fn(() => '<html>'),
  generateTextMessage: vi.fn(() => 'text'),
}));
vi.mock('#utils/manageUserConnections.ts', () => ({
  createUserParentsConnections: vi.fn(),
  removeUserConnections: vi.fn(),
}));

const { resetPassword } = await import('../authController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { removeUserConnections } = await import('#utils/manageUserConnections.ts');

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('resetPassword recovers a resend-maxed unconfirmed account', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('confirms the email and clears the resend budget when the reset succeeds', async () => {
    // An unconfirmed signup account (password possibly chosen by an attacker) that exhausted its resends.
    const user = {
      password: 'old-hashed',
      emailOwnerUnverified: true as boolean | undefined,
      resetPasswordToken: 'hashed-token',
      resetPasswordExpire: new Date(Date.now() + 60_000),
      emailConfirmed: false,
      emailConfirmationResendCount: 5,
      emailConfirmationResendCooldown: new Date(),
      emailConfirmationToken: 'tok',
      emailConfirmationExpire: new Date(),
      parents: [] as string[],
      save: vi.fn(async () => {}),
    };
    vi.mocked(User.findOne).mockResolvedValue(user as never);

    const status = vi.fn();
    const json = vi.fn();
    const res = { status, json } as unknown as Response;
    status.mockReturnValue(res);
    json.mockReturnValue(res);
    const req = {
      body: { newPassword: 'brandnew1' },
      params: { resetToken: 'raw' },
      requestId: 'r1',
    } as unknown as Request;
    const next = vi.fn();

    resetPassword(req, res, next);
    await flush();

    expect(next).not.toHaveBeenCalled();
    expect(user.emailConfirmed).toBe(true);
    expect(user.emailConfirmationResendCount).toBe(0);
    expect(user.emailConfirmationResendCooldown).toBeUndefined();
    expect(user.emailConfirmationToken).toBeUndefined();
    expect(user.emailConfirmationExpire).toBeUndefined();
    expect(user.resetPasswordToken).toBeUndefined();
    // The reset replaced the unverified password through the inbox, so confirm no longer asks for it.
    expect(user.emailOwnerUnverified).toBeUndefined();
    expect(user.save).toHaveBeenCalledTimes(1);
    expect(status).toHaveBeenCalledWith(200);
  });
});

interface LinkedUser {
  emailOwnerUnverified?: boolean;
  activationPending?: boolean;
  emailConfirmed: boolean;
  roles: string[];
  parents: string[];
  save: ReturnType<typeof vi.fn>;
}

describe('resetPassword and parent links', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const runReset = async (user: object): Promise<ReturnType<typeof vi.fn>> => {
    vi.mocked(User.findOne).mockResolvedValue(user as never);
    const status = vi.fn();
    const res = { status, json: vi.fn() } as unknown as Response;
    status.mockReturnValue(res);
    const req = { body: { newPassword: 'brandnew1' }, params: { resetToken: 'raw' } } as unknown as Request;
    const next = vi.fn();
    resetPassword(req, res, next);
    await flush();
    return next;
  };

  const makeLinkedUser = (emailOwnerUnverified?: boolean): LinkedUser => {
    const user = {
      password: 'old-hashed',
      emailOwnerUnverified,
      resetPasswordToken: 'hashed-token',
      resetPasswordExpire: new Date(Date.now() + 60_000),
      emailConfirmed: false,
      roles: ['user', 'child'],
      parents: ['parent-1'] as string[],
      set: vi.fn((field: string, value: string[]) => {
        if (field === 'parents') user.parents = value;
      }),
      save: vi.fn(async () => {}),
    };
    // Mirror the Mongoose array helper the controller uses on roles.
    Object.defineProperty(user.roles, 'pull', {
      value: (role: string) => {
        user.roles = user.roles.filter((r) => r !== role);
      },
    });
    return user;
  };

  it('drops parent links when a flagged account (email set by someone else) is recovered', async () => {
    // A parent changed the account's email to the victim's address; the victim recovers it via reset.
    const user = makeLinkedUser(true);

    const next = await runReset(user);

    expect(next).not.toHaveBeenCalled();
    expect(removeUserConnections).toHaveBeenCalledWith(user, 'parents');
    expect(user.parents).toEqual([]);
    expect(user.roles).toEqual(['user']);
    expect(user.emailOwnerUnverified).toBeUndefined();
    expect(user.save).toHaveBeenCalledTimes(1);
  });

  it('keeps parent links on an activating tethered child and ends its activation', async () => {
    const user = makeLinkedUser();
    user.activationPending = true;

    const next = await runReset(user);

    expect(next).not.toHaveBeenCalled();
    expect(removeUserConnections).not.toHaveBeenCalled();
    expect(user.parents).toEqual(['parent-1']);
    expect(user.roles).toEqual(['user', 'child']);
    expect(user.emailConfirmed).toBe(true);
    expect(user.activationPending).toBeUndefined();
  });
});
