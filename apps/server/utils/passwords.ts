import { sanitize } from 'express-xss-sanitizer';
import bcrypt from 'bcryptjs';
import User, { type UserDocument } from '#models/UserModel.ts';

// Request fields that must reach bcrypt exactly as typed, so the xss() middleware skips them.
export const PASSWORD_FIELDS = ['password', 'oldPassword', 'newPassword'];

const getSaltRounds = (): number => Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10);

// Matches no password but costs as much as a real hash, so an unknown email is not answered faster than a known one.
const getDummyHash = (): string => `$2b$${String(getSaltRounds()).padStart(2, '0')}$${'.'.repeat(53)}`;

/**
 * Check a typed password. Pass `null` when no account was found: the same work is done and the result is false.
 *
 * Passwords used to go through xss() before hashing: `salt&pepper` was saved as the hash of `salt&amp;pepper`,
 * `hello<world` as the hash of `hello`. Such a password is accepted in its old form once, then the hash is replaced
 * by one of the full text. The owner loses nothing by it: whoever knows `hello` could already log in with just that.
 * The number of checks depends only on the typed text, never on the account.
 */
export const verifyPassword = async (user: UserDocument | null, typed: string): Promise<boolean> => {
  const hash = user?.password || getDummyHash();

  if (await bcrypt.compare(typed, hash)) {
    return true;
  }

  const oldForm = String(sanitize(typed));
  if (oldForm === typed || !(await bcrypt.compare(oldForm, hash)) || !user) {
    return false;
  }

  // Not user.save(): its hook would stamp passwordChangedAt and log the user out on their other devices.
  await User.updateOne(
    { _id: user._id, password: hash },
    { $set: { password: await bcrypt.hash(typed, getSaltRounds()) } },
  );
  return true;
};
