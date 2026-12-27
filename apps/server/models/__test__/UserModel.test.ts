import { afterEach, describe, expect, it, vi } from 'vitest';
import User from '../UserModel.ts';

type Update = Parameters<typeof User.collection.updateOne>;

const spyOnDatabase = (): Update[] => {
  const updates: Update[] = [];
  vi.spyOn(User.collection, 'updateOne').mockImplementation(async (...args) => {
    updates.push(args);
    return { acknowledged: true, matchedCount: 1, modifiedCount: 1, upsertedCount: 0, upsertedId: null };
  });
  return updates;
};

const readUser = (fields: object): InstanceType<typeof User> =>
  User.hydrate({ _id: 'a'.repeat(24), name: 'Some Person', email: 'old@example.com', password: 'hash', ...fields });

describe('saving a user whose email may have changed since it was read', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('takes back every proof of the old address, also one that came in the meantime', async () => {
    const updates = spyOnDatabase();
    const user = readUser({ emailConfirmed: false, emailOwnerUnverified: true });

    user.email = 'new@example.com';
    await user.save();

    expect(updates[0]?.[1]).toMatchObject({
      $set: { email: 'new@example.com', emailConfirmed: false, emailOwnerUnverified: true },
      $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 },
    });
  });

  it('confirms the email only while the account still has it', async () => {
    const updates = spyOnDatabase();
    const user = readUser({ emailConfirmed: false });

    user.emailConfirmed = true;
    await user.save();

    expect(updates[0]?.[0]).toMatchObject({ email: 'old@example.com' });
  });
});
