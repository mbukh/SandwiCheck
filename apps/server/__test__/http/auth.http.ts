import { ERROR_CODE } from '@sandwicheck/shared';
import bcrypt from 'bcryptjs';
import { describe, expect, it } from 'vitest';
import {
  api,
  collection,
  cookiesOf,
  createFamily,
  createUser,
  login,
  mailTo,
  PASSWORD,
  readUser,
  type Reply,
  type TestUser,
  tokenIn,
} from './client.ts';

let signups = 0;
const newEmail = (): string => `new-${process.pid}-${++signups}@example.com`;
const signup = (fields: Record<string, unknown>): Promise<Reply> =>
  api('POST', '/auth/signup', { body: { name: 'New Person', password: PASSWORD, role: 'parent', ...fields } });
const tryLogin = (email: string, password: string, more = {}): Promise<Reply> =>
  api('POST', '/auth/login', { body: { email, password, ...more } });
const resetPassword = async (user: Pick<TestUser, 'email'>, newPassword: string): Promise<Reply> => {
  await api('POST', '/auth/forgot-password', { body: { email: user.email } });
  const token = tokenIn(await mailTo(user.email), 'reset-password');
  return api('PUT', `/auth/reset-password/${token}`, { body: { newPassword } });
};

describe.concurrent('sign-up and email confirmation', () => {
  it('needs the mail link and the password before the first login', async () => {
    const email = newEmail();
    const reply = await signup({ email: email.toUpperCase() });
    expect(reply.status).toBe(200);
    expect(cookiesOf(reply)).toBe('');
    const mail = await mailTo(email);
    const token = tokenIn(mail, 'confirm-email');

    const early = await tryLogin(email, PASSWORD);
    expect(early.status).toBe(401);
    expect(early.json.error.code).toBe(ERROR_CODE.emailNotConfirmed);

    const confirm = (body: unknown): Promise<Reply> => api('POST', `/auth/confirm-email/${token}`, { body });
    for (const body of [{}, { password: 'wrong-password' }]) {
      const refused = await confirm(body);
      expect(refused.status).toBe(401);
      expect(refused.json.error.code).toBe(ERROR_CODE.confirmPasswordRequired);
    }
    const confirmed = await confirm({ password: PASSWORD });
    expect(confirmed.json).toMatchObject({ success: true, data: { email } });
    expect((await confirm({})).status).toBe(200);
    expect((await tryLogin(email, PASSWORD)).status).toBe(200);
  });

  it('stores neither the password nor the link token in readable form', async () => {
    const email = newEmail();
    await signup({ email });
    const token = tokenIn(await mailTo(email), 'confirm-email');
    const saved = JSON.stringify(await collection('users').findOne({ email }));
    expect(saved).not.toContain(PASSWORD);
    expect(saved).not.toContain(token);
  });

  it('answers the same, and slowly, whether or not the email is taken', async () => {
    const known = await createUser();
    const pending = await createUser({ emailConfirmed: false });
    const replies = await Promise.all(
      [newEmail(), known.email, pending.email].map(async (email) => {
        const start = performance.now();
        const { status, text } = await signup({ email });
        expect(performance.now() - start).toBeGreaterThan(1900);
        return { status, text };
      }),
    );
    expect(replies[1]).toEqual(replies[0]);
    expect(replies[2]).toEqual(replies[0]);
    // The owner of a taken account keeps it as it was.
    expect(await readUser(known)).toMatchObject({ name: 'Test User', roles: ['user'] });
    expect(await readUser(pending)).toMatchObject({ name: 'Test User', roles: ['user'] });
    expect(await mailTo(known.email, { waitMs: 0 })).toBeUndefined();
  });

  it('refuses bad values', async () => {
    const email = newEmail();
    const bad = [
      { email: 'not-an-email' },
      { email, name: 'ab' },
      { email, name: 'x'.repeat(200) },
      { email, password: 'abcd' },
      { email, password: 'x'.repeat(129) },
      { email, role: 'admin' },
      { email, role: '' },
    ];
    for (const fields of bad) {
      expect((await signup(fields)).status, JSON.stringify(fields)).toBe(400);
    }
    expect(await collection('users').countDocuments({ email })).toBe(0);
  });

  it('sends a new confirmation mail only after the waiting time', async () => {
    const user = await createUser({ emailConfirmed: false });
    const resend = (): Promise<Reply> => api('POST', '/auth/resend-confirmation', { body: { email: user.email } });
    expect((await resend()).status).toBe(200);
    expect(await mailTo(user.email)).toBeDefined();
    const second = await resend();
    expect(second.status).toBe(429);
    expect(second.json.error.cooldownRemainingMs).toBeGreaterThan(0);
  });

  it('stops after five mails', async () => {
    const user = await createUser({ emailConfirmed: false, emailConfirmationResendCount: 5 });
    const reply = await api('POST', '/auth/resend-confirmation', { body: { email: user.email } });
    expect(reply.status).toBe(403);
    expect(reply.json.error.code).toBe(ERROR_CODE.maxResends);
  });

  it('tells an expired link from an unknown one', async () => {
    const email = newEmail();
    await signup({ email });
    const token = tokenIn(await mailTo(email), 'confirm-email');
    await collection('users').updateOne({ email }, { $set: { emailConfirmationExpire: new Date(0) } });
    const [expired, unknown] = await Promise.all([
      api('POST', `/auth/confirm-email/${token}`, { body: { password: PASSWORD } }),
      api('POST', '/auth/confirm-email/nope', { body: { password: PASSWORD } }),
    ]);
    expect(expired.json.error.code).toBe(ERROR_CODE.tokenExpired);
    expect(unknown.json.error.code).toBe(ERROR_CODE.tokenInvalid);
  });
});

describe.concurrent('login', () => {
  it('sets a cookie that scripts and other websites cannot use', async () => {
    const user = await createUser();
    const reply = await tryLogin(` ${user.email.toUpperCase()} `, PASSWORD);
    expect(reply.status).toBe(200);
    expect(reply.text).not.toMatch(/\$2[aby]\$|"password"|passwordChangedAt/);
    const cookies = reply.headers['set-cookie'] ?? [];
    expect(cookies).toHaveLength(1);
    for (const part of [
      /^token=/,
      /; HttpOnly/i,
      /; Secure/i,
      /; SameSite=Strict/i,
      /; Path=\/(;|$)/i,
      /; Expires=/i,
    ]) {
      expect(cookies[0]).toMatch(part);
    }
  });

  it('answers the same for an unknown email and a wrong password', async () => {
    const user = await createUser();
    const wrong = await tryLogin(user.email, 'wrong-password');
    const unknown = await tryLogin(newEmail(), 'wrong-password');
    expect(wrong.status).toBe(401);
    expect([unknown.status, unknown.text]).toEqual([wrong.status, wrong.text]);
  });

  it('keeps the session until logout, which clears both cookies', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const session = await api('GET', '/auth/session', { cookie });
    expect(session.json.data).toMatchObject({ activeUser: { id: user.id }, parentUser: null, actingAsChild: false });
    const reply = await api('POST', '/auth/logout', { cookie });
    expect(reply.status).toBe(200);
    const cleared = reply.headers['set-cookie'] ?? [];
    expect(cleared.map((value) => value.split('=')[0]).toSorted()).toEqual(['childToken', 'token']);
    expect(cookiesOf(reply)).toBe('token=; childToken=');
  });
});

describe.concurrent('passwords', () => {
  const ODD = ['salt&pepper1', 'hello<world99', '<b>bold</b>1', String.raw`"quote'd"\ 1`, 'пароль-סיסמה-1'];

  it.each(ODD)('%s works from sign-up to login, and nothing close to it does', async (password) => {
    const email = newEmail();
    await signup({ email, password });
    const token = tokenIn(await mailTo(email), 'confirm-email');
    expect((await api('POST', `/auth/confirm-email/${token}`, { body: { password } })).status).toBe(200);
    expect((await tryLogin(email, password)).status).toBe(200);
    for (const other of [password.slice(0, 5), `${password.slice(0, 6)}anything`, password.replace('&', '&amp;')]) {
      if (other !== password) {
        expect((await tryLogin(email, other || 'x')).status, other).toBe(401);
      }
    }
  });

  it('saved in the old way are right only for getting a new one', async () => {
    const user = await createUser({ password: await bcrypt.hash(PASSWORD, 4) });
    const right = await tryLogin(user.email, PASSWORD);
    expect([right.status, right.json.error.code]).toEqual([403, ERROR_CODE.passwordResetRequired]);
    expect(right.headers).not.toHaveProperty('set-cookie');
    const wrong = await tryLogin(user.email, 'wrong-password');
    const unknown = await tryLogin(newEmail(), 'wrong-password');
    expect(wrong.text).toBe(unknown.text);

    expect((await resetPassword(user, 'new-password')).status).toBe(200);
    expect((await tryLogin(user.email, PASSWORD)).status).toBe(401);
    expect((await tryLogin(user.email, 'new-password')).status).toBe(200);
  });

  it('are refused with a reason when they are easy to guess', async () => {
    const refused = async (password: string, email = newEmail()): Promise<string> => {
      const reply = await signup({ email, password });
      expect(reply.status).toBe(400);
      return reply.json.error.message;
    };
    expect(await refused('seven77')).toMatch(/at least 8/);
    expect(await refused('x'.repeat(129))).toMatch(/at most 128/);
    expect(await refused('correct-horse-leaked')).toMatch(/leak/);
    expect(await refused('SandwiCheck')).toMatch(/guess/);
    const email = newEmail();
    expect(await refused(email.toUpperCase(), email)).toMatch(/guess/);
    // The reply must not depend on whether the address has an account.
    const { email: taken } = await createUser();
    expect(await refused('correct-horse-leaked', taken)).toMatch(/leak/);
  });

  it('can be long, and are allowed when the leak check gives no answer', async () => {
    expect((await signup({ email: newEmail(), password: '🥪'.repeat(128) })).status).toBe(200);
    expect((await signup({ email: newEmail(), password: 'leak-check-is-down' })).status).toBe(200);
  });

  it('can be guessed only 30 times an hour for one email, from any address', async () => {
    const user = await createUser();
    for (const email of [user.email, newEmail()]) {
      const guesses = await Promise.all(Array.from({ length: 31 }, () => tryLogin(email, 'wrong-password')));
      expect(guesses.filter(({ status }) => status === 401)).toHaveLength(30);
      expect(guesses.filter(({ status }) => status === 429)).toHaveLength(1);
    }
    expect((await tryLogin(user.email, PASSWORD)).status).toBe(429);
    expect((await resetPassword(user, 'new-password')).status).toBe(200);
    expect((await tryLogin(user.email, 'new-password')).status).toBe(200);
  });

  it('can be reset with three mails to one address, from any IP, and the newest link still works', async () => {
    const user = await createUser();
    const forgot = async (email: string): Promise<number> =>
      (await api('POST', '/auth/forgot-password', { body: { email } })).status;
    expect(await Promise.all([forgot(user.email), forgot(user.email)])).toEqual([200, 200]);
    expect(await forgot(user.email)).toBe(200);
    const mail = await mailTo(user.email);
    expect(await forgot(user.email.toUpperCase())).toBe(429);
    expect(await mailTo(user.email)).toBe(mail);
    const url = `/auth/reset-password/${tokenIn(mail, 'reset-password')}`;
    expect((await api('PUT', url, { body: { newPassword: 'new-password' } })).status).toBe(200);
    // The same for an address without an account.
    const email = newEmail();
    const replies = await Promise.all(Array.from({ length: 4 }, () => forgot(email)));
    expect(replies.toSorted()).toEqual([200, 200, 200, 429]);
  });

  it('tell their owner by mail when they change', async ({ expect }) => {
    const user = await createUser();
    await resetPassword(user, 'new-password');
    await expect.poll(() => mailTo(user.email), { timeout: 3000 }).toMatch(/Subject: Your password was changed/);
  });

  it('change only with the old one, and end all other sessions', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const change = (body: unknown): Promise<Reply> => api('PUT', '/auth/change-password', { cookie, body });
    expect((await change({ oldPassword: 'wrong-password', newPassword: 'new-password' })).status).toBe(401);
    expect((await change({ oldPassword: PASSWORD, newPassword: 'abcd' })).status).toBe(400);
    // Tokens carry whole seconds: make the old session clearly older.
    await new Promise((resolve) => setTimeout(resolve, 2100));
    expect((await change({ oldPassword: PASSWORD, newPassword: 'new-password' })).status).toBe(200);
    expect((await api('GET', '/users/current', { cookie })).status).toBe(401);
    expect((await tryLogin(user.email, 'new-password')).status).toBe(200);
  });

  it('are replaced through the mail link, which works once', async () => {
    const user = await createUser();
    await api('POST', '/auth/forgot-password', { body: { email: user.email } });
    const token = tokenIn(await mailTo(user.email), 'reset-password');
    expect(JSON.stringify(await readUser(user))).not.toContain(token);
    const reset = (newPassword: string): Promise<Reply> =>
      api('PUT', `/auth/reset-password/${token}`, { body: { newPassword } });
    expect((await reset('abcd')).status).toBe(400);
    expect((await reset('new-password')).status).toBe(200);
    expect((await reset('other-password')).status).toBe(401);
    expect((await tryLogin(user.email, 'new-password')).status).toBe(200);
  });

  it('forgot-password answers the same, and slowly, for an unknown email', async () => {
    const user = await createUser();
    const replies = await Promise.all(
      [user.email, 'nobody@example.com'].map(async (email) => {
        const start = performance.now();
        const { status, text } = await api('POST', '/auth/forgot-password', { body: { email } });
        expect(performance.now() - start).toBeGreaterThan(1900);
        return { status, text };
      }),
    );
    expect(replies[1]).toEqual(replies[0]);
  });

  it('a reset by the owner of the address drops parents they never agreed to', async () => {
    const { parent } = await createFamily();
    const user = await createUser({
      emailConfirmed: false,
      emailOwnerUnverified: true,
      roles: ['user', 'child'],
      parents: [parent._id],
    });
    await collection('users').updateOne({ _id: parent._id }, { $push: { children: user._id } } as object);
    expect((await resetPassword(user, 'owner-password')).status).toBe(200);
    expect(await readUser(user)).toMatchObject({ parents: [], roles: ['user'], emailConfirmed: true });
    expect((await readUser(parent)).children).not.toContainEqual(user._id);
  });
});

describe.concurrent('families', () => {
  it('a parent creates a child, uses the app as the child, and switches back', async () => {
    const parent = await createUser({ roles: ['user', 'parent'] });
    const parentCookie = await login(parent);
    const created = await api('POST', '/auth/create-child', { cookie: parentCookie, body: { name: 'Little One' } });
    expect(created.json.data).toMatchObject({ name: 'Little One', isTetheredChild: true });
    const childCookie = `${parentCookie}; ${cookiesOf(created)}`;

    const session = await api('GET', '/auth/session', { cookie: childCookie });
    expect(session.json.data).toMatchObject({
      activeUser: { id: created.json.data.id },
      parentUser: { id: parent.id },
      actingAsChild: true,
    });

    const back = await api('POST', '/auth/switch-to-parent', { cookie: childCookie });
    expect(back.json.data.id).toBe(parent.id);
    expect(back.headers['set-cookie']?.some((cookie) => cookie.startsWith('childToken=;'))).toBe(true);
  });

  it('a parent can only become their own child', async () => {
    const { parent, child } = await createFamily();
    const other = await createFamily();
    const cookie = await login(parent);
    const become = (childId: string): Promise<Reply> => api('POST', '/auth/login-child', { cookie, body: { childId } });
    expect((await become(other.child.id)).status).toBe(403);
    expect((await become(other.parent.id)).status).toBe(403);
    expect((await become(child.id)).status).toBe(200);
  });

  it('ends the child session when the link to the parent is gone', async () => {
    const { parent, child } = await createFamily();
    const parentCookie = await login(parent);
    const became = await api('POST', '/auth/login-child', { cookie: parentCookie, body: { childId: child.id } });
    const cookie = `${parentCookie}; ${cookiesOf(became)}`;
    await collection('users').updateOne({ _id: child._id }, { $set: { parents: [] } });
    const reply = await api('GET', '/auth/session', { cookie });
    expect(reply.status).toBe(401);
    expect(reply.headers['set-cookie']?.[0]).toMatch(/^childToken=;/);
  });

  it('an invite links once, and only with consent', async () => {
    const { parent } = await createFamily();
    const invite = await api('POST', '/auth/create-invite', { cookie: await login(parent) });
    const inviteToken = invite.json.data.token;
    expect(JSON.stringify(await readUser(parent))).not.toContain(inviteToken);

    const [silent, willing, late] = [await createUser(), await createUser(), await createUser()];
    await tryLogin(silent.email, PASSWORD, { inviteToken });
    expect((await readUser(silent)).parents).toEqual([]);
    await tryLogin(willing.email, PASSWORD, { inviteToken, acceptInvite: true });
    expect((await readUser(willing)).parents).toEqual([parent._id]);
    expect((await tryLogin(late.email, PASSWORD, { inviteToken, acceptInvite: true })).status).toBe(200);
    expect((await readUser(late)).parents).toEqual([]);
  });

  it('a child who gets an email chooses a password through the mail', async () => {
    const { parent, child } = await createFamily();
    const email = newEmail();
    const cookie = await login(parent);
    expect((await api('PUT', `/users/${child.id}`, { cookie, body: { email } })).status).toBe(200);
    const mail = await mailTo(email);
    tokenIn(mail, 'confirm-email');
    const body = { newPassword: 'child-password' };
    expect((await api('PUT', `/auth/reset-password/${tokenIn(mail, 'reset-password')}`, { body })).status).toBe(200);
    expect((await tryLogin(email, 'child-password')).status).toBe(200);
    expect((await readUser(child)).parents).toEqual([parent._id]);
  });
});
