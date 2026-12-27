import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getPasswordLengthProblem } from '@sandwicheck/shared';
import bcrypt from 'bcryptjs';
import createHttpError from 'http-errors';
import type { UserDocument } from '#models/UserModel.ts';
import logger from './logger.ts';

const derive = promisify(argon2);

// The settings OWASP recommends for Argon2id. They are saved with every hash, so they can change later.
const MEMORY_KIB = 19_456;
const PASSES = 2;
const LANES = 1;
const HASH_FORMAT = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/;

const toText = (bytes: Buffer): string => bytes.toString('base64').replaceAll('=', '');

const computeHash = (password: string, salt: Buffer, memory: number, passes: number, lanes: number): Promise<Buffer> =>
  // The same letter can be typed in more than one way: NFC makes them equal.
  derive('argon2id', {
    message: password.normalize('NFC'),
    nonce: salt,
    memory,
    passes,
    parallelism: lanes,
    tagLength: 32,
  });

const format = (salt: Buffer, hash: Buffer): string =>
  `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${LANES}$${toText(salt)}$${toText(hash)}`;

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  return format(salt, await computeHash(password, salt, MEMORY_KIB, PASSES, LANES));
};

// Match no password but cost as much as real hashes.
const DUMMY_HASH = format(Buffer.alloc(16), Buffer.alloc(32));
const getOldDummyHash = (): string => {
  const rounds = process.env.BCRYPT_SALT_ROUNDS || '10';
  return `$2b$${rounds.padStart(2, '0')}$${'.'.repeat(53)}`;
};

const matches = async (typed: string, saved: string): Promise<boolean> => {
  const [, memory, passes, lanes, salt, hash] = HASH_FORMAT.exec(saved) ?? [];
  if (!salt || !hash) {
    return false;
  }
  const computed = await computeHash(typed, Buffer.from(salt, 'base64'), Number(memory), Number(passes), Number(lanes));
  const expected = Buffer.from(hash, 'base64');
  return computed.length === expected.length && timingSafeEqual(computed, expected);
};

/** `outdated`: the right password, but saved in the old way. It proves who it is, but has to be replaced. */
export type PasswordCheck = 'right' | 'outdated' | 'wrong';

/**
 * Check a typed password. Pass `null` when no account was found: the same work is done and the answer is `wrong`.
 * Every check costs one Argon2 and one bcrypt hash, so its time tells nothing about the account.
 */
export const checkPassword = async (user: UserDocument | null, typed: string): Promise<PasswordCheck> => {
  const saved = user?.password ?? '';
  const isOld = saved.startsWith('$2');

  const [isRight, isRightOld] = await Promise.all([
    matches(typed, HASH_FORMAT.test(saved) ? saved : DUMMY_HASH),
    bcrypt.compare(typed, isOld ? saved : getOldDummyHash()),
  ]);

  if (isOld) {
    return isRightOld ? 'outdated' : 'wrong';
  }
  return isRight ? 'right' : 'wrong';
};

/**
 * Whether a password is known from a data leak. Only the first 5 characters of its SHA-1 hash leave the server; the
 * answer lists all known hashes that begin with them. Without an answer the password is allowed.
 */
const isLeaked = async (password: string): Promise<boolean> => {
  const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
  try {
    const reply = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      // Fills the answer up with made-up hashes (count 0), so its size tells nothing.
      headers: { 'Add-Padding': 'true' },
      signal: AbortSignal.timeout(2000),
    });
    if (!reply.ok) {
      throw new Error(`Status ${reply.status}`);
    }
    const lines = await reply.text();
    const found = lines.split('\n').find((line) => line.startsWith(`${hash.slice(5)}:`));
    return Number(found?.split(':')[1] ?? 0) > 0;
  } catch (error) {
    logger.warn('Could not check a new password against known leaks', { error: (error as Error).message });
    return false;
  }
};

/** Refuse a new password that is easy to guess, and say why. */
export const assertGoodPassword = async (password: string, owner: { name?: string; email?: string }): Promise<void> => {
  const lengthProblem = getPasswordLengthProblem(password);
  if (lengthProblem) {
    throw createHttpError.BadRequest(lengthProblem);
  }
  const guesses = [owner.name, owner.email, owner.email?.split('@')[0], 'sandwicheck'];
  if (guesses.some((guess) => guess?.toLowerCase() === password.toLowerCase())) {
    throw createHttpError.BadRequest(
      'This password is too easy to guess. Do not use your name, your email or our name',
    );
  }
  if (await isLeaked(password)) {
    throw createHttpError.BadRequest('This password is known from a data leak, so it is not safe. Choose another one');
  }
};
