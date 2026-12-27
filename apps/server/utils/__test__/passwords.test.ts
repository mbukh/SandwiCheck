import { argon2Sync, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserDocument } from '#models/UserModel.ts';

vi.mock('#utils/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { default: logger } = await import('#utils/logger.ts');
const { assertGoodPassword, checkPassword, hashPassword } = await import('../passwords.ts');

const withHash = (password?: string): UserDocument => ({ _id: 'user-id', password }) as unknown as UserDocument;

beforeEach(() => {
  vi.stubEnv('BCRYPT_SALT_ROUNDS', '4');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('checkPassword', () => {
  it.each(['correct horse', 'salt&pepper1', 'hello<world99', 'пароль-סיסמה-🥪', ' spaces kept '])(
    'accepts only the full text of %s',
    async (password) => {
      const user = withHash(await hashPassword(password));
      expect(await checkPassword(user, password)).toBe('right');
      for (const other of [password.slice(0, -1), `${password}x`, password.trim().toUpperCase(), '']) {
        expect(await checkPassword(user, other), other).toBe('wrong');
      }
    },
  );

  it('does not cut long passwords', async () => {
    const user = withHash(await hashPassword(`${'x'.repeat(100)}1`));
    expect(await checkPassword(user, `${'x'.repeat(100)}2`)).toBe('wrong');
  });

  it('accepts the same letter typed in another way', async () => {
    const user = withHash(await hashPassword('caf\u00E9-password'));
    expect(await checkPassword(user, 'cafe\u0301-password')).toBe('right');
  });

  it('saves the same password differently every time', async () => {
    expect(await hashPassword('correct horse')).not.toBe(await hashPassword('correct horse'));
  });

  it('reads hashes with other settings, in case ours change', async () => {
    const nonce = Buffer.from('sixteen byte slt');
    const settings = { message: 'correct horse', nonce, memory: 8192, passes: 1, parallelism: 1, tagLength: 32 };
    const [salt, hash] = [nonce, argon2Sync('argon2id', settings)].map((bytes) =>
      bytes.toString('base64').replaceAll('=', ''),
    );
    const user = withHash(`$argon2id$v=19$m=8192,t=1,p=1$${salt}$${hash}`);
    expect(await checkPassword(user, 'correct horse')).toBe('right');
    expect(await checkPassword(user, 'wrong horse')).toBe('wrong');
  });

  it('costs one bcrypt check for every kind of account', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    const accounts = [null, withHash(), withHash(await hashPassword('x')), withHash(await bcrypt.hash('x', 4))];
    for (const account of accounts) {
      compare.mockClear();
      await checkPassword(account, 'anything');
      expect(compare.mock.calls.map(([, hash]) => hash.slice(0, 7))).toEqual(['$2b$04$']);
    }
  });

  it('calls a right password with a bcrypt hash outdated', async () => {
    const user = withHash(await bcrypt.hash('correct horse', 4));
    expect(await checkPassword(user, 'correct horse')).toBe('outdated');
    expect(await checkPassword(user, 'wrong horse')).toBe('wrong');
  });

  it('is wrong without an account or a password, also for what the placeholder hashes could hide', async () => {
    for (const typed of ['', 'anything', '\0'.repeat(16)]) {
      expect(await checkPassword(null, typed)).toBe('wrong');
      expect(await checkPassword(withHash(), typed)).toBe('wrong');
    }
  });
});

describe('assertGoodPassword', () => {
  const OWNER = { name: 'Moe Sandwich', email: 'moe.sandwich@example.com' };
  const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex').toUpperCase();
  const answer = (body: string): ReturnType<typeof vi.fn> => {
    const fetch = vi.fn(async (_url: string) => new Response(body));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  it('sends only the first 5 characters of the hash', async () => {
    const fetch = answer('');
    await assertGoodPassword('a-good-password', OWNER);
    const hash = sha1('a-good-password');
    expect(fetch.mock.calls[0]?.[0]).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
    expect(JSON.stringify(fetch.mock.calls)).not.toContain(hash.slice(5));
  });

  it('refuses a leaked password, but not a made-up entry of the answer', async () => {
    const rest = sha1('a-good-password').slice(5);
    answer(`0000:7\r\n${rest}:3\r\n`);
    await expect(assertGoodPassword('a-good-password', OWNER)).rejects.toMatchObject({ status: 400 });
    answer(`0000:7\r\n${rest}:0\r\n`);
    await expect(assertGoodPassword('a-good-password', OWNER)).resolves.toBeUndefined();
  });

  it('allows a password when the check fails, and logs that without the password', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
    await expect(assertGoodPassword('a-good-password', OWNER)).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('a-good-password');
  });

  it.each(['moe sandwich', 'MOE.SANDWICH', 'moe.sandwich@example.com', 'sandwicheck'])(
    'refuses %s without asking anybody',
    async (password) => {
      const fetch = answer('');
      await expect(assertGoodPassword(password, OWNER)).rejects.toMatchObject({ status: 400 });
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
