import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#models/UserModel.ts', () => ({ default: { findById: vi.fn(), findOne: vi.fn() } }));
vi.mock('#models/SandwichModel.ts', () => ({ default: { updateMany: vi.fn() } }));
vi.mock('bcryptjs', () => ({ default: { hash: vi.fn(async () => 'hashed') } }));
vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('#utils/mailer.ts', () => ({ default: vi.fn(async () => {}) }));
vi.mock('#utils/fileUtils.ts', () => ({ removeFile: vi.fn(), saveBufferToFile: vi.fn(async () => true) }));
vi.mock('#utils/hashAndTokens.ts', () => ({
  generateResetPasswordToken: vi.fn(() => 'raw-token'),
  hashToken: vi.fn(() => 'hashed-token'),
}));
vi.mock('#utils/manageUserConnections.ts', () => ({ removeUserConnections: vi.fn() }));
vi.mock('#constants/mailing.ts', () => ({
  generateChildActivationHtml: vi.fn(() => '<html>'),
  generateChildActivationText: vi.fn(() => 'text'),
  generateEmailConfirmationHtml: vi.fn(() => '<html>'),
  generateEmailConfirmationText: vi.fn(() => 'text'),
}));

const { updateUser } = await import('../usersController.ts');
const { default: User } = await import('#models/UserModel.ts');
const { default: sendEmail } = await import('#utils/mailer.ts');

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const makeRes = (): { res: Response; status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> } => {
  const status = vi.fn();
  const json = vi.fn();
  const res = { status, json } as unknown as Response;
  status.mockReturnValue(res);
  json.mockReturnValue(res);
  return { res, status, json };
};

describe('updateUser email handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects a taken email with a neutral message (no value reflected)', async () => {
    vi.mocked(User.findById).mockResolvedValue({
      _id: 'u1',
      email: 'old@example.com',
      name: 'Old',
      save: vi.fn(),
    });
    // Some other account already owns the requested address.
    vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve({ _id: 'someone-else' }) } as never);

    const { res, status } = makeRes();
    const req = { params: { userId: 'u1' }, body: { email: 'TAKEN@Example.com' } } as unknown as Request;
    const next = vi.fn();

    updateUser(req, res, next);
    await flush();

    // Pre-check queries the normalized email and excludes the user's own id.
    expect(User.findOne).toHaveBeenCalledWith({ email: 'taken@example.com', _id: { $ne: 'u1' } });
    const error = next.mock.calls[0]?.[0] as { status?: number; message?: string } | undefined;
    expect(error?.status).toBe(400);
    expect(error?.message).toBe('Unable to update to that email address');
    expect(status).not.toHaveBeenCalled();
  });

  it('treats an own-email casing change as a no-op (no dup check, no re-confirmation)', async () => {
    const user = {
      _id: 'u1',
      email: 'self@example.com',
      name: 'Self',
      emailConfirmed: true,
      save: vi.fn(async () => user),
    };
    vi.mocked(User.findById).mockResolvedValue(user);

    const { res, status } = makeRes();
    const req = { params: { userId: 'u1' }, body: { email: 'SELF@Example.com' } } as unknown as Request;
    const next = vi.fn();

    updateUser(req, res, next);
    await flush();

    expect(User.findOne).not.toHaveBeenCalled();
    expect(user.email).toBe('self@example.com');
    expect(user.emailConfirmed).toBe(true);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(200);
  });

  it('flags a changed email so its confirmation needs the account password', async () => {
    // Whoever sets the new address may not own it: the password and parent links stay theirs.
    const user = {
      _id: 'u1',
      email: 'old@example.com',
      name: 'Self',
      emailConfirmed: true,
      emailOwnerUnverified: undefined as boolean | undefined,
      save: vi.fn(async () => user),
    };
    vi.mocked(User.findById).mockResolvedValue(user);
    vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(null) } as never);

    const { res, status } = makeRes();
    const req = { params: { userId: 'u1' }, body: { email: 'new@example.com' } } as unknown as Request;
    const next = vi.fn();

    updateUser(req, res, next);
    await flush();

    expect(user.email).toBe('new@example.com');
    expect(user.emailConfirmed).toBe(false);
    expect(user.emailOwnerUnverified).toBe(true);
    expect(status).toHaveBeenCalledWith(200);
  });

  it('does not flag a tethered child activation (the child sets a password through the reset link)', async () => {
    const user = {
      _id: 'kid1',
      name: 'Kid',
      isTetheredChild: true as boolean | undefined,
      parents: [],
      emailConfirmed: false,
      emailOwnerUnverified: undefined as boolean | undefined,
      activationPending: undefined as boolean | undefined,
      save: vi.fn(async () => user),
    };
    vi.mocked(User.findById).mockResolvedValue(user);
    vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(null) } as never);

    const { res, status } = makeRes();
    const req = { params: { userId: 'kid1' }, body: { email: 'kid@example.com' } } as unknown as Request;
    const next = vi.fn();

    updateUser(req, res, next);
    await flush();

    expect(user.isTetheredChild).toBeUndefined();
    expect(user.emailOwnerUnverified).toBeUndefined();
    expect(user.activationPending).toBe(true);
    expect(status).toHaveBeenCalledWith(200);
  });

  it('re-sends the activation invite when a parent fixes the email of a child not yet activated', async () => {
    // First email went to a typo; the child never set a password, so this is still an activation.
    const user = {
      _id: 'kid1',
      name: 'Kid',
      email: 'kid@exmaple.com',
      parents: [],
      emailConfirmed: false,
      activationPending: true as boolean | undefined,
      emailOwnerUnverified: undefined as boolean | undefined,
      password: 'random-hash',
      resetPasswordToken: undefined as string | undefined,
      save: vi.fn(async () => user),
    };
    vi.mocked(User.findById).mockResolvedValue(user);
    vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(null) } as never);

    const { res, status } = makeRes();
    const req = { params: { userId: 'kid1' }, body: { email: 'kid@example.com' } } as unknown as Request;
    const next = vi.fn();

    updateUser(req, res, next);
    await flush();

    expect(user.email).toBe('kid@example.com');
    expect(user.emailOwnerUnverified).toBeUndefined();
    expect(user.activationPending).toBe(true);
    // A fresh reset link lets the child set a password; the email is the activation invite, not a bare confirmation.
    expect(user.resetPasswordToken).toBe('hashed-token');
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Activate your SandwiCheck account' }));
    expect(status).toHaveBeenCalledWith(200);
  });

  it('flags an email change once the child has set a password (marker cleared)', async () => {
    const user = {
      _id: 'kid1',
      name: 'Kid',
      email: 'kid@example.com',
      parents: [],
      emailConfirmed: true,
      emailOwnerUnverified: undefined as boolean | undefined,
      resetPasswordToken: undefined as string | undefined,
      save: vi.fn(async () => user),
    };
    vi.mocked(User.findById).mockResolvedValue(user);
    vi.mocked(User.findOne).mockReturnValue({ select: () => Promise.resolve(null) } as never);

    const { res } = makeRes();
    const req = { params: { userId: 'kid1' }, body: { email: 'other@example.com' } } as unknown as Request;

    updateUser(req, res, vi.fn());
    await flush();

    expect(user.emailOwnerUnverified).toBe(true);
    expect(user.resetPasswordToken).toBeUndefined();
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Email Confirmation' }));
  });
});

describe('updateUser diet of a child', () => {
  const id = (value: string): { equals: (other: { value: string }) => boolean; value: string } => ({
    value,
    equals: (other) => other.value === value,
  });
  const kidId = id('kid1');
  const parentId = id('parent1');

  interface Kid {
    _id: object;
    parents: object[];
    name: string;
    dietaryPreferences: string[];
    canChangeDiet?: boolean;
    save: () => Promise<unknown>;
  }

  const makeKid = (fields: object): Kid => {
    const kid: Kid = {
      name: 'Kid',
      dietaryPreferences: ['kosher'],
      save: vi.fn(async () => kid),
      _id: kidId,
      parents: [parentId],
      ...fields,
    };
    vi.mocked(User.findById).mockResolvedValue(kid);
    return kid;
  };

  /** Sends an update of the child and returns the status of the refusal, if any. */
  const update = async (request: object, body: object): Promise<number | undefined> => {
    const next = vi.fn();
    updateUser({ params: { userId: 'kid1' }, body, ...request } as unknown as Request, makeRes().res, next);
    await flush();
    return (next.mock.calls[0]?.[0] as { status?: number } | undefined)?.status;
  };

  const asKid = { user: { _id: kidId } };
  const asParent = { user: { _id: parentId } };
  const asParentLoggedInAsKid = { ...asKid, parentUser: { _id: parentId } };

  it('may be changed by the child once a parent allowed it', async () => {
    const kid = makeKid({ canChangeDiet: true });

    expect(await update(asKid, { dietaryPreferences: [] })).toBeUndefined();
    expect(kid.dietaryPreferences).toEqual([]);
    expect(kid.save).toHaveBeenCalled();
  });

  it.each([
    ['the child by default', asKid, {}],
    ['the child when a parent said no', asKid, { canChangeDiet: false }],
    ['a parent logged in as the child', asParentLoggedInAsKid, {}],
  ])('is refused to %s, with nothing saved', async (_who, request, fields) => {
    const kid = makeKid(fields);

    expect(await update(request, { name: 'New name', dietaryPreferences: [] })).toBe(403);
    expect(kid.dietaryPreferences).toEqual(['kosher']);
    expect(kid.name).toBe('Kid');
    expect(kid.save).not.toHaveBeenCalled();
  });

  it('leaves the rest of the profile to the child', async () => {
    const kid = makeKid({});

    expect(await update(asKid, { name: 'New name' })).toBeUndefined();
    expect(kid.name).toBe('New name');
  });

  it('is changed, opened to the child and closed again by a parent', async () => {
    const kid = makeKid({});

    expect(await update(asParent, { dietaryPreferences: ['vegan'], canChangeDiet: true })).toBeUndefined();
    expect(kid).toMatchObject({ dietaryPreferences: ['vegan'], canChangeDiet: true });

    expect(await update(asParent, { dietaryPreferences: ['halal'], canChangeDiet: false })).toBeUndefined();
    expect(kid).toMatchObject({ dietaryPreferences: ['halal'], canChangeDiet: false });
  });

  it('cannot be opened by the child', async () => {
    const kid = makeKid({});

    expect(await update(asKid, { canChangeDiet: true })).toBe(403);
    expect(kid.canChangeDiet).toBeUndefined();
  });

  it('is up to a child without a parent', async () => {
    const kid = makeKid({ parents: [] });

    expect(await update(asKid, { dietaryPreferences: ['vegan'] })).toBeUndefined();
    expect(kid.dietaryPreferences).toEqual(['vegan']);
  });
});
