import { Hono } from 'hono';
import { ROLE } from '@sandwicheck/shared';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import User from '../../models/UserModel.ts';
import type { Actor, AppEnv } from '../../types/app.ts';
import { isIssuedBeforePasswordChange, protect } from '../authMiddleware.ts';
import errorHandler from '../errorHandler.ts';

vi.mock(import('../../utils/logger.ts'), async (importOriginal) => ({
  ...(await importOriginal()),
  default: { error: vi.fn() } as never,
}));

const TEST_SECRET = 'protect-test-secret';

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

const signToken = (id: string, iat: number): string => jwt.sign({ id, iat }, TEST_SECRET, { expiresIn: '30d' });

const mockUserLookup = (user: Record<string, unknown>): void => {
  vi.spyOn(User, 'findById').mockReturnValue({
    select: () => Promise.resolve(user),
  } as never);
};

/** Sends a request through protect. `actor` stays empty when it was refused. */
const send = async (headers: Record<string, string>): Promise<{ status: number; actor?: Actor; setCookie: string }> => {
  let actor: Actor | undefined;
  const app = new Hono<AppEnv>();
  app.onError(errorHandler);
  app.get('*', protect, (c) => {
    actor = c.get('actor');
    return c.body(null);
  });
  const res = await app.request('/', { headers });
  return { status: res.status, actor, setCookie: res.headers.get('set-cookie') ?? '' };
};

const invokeProtect = (token: string): ReturnType<typeof send> => send({ Authorization: `Bearer ${token}` });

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
    const { status } = await invokeProtect(staleToken);

    expect(status).toBe(401);
  });

  it('accepts a token issued after the last password change', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mockUserLookup({ roles: ['user'], passwordChangedAt: new Date(Date.now() - 3_600_000) });

    const freshToken = signToken(userId, nowSeconds());
    const { status } = await invokeProtect(freshToken);

    expect(status).toBe(200);
  });

  it('accepts tokens for users who never changed their password', async () => {
    const userId = new mongoose.Types.ObjectId().toString();
    mockUserLookup({ roles: ['user'] });

    const token = signToken(userId, nowSeconds());
    const { status } = await invokeProtect(token);

    expect(status).toBe(200);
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

  const sendCookies = (cookies: Record<string, string>): ReturnType<typeof send> =>
    send({
      Cookie: Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; '),
    });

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

    const { status, actor, setCookie } = await sendCookies({ token: tokenFor(parent), childToken: tokenFor(child) });

    expect(status).toBe(200);
    expect(actor?.user._id).toBe(child._id);
    expect(actor?.parentUser?._id).toBe(parent._id);
    expect(setCookie).toBe('');
  });

  it('rejects the child session once its only parent unlinked it (child role already removed)', async () => {
    const { parent, child } = linkedPair();
    // removeUserConnections state after the last unlink: both sides pulled, child role pulled.
    parent.children = [];
    child.parents = [];
    child.roles = [ROLE.user];
    mockUsers(parent, child);

    const { status, setCookie } = await sendCookies({ token: tokenFor(parent), childToken: tokenFor(child) });

    expect(status).toBe(401);
    expect(setCookie).toMatch(/^childToken=;.*Max-Age=0/);
  });

  it('rejects an unlinked parent while the child keeps another parent', async () => {
    const { parent, child } = linkedPair();
    const otherParent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [child._id] });
    parent.children = [];
    child.parents = [otherParent._id];
    mockUsers(parent, otherParent, child);

    const { status } = await sendCookies({ token: tokenFor(parent), childToken: tokenFor(child) });

    expect(status).toBe(401);
  });

  it("rejects a different parent's valid token combined with the child's token", async () => {
    const { parent, child } = linkedPair();
    const strangerParent = makeUser({ roles: [ROLE.user, ROLE.parent], children: [new mongoose.Types.ObjectId()] });
    mockUsers(parent, strangerParent, child);

    const { status } = await sendCookies({ token: tokenFor(strangerParent), childToken: tokenFor(child) });

    expect(status).toBe(401);
  });

  it('rejects an unlinked parent on the Bearer "<parent> <child>" form too', async () => {
    const { parent, child } = linkedPair();
    child.parents = [];
    mockUsers(parent, child);

    const { status } = await invokeProtect(`${tokenFor(parent)} ${tokenFor(child)}`);

    expect(status).toBe(401);
  });

  it('leaves a regular single-token login unaffected', async () => {
    // A child that signs in with its own password sends only `token`.
    const { parent, child } = linkedPair();
    mockUsers(parent, child);

    const { status, actor, setCookie } = await sendCookies({ token: tokenFor(child) });

    expect(status).toBe(200);
    expect(actor?.user._id).toBe(child._id);
    expect(actor?.parentUser).toBeUndefined();
    expect(setCookie).toBe('');
  });

  it('rejects a childToken sent without a parent token', async () => {
    const { parent, child } = linkedPair();
    mockUsers(parent, child);

    const { status } = await sendCookies({ childToken: tokenFor(child) });

    expect(status).toBe(401);
  });
});
