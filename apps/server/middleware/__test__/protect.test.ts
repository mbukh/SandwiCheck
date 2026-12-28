import { ROLE } from '@sandwicheck/shared';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import User from '../../models/UserModel.ts';
import { isIssuedBeforePasswordChange, protect } from '../authMiddleware.ts';

const TEST_SECRET = 'protect-test-secret';

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const signToken = (id: string, iat: number): string => jwt.sign({ id, iat }, TEST_SECRET, { expiresIn: '30d' });

const mockUserLookup = (user: Record<string, unknown>): void => {
  vi.spyOn(User, 'findById').mockReturnValue({
    select: () => Promise.resolve(user),
  } as never);
};

const invokeProtect = async (token: string): Promise<ReturnType<typeof vi.fn>> => {
  const req = { headers: { authorization: `Bearer ${token}` }, cookies: {} } as unknown as Request;
  const res = {} as Response;
  const next = vi.fn();
  await protect(req, res, next);
  return next;
};

describe('isIssuedBeforePasswordChange', () => {
  it('passes when the user never changed their password', () => {
    expect(isIssuedBeforePasswordChange({ iat: nowSeconds() })).toBe(false);
  });

  it('revokes a token issued before the change', () => {
    const changedAt = new Date();
    expect(isIssuedBeforePasswordChange({ iat: nowSeconds() - 3600 }, changedAt)).toBe(true);
  });

  it('passes a token issued after the change', () => {
    const changedAt = new Date(Date.now() - 60_000);
    expect(isIssuedBeforePasswordChange({ iat: nowSeconds() }, changedAt)).toBe(false);
  });

  it('passes a token signed within the same second as the (1s-backdated) change', () => {
    // pre-save stamps passwordChangedAt = saveTime - 1000; iat is floor(saveTime/1000)
    const saveTime = Date.now();
    const changedAt = new Date(saveTime - 1000);
    expect(isIssuedBeforePasswordChange({ iat: Math.floor(saveTime / 1000) }, changedAt)).toBe(false);
  });

  it('treats a token with no iat as issued before any change', () => {
    expect(isIssuedBeforePasswordChange({}, new Date())).toBe(true);
  });
});

describe('protect middleware password-change revocation', () => {
  beforeAll(() => {
    process.env.JWT_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects a token issued before the last password change with a 401', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mockUserLookup({ roles: ['user'], passwordChangedAt: new Date() });

    const staleToken = signToken(userId, nowSeconds() - 3600);
    const next = await invokeProtect(staleToken);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
  });

  it('accepts a token issued after the last password change', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mockUserLookup({ roles: ['user'], passwordChangedAt: new Date(Date.now() - 3_600_000) });

    const freshToken = signToken(userId, nowSeconds());
    const next = await invokeProtect(freshToken);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
  });

  it('accepts tokens for users who never changed their password', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mockUserLookup({ roles: ['user'] });

    const token = signToken(userId, nowSeconds());
    const next = await invokeProtect(token);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
  });
});

describe('protect middleware child session parent link', () => {
  interface MockUser {
    _id: mongoose.Types.ObjectId;
    roles: string[];
    parents: mongoose.Types.ObjectId[];
    children: mongoose.Types.ObjectId[];
  }

  const makeUser = (overrides: Partial<MockUser> = {}): MockUser => ({
    _id: new mongoose.Types.ObjectId(),
    roles: [ROLE.user],
    parents: [],
    children: [],
    ...overrides,
  });

  // Each findById resolves the document stored under that id, like the real query would.
  const mockUsers = (...users: MockUser[]): void => {
    vi.spyOn(User, 'findById').mockImplementation(
      (id: unknown) =>
        ({ select: () => Promise.resolve(users.find((user) => user._id.equals(String(id))) ?? null) }) as never,
    );
  };

  const tokenFor = (user: MockUser): string => signToken(user._id.toString(), nowSeconds());

  const invokeWith = async (reqInit: {
    cookies?: Record<string, string>;
    authorization?: string;
  }): Promise<{
    req: Request;
    res: Response & { clearCookie: ReturnType<typeof vi.fn> };
    next: ReturnType<typeof vi.fn>;
  }> => {
    const req = {
      headers: reqInit.authorization ? { authorization: reqInit.authorization } : {},
      cookies: reqInit.cookies ?? {},
    } as unknown as Request;
    const res = { clearCookie: vi.fn() } as unknown as Response & { clearCookie: ReturnType<typeof vi.fn> };
    const next = vi.fn();
    await protect(req, res, next);
    return { req, res, next };
  };

  /** A parent and child linked on both sides, as createUserParentsConnections leaves them. */
  const linkedPair = (): { parent: MockUser; child: MockUser } => {
    const parent = makeUser({ roles: [ROLE.user, ROLE.parent] });
    const child = makeUser({ roles: [ROLE.user, ROLE.child], parents: [parent._id] });
    parent.children.push(child._id);
    return { parent, child };
  };

  beforeAll(() => {
    process.env.JWT_SECRET = TEST_SECRET;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('lets a linked parent act as the child', async () => {
    const { parent, child } = linkedPair();
    mockUsers(parent, child);

    const { req, res, next } = await invokeWith({ cookies: { token: tokenFor(parent), childToken: tokenFor(child) } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
    expect(req.user?._id).toBe(child._id);
    expect(req.parentUser?._id).toBe(parent._id);
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('rejects the child session once its only parent unlinked it (child role already removed)', async () => {
    const { parent, child } = linkedPair();
    // removeUserConnections state after the last unlink: both sides pulled, child role pulled.
    parent.children = [];
    child.parents = [];
    child.roles = [ROLE.user];
    mockUsers(parent, child);

    const { res, next } = await invokeWith({ cookies: { token: tokenFor(parent), childToken: tokenFor(child) } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
    expect(res.clearCookie).toHaveBeenCalledWith('childToken', expect.anything());
  });

  it('rejects an unlinked parent while the child keeps another parent', async () => {
    const { parent, child } = linkedPair();
    const otherParent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [child._id] });
    parent.children = [];
    child.parents = [otherParent._id];
    mockUsers(parent, otherParent, child);

    const { next } = await invokeWith({ cookies: { token: tokenFor(parent), childToken: tokenFor(child) } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
  });

  it("rejects a different parent's valid token combined with the child's token", async () => {
    const { parent, child } = linkedPair();
    const strangerParent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [new mongoose.Types.ObjectId()] });
    mockUsers(parent, strangerParent, child);

    const { next } = await invokeWith({
      cookies: { token: tokenFor(strangerParent), childToken: tokenFor(child) },
    });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
  });

  it('rejects an unlinked parent on the Bearer "<parent> <child>" form too', async () => {
    const { parent, child } = linkedPair();
    child.parents = [];
    mockUsers(parent, child);

    const { next } = await invokeWith({ authorization: `Bearer ${tokenFor(parent)} ${tokenFor(child)}` });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
  });

  it('leaves a regular single-token login unaffected', async () => {
    // A child that signs in with its own password sends only `token`.
    const { parent, child } = linkedPair();
    mockUsers(parent, child);

    const { req, res, next } = await invokeWith({ cookies: { token: tokenFor(child) } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]).toBeUndefined();
    expect(req.user?._id).toBe(child._id);
    expect(req.parentUser).toBeUndefined();
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('rejects a childToken sent without a parent token', async () => {
    const { parent, child } = linkedPair();
    mockUsers(parent, child);

    const { next } = await invokeWith({ cookies: { childToken: tokenFor(child) } });

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0]?.[0]?.status).toBe(401);
  });
});
