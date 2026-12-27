import { GOOGLE_RESULT } from '@sandwicheck/shared';
import { describe, expect, it } from 'vitest';
import {
  api,
  collection,
  cookiesOf,
  createFamily,
  createUser,
  FOREIGN_ORIGIN,
  login,
  mailTo,
  PASSWORD,
  readUser,
  type Reply,
  send,
  type TestUser,
  tokenIn,
} from './client.ts';
import type { FakeCode } from './fakeInternet.ts';

let people = 0;
const newGmail = (): string => `google-${process.pid}-${++people}@gmail.com`;
const newSub = (): string => `sub-${process.pid}-${++people}`;

interface Started {
  reply: Reply;
  cookie: string;
  search: URLSearchParams;
}
const start = async (wish: object = {}): Promise<Started> => {
  const reply = await send('POST', '/api/trpc/session.startGoogleLogin', { body: wish });
  const url = new URL(reply.json.result.data.url);
  expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
  return { reply, cookie: cookiesOf(reply), search: url.searchParams };
};

const makeCode = (search: URLSearchParams, claims: object, more: Partial<FakeCode> = {}): string => {
  const now = Math.floor(Date.now() / 1000);
  const code: FakeCode = {
    challenge: search.get('code_challenge') ?? '',
    claims: {
      iss: 'https://accounts.google.com',
      aud: 'test-client',
      iat: now,
      exp: now + 3600,
      nonce: search.get('nonce'),
      email_verified: true,
      name: 'Google Person',
      ...claims,
    },
    ...more,
  };
  return Buffer.from(JSON.stringify(code)).toString('base64url');
};

const comeBack = (query: Record<string, string>, cookie: string): Promise<Reply> =>
  api('GET', `/auth/google/callback?${new URLSearchParams(query)}`, { cookie });

/** Where the browser ends up on the site. */
const landing = (reply: Reply): URL => {
  expect(reply.status).toBe(302);
  return new URL(String(reply.headers.location));
};
const resultOf = (reply: Reply): string | null => landing(reply).searchParams.get('google');
const sessionCookie = (reply: Reply): string =>
  cookiesOf(reply)
    .split('; ')
    .filter((cookie) => /^__Host-session=./.test(cookie))
    .join('');

const resetPassword = async (email: string): Promise<void> => {
  await api('POST', '/auth/forgot-password', { body: { email } });
  const token = tokenIn(await mailTo(email), 'reset-password');
  const reply = await api('PUT', `/auth/reset-password/${token}`, { body: { newPassword: 'owner-password' } });
  expect(reply.status).toBe(200);
};

/** The whole way: to Google, log in there as this person, and back. */
const goThrough = async (claims: object, wish: object = {}, more: Partial<FakeCode> = {}): Promise<Reply> => {
  const { cookie, search } = await start(wish);
  return comeBack({ state: search.get('state') ?? '', code: makeCode(search, claims, more) }, cookie);
};
const whoIs = async (reply: Reply): Promise<Record<string, unknown>> => {
  const session = await api('GET', '/auth/session', { cookie: sessionCookie(reply) });
  expect(session.status).toBe(200);
  expect(session.text).not.toContain('googleId');
  return session.json.data.activeUser;
};
const expectNoLogin = (reply: Reply, result: string): void => {
  expect(resultOf(reply)).toBe(result);
  expect(sessionCookie(reply)).toBe('');
};

describe.concurrent('starting a login with Google', () => {
  it('sends secrets of its own along, and keeps them in a safe cookie', async () => {
    const [one, two] = [await start(), await start()];
    expect(Object.fromEntries(one.search)).toMatchObject({
      client_id: 'test-client',
      redirect_uri: 'https://api.sandwicheck.app/api/v1/auth/google/callback',
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    for (const name of ['state', 'nonce', 'code_challenge']) {
      expect(one.search.get(name), name).toMatch(/^[\w-]{43}$/);
      expect(one.search.get(name), name).not.toBe(two.search.get(name));
    }
    const [cookie] = one.reply.headers['set-cookie'] ?? [];
    for (const part of [/^__Host-google=/, /HttpOnly/, /Secure/, /SameSite=Lax/, /Path=\//, /Max-Age=600/]) {
      expect(cookie).toMatch(part);
    }
    expect(one.search.toString()).not.toContain('test-client-password');
  });

  it('is refused for other websites', async () => {
    const reply = await send('POST', '/api/trpc/session.startGoogleLogin', {
      body: {},
      headers: { Origin: FOREIGN_ORIGIN },
    });
    expect(reply.status).toBe(403);
  });
});

describe.concurrent('coming back from Google', () => {
  it('makes an account for a new person without asking anything, and finds it again', async () => {
    const [email, sub] = [newGmail(), newSub()];
    const first = await goThrough({ sub, email }, { role: 'admin', returnTo: '/family?x=1&y=2' });
    expect(landing(first).origin).toBe('https://sandwicheck.app');
    expect(landing(first).pathname).toBe('/login');
    expect(Object.fromEntries(landing(first).searchParams)).toEqual({ google: 'done', returnTo: '/family?x=1&y=2' });
    const created = await whoIs(first);
    expect(created).toMatchObject({ email, name: 'Google Person', roles: ['user'] });

    // The same person, also with a new address at Google.
    const again = await goThrough({ sub, email: newGmail(), email_verified: false });
    expect(await whoIs(again)).toMatchObject({ id: created.id, email });
    // There is no password that opens it.
    for (const password of ['', 'undefined', PASSWORD]) {
      const reply = await api('POST', '/auth/login', { body: { email, password } });
      expect(reply.status).toBeGreaterThanOrEqual(400);
    }
  });

  it('gives names that fit', async () => {
    const nameFor = async (name?: string): Promise<unknown> =>
      (await whoIs(await goThrough({ sub: newSub(), email: newGmail(), name }))).name;
    expect(await nameFor('Maximiliana Wolfeschlegelsteinhausen')).toBe('Maximiliana Wolfeschlegel');
    // Never a part of the email: the first name is public on every sandwich.
    for (const tooShort of ['Al', ' ', undefined]) {
      expect(await nameFor(tooShort)).toBe('Friend');
    }
  });

  it('adds Google to a confirmed account with the same address, and tells its owner', async ({ expect }) => {
    const { parent } = await createFamily();
    const user = await createUser({ email: newGmail(), parents: [parent._id] });
    const sub = newSub();
    const reply = await goThrough({ sub, email: user.email.toUpperCase() });
    expect((await whoIs(reply)).id).toBe(user.id);
    expect(await readUser(user)).toMatchObject({ googleId: sub });
    await expect.poll(() => mailTo(user.email), { timeout: 3000 }).toMatch(/Subject: You can now log in with Google/);
    expect(await mailTo(user.email)).toMatch(
      /works as well as your password\. A parent has this account in their family/,
    );
    expect(await login(user)).toMatch(/session/);
    // The address moved on to another Google account: that one stays out.
    expectNoLogin(await goThrough({ sub: newSub(), email: user.email }), GOOGLE_RESULT.usePassword);
    expect(await readUser(user)).toMatchObject({ googleId: sub });
  });

  it('confirms a sign-up that waits for its mail, but never keeps its password', async ({ expect }) => {
    const email = newGmail();
    await api('POST', '/auth/signup', { body: { name: 'Typed Name', email, password: PASSWORD } });
    const token = tokenIn(await mailTo(email), 'confirm-email');
    const person = { sub: newSub(), email };
    const mine = await whoIs(await goThrough(person));
    expect(mine).toMatchObject({ email, name: 'Typed Name', emailConfirmed: true });

    // Somebody else may have signed up with this address: nothing they know opens it.
    expect((await api('POST', '/auth/login', { body: { email, password: PASSWORD } })).status).toBe(401);
    const link = await api('POST', `/auth/confirm-email/${token}`, { body: {} });
    expect(link.json.message).toMatch(/already confirmed/);
    expect(await collection('users').findOne({ email })).not.toHaveProperty('password');
    await expect.poll(() => mailTo(email), { timeout: 3000 }).toMatch(/never confirmed, so it does not work/);
    expect((await whoIs(await goThrough(person))).id).toBe(mine.id);
  });

  it('throws out whoever moved an empty account to the address of somebody else', async () => {
    const stranger = await createUser();
    const cookie = await login(stranger);
    const invite = await api('POST', '/auth/create-invite', { cookie });
    const email = newGmail();
    await api('POST', '/auth/forgot-password', { body: { email: stranger.email } });
    const reset = tokenIn(await mailTo(stranger.email), 'reset-password');
    expect((await api('PUT', `/users/${stranger.id}`, { cookie, body: { email } })).status).toBe(200);

    const owner = await goThrough({ sub: newSub(), email });
    expect((await whoIs(owner)).id).toBe(stranger.id);
    expect((await api('GET', '/auth/session', { cookie })).status).toBe(401);
    const late = await api('PUT', `/auth/reset-password/${reset}`, { body: { newPassword: 'strange-password' } });
    expect(late.status).toBe(401);
    const helper = await createUser();
    const body = { email: helper.email, password: PASSWORD, inviteToken: invite.json.data.token, acceptInvite: true };
    await api('POST', '/auth/login', { body });
    expect((await readUser(helper)).parents).toEqual([]);
  });

  it('needs the mail link for an account in use with a new address, and for an invited child', async () => {
    const { parent } = await createFamily();
    const moved = { emailConfirmed: false, emailOwnerUnverified: true };
    const waiting = [
      { ...moved, parents: [parent._id] },
      { ...moved, sandwiches: [parent._id] },
      { ...moved, weekMenu: { monday: [{ sandwichId: parent._id, quantity: 1 }] } },
      { ...moved, googleId: newSub() },
      { emailConfirmed: false, activationPending: true, parents: [parent._id] },
      // From before the flag: whoever signed up could already have been linked to any parent.
      { emailConfirmed: false, parents: [parent._id] },
    ];
    const check = async (fields: Record<string, unknown>): Promise<void> => {
      const user = await createUser({ email: newGmail(), ...fields });
      const person = { sub: newSub(), email: user.email };
      const before = await readUser(user);
      const isInvited = 'parents' in fields && !('emailOwnerUnverified' in fields);
      expectNoLogin(await goThrough(person), isInvited ? GOOGLE_RESULT.invited : GOOGLE_RESULT.unconfirmed);
      expect(await readUser(user)).toEqual(before);

      await resetPassword(user.email);
      expect((await whoIs(await goThrough(person))).id).toBe(user.id);
    };
    await Promise.all(waiting.map((fields) => check(fields)));
  });

  it('lets a person without a password confirm a new address while they are logged in', async () => {
    const [{ parent }, sub] = [await createFamily(), newSub()];
    const mine = await goThrough({ sub, email: newGmail() });
    const { id } = await whoIs(mine);
    const cookie = sessionCookie(mine);
    const user = {
      _id: ((await collection('users').findOne({ googleId: sub })) as { _id: TestUser['_id'] })._id,
      id: String(id),
      email: `new-${newSub()}@example.com`,
    };
    await collection('users').updateOne({ _id: user._id }, { $set: { parents: [parent._id] } });
    expect((await api('PUT', `/users/${user.id}`, { cookie, body: { email: user.email } })).status).toBe(200);

    const token = tokenIn(await mailTo(user.email), 'confirm-email');
    const open = (session?: string): Promise<Reply> =>
      api('POST', `/auth/confirm-email/${token}`, { cookie: session, body: { password: 'undefined' } });
    for (const session of [undefined, await login(await createUser())]) {
      const refused = await open(session);
      expect(refused.status).toBe(401);
      expect(refused.json.error.message).toMatch(/Log in with Google first/);
    }
    expect((await open(cookie)).status).toBe(200);
    expect(await readUser(user)).toMatchObject({ emailConfirmed: true, googleId: sub, parents: [parent._id] });

    // Also with a password of its own, the account still opens with the old address at Google.
    await resetPassword(user.email);
    expect((await whoIs(await goThrough({ sub, email: newGmail() }))).id).toBe(user.id);
  });

  it('opens an existing account only for addresses that Google itself can vouch for', async () => {
    const user = await createUser();
    for (const claims of [
      { email: user.email },
      { email: user.email, email_verified: 'false', hd: 'example.com' },
      { email: newGmail(), email_verified: false },
      { email: `new-${newSub()}@example.com`, email_verified: false },
    ]) {
      const reply = await goThrough({ sub: newSub(), ...claims });
      expectNoLogin(reply, GOOGLE_RESULT.usePassword);
    }
    const work = await goThrough({ sub: newSub(), email: user.email, email_verified: 'true', hd: 'example.com' });
    expect((await whoIs(work)).id).toBe(user.id);
  });

  it('loses the Google login of a stranger when the owner of the address resets the password', async () => {
    const sub = newSub();
    const user = await createUser({ googleId: sub, emailConfirmed: false, emailOwnerUnverified: true });
    expect((await whoIs(await goThrough({ sub, email: newGmail() }))).id).toBe(user.id);
    await resetPassword(user.email);
    expect(await readUser(user)).not.toHaveProperty('googleId');
    expect((await whoIs(await goThrough({ sub, email: newGmail() }))).id).not.toBe(user.id);
  });

  it('makes a new account also for an address of another provider', async () => {
    const [email, sub] = [`new-${newSub()}@example.com`, newSub()];
    const mine = await whoIs(await goThrough({ sub, email }));
    expect(mine).toMatchObject({ email, roles: ['user'], emailConfirmed: true });
    expect((await whoIs(await goThrough({ sub, email }))).id).toBe(mine.id);
  });

  it('leaves the account to the owner of the mailbox after a password reset', async () => {
    // Google still knows the address, but the mailbox may have a new owner since.
    const [{ parent }, email, sub] = [await createFamily(), `new-${newSub()}@example.com`, newSub()];
    const first = await goThrough({ sub, email });
    expect((await api('POST', '/auth/create-invite', { cookie: sessionCookie(first) })).status).toBe(200);
    await collection('users').updateOne({ email }, { $set: { parents: [parent._id] } });

    await resetPassword(email);
    const account = await collection('users').findOne({ email });
    expect(account).toMatchObject({ emailConfirmed: true, parents: [] });
    expect(account).not.toHaveProperty('inviteToken');
    expectNoLogin(await goThrough({ sub, email }), GOOGLE_RESULT.usePassword);
  });

  it('joins a family only with consent', async () => {
    const { parent } = await createFamily();
    const cookie = await login(parent);
    const invite = async (): Promise<string> => (await api('POST', '/auth/create-invite', { cookie })).json.data.token;

    const inviteToken = await invite();
    const user = await createUser({ email: newGmail() });
    const person = { sub: newSub(), email: user.email };
    await goThrough(person, { inviteToken });
    expect((await readUser(user)).parents).toEqual([]);
    await goThrough(person, { inviteToken, acceptInvite: true });
    expect((await readUser(user)).parents).toEqual([parent._id]);

    const wish = { inviteToken: await invite(), acceptInvite: true };
    const kid = await whoIs(await goThrough({ sub: newSub(), email: newGmail() }, wish));
    expect(kid.roles).toEqual(['user', 'child']);
    expect((await readUser(parent)).children).toHaveLength(3);
  });
});

describe.concurrent('a false answer from Google', () => {
  it('is refused when it belongs to another browser or another try', async () => {
    const [email, sub] = [newGmail(), newSub()];
    const [mine, other] = [await start(), await start()];
    const code = makeCode(mine.search, { sub, email });
    const state = mine.search.get('state') ?? '';
    const tries: [Record<string, string>, string][] = [
      [{ state, code }, ''],
      [{ state, code }, '__Host-google=nonsense'],
      [{ state, code }, other.cookie],
      [{ code }, mine.cookie],
      [{ state: other.search.get('state') ?? '', code }, mine.cookie],
      // Right state, but a code from another login: neither its challenge nor its nonce fits.
      [{ state: other.search.get('state') ?? '', code }, other.cookie],
      [{ state }, mine.cookie],
    ];
    for (const [query, cookie] of tries) {
      const reply = await comeBack(query, cookie);
      expectNoLogin(reply, GOOGLE_RESULT.failed);
      expect(reply.headers['set-cookie']?.[0]).toMatch(/^__Host-google=;.*Max-Age=0/);
    }
    expect(await collection('users').countDocuments({ email })).toBe(0);
  });

  it('is refused when the token is not right', async () => {
    const email = newGmail();
    const past = Math.floor(Date.now() / 1000) - 10;
    const wrong: [object, Partial<FakeCode>?][] = [
      [{}, { isSignedByOther: true }],
      [{ iss: 'https://accounts.example.com' }],
      [{ aud: 'other-client' }],
      [{ exp: past }],
      [{ exp: undefined }],
      [{ nonce: 'other' }],
      [{ nonce: undefined }],
      [{ sub: undefined }],
      [{ email: undefined }],
    ];
    for (const [claims, more] of wrong) {
      const reply = await goThrough({ sub: newSub(), email, ...claims }, {}, more);
      expectNoLogin(reply, GOOGLE_RESULT.failed);
    }
    expect(await collection('users').countDocuments({ email })).toBe(0);
    // A clock that is a little behind Google's is no reason to refuse.
    const ahead = await goThrough({ sub: newSub(), email, iat: past + 40 });
    expect(resultOf(ahead)).toBe(GOOGLE_RESULT.done);
  });

  it('leads back to the site when the person stops', async () => {
    const { cookie, search } = await start({ returnTo: '/menu' });
    const reply = await comeBack({ state: search.get('state') ?? '', error: 'access_denied' }, cookie);
    expectNoLogin(reply, GOOGLE_RESULT.cancelled);
    expect(landing(reply).searchParams.get('returnTo')).toBe('/menu');
  });
});
