import { sanitize, xss } from 'express-xss-sanitizer';
import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserDocument } from '#models/UserModel.ts';

const stored = { _id: 'user-id', password: '' };

vi.mock('#models/UserModel.ts', () => ({
  default: {
    updateOne: vi.fn(async (filter: { password: string }, update: { $set: { password: string } }) => {
      if (filter.password === stored.password) {
        stored.password = update.$set.password;
      }
    }),
  },
}));

const { default: User } = await import('#models/UserModel.ts');
const { PASSWORD_FIELDS, verifyPassword } = await import('../passwords.ts');

const user = stored as unknown as UserDocument;
const saveInOldForm = async (typed: string): Promise<void> => {
  stored.password = await bcrypt.hash(String(sanitize(typed)), 4);
};

beforeEach(() => {
  vi.stubEnv('BCRYPT_SALT_ROUNDS', '4');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('verifyPassword', () => {
  it('accepts the right password and keeps its hash', async () => {
    stored.password = await bcrypt.hash('salt&pepper1', 4);
    const before = stored.password;

    expect(await verifyPassword(user, 'salt&pepper1')).toBe(true);
    expect(await verifyPassword(user, 'salt&pepper2')).toBe(false);
    expect(stored.password).toBe(before);
  });

  it.each(['salt&pepper1', 'a > b < c', 'hello<world99', 'caf&eacute;1'])(
    'accepts %s saved in its old form, then keeps a hash of the full text',
    async (typed) => {
      await saveInOldForm(typed);

      expect(await verifyPassword(user, typed)).toBe(true);
      expect(await bcrypt.compare(typed, stored.password)).toBe(true);
      expect(await verifyPassword(user, typed)).toBe(true);
      expect(User.updateOne).toHaveBeenCalledTimes(1);
    },
  );

  it('stops accepting a cut password once its owner has logged in', async () => {
    await saveInOldForm('hello<world99');
    await verifyPassword(user, 'hello<world99');

    expect(await verifyPassword(user, 'hello')).toBe(false);
    expect(await verifyPassword(user, 'hello<anything')).toBe(false);
  });

  it('never accepts a different ending of a password that was saved in full', async () => {
    stored.password = await bcrypt.hash('hello<world99', 4);

    expect(await verifyPassword(user, 'hello<anything')).toBe(false);
    expect(await verifyPassword(user, 'hello')).toBe(false);
  });

  it.each(['plain-password', 'salt&pepper1', 'hello<world99'])(
    'does the same work for %s whether or not the account exists or has a password',
    async (typed) => {
      stored.password = await bcrypt.hash('something else', 4);
      const compare = vi.spyOn(bcrypt, 'compare');
      const costs: string[][] = [];

      for (const account of [user, null, { _id: 'no-password' } as unknown as UserDocument]) {
        compare.mockClear();
        expect(await verifyPassword(account, typed)).toBe(false);
        costs.push(compare.mock.calls.map(([, hash]) => hash.slice(0, 7)));
      }

      expect(costs[1]).toEqual(costs[0]);
      expect(costs[2]).toEqual(costs[0]);
      expect(costs[0]?.every((prefix) => prefix === '$2b$04$')).toBe(true);
    },
  );
});

describe('PASSWORD_FIELDS', () => {
  it('lets xss() clean everything but the passwords', () => {
    const body = { name: 'Tom<script>x</script>', password: 'a&b<c', oldPassword: 'a&b<c', newPassword: 'a&b<c' };
    const req = { body, query: {} } as unknown as Request;

    xss({ allowedKeys: PASSWORD_FIELDS })(req, {} as Response, vi.fn());

    expect(req.body).toEqual({ name: 'Tom', password: 'a&b<c', oldPassword: 'a&b<c', newPassword: 'a&b<c' });
  });
});
