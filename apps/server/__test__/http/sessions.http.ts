import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  api,
  collection,
  cookiesOf,
  createFamily,
  createUser,
  login,
  newId,
  PASSWORD,
  readUser,
  type Reply,
  type TestUser,
} from './client.ts';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (days: number): Date => new Date(Date.now() + days * DAY);

const who = (cookie: string): Promise<Reply> => api('GET', '/auth/session', { cookie });
const withBearer = (id: string): Promise<Reply> =>
  api('GET', '/users/current', { headers: { Authorization: `Bearer ${id}` } });
const idIn = (cookie: string): string => cookie.split('=')[1] ?? '';
const savedId = (cookie: string): string => createHash('sha256').update(idIn(cookie)).digest('hex');
// The driver's types expect an ObjectId as the id of every document.
const byId = (cookie: string): object => ({ _id: savedId(cookie) });
const readSession = (cookie: string): Promise<Record<string, unknown> | null> =>
  collection('sessions').findOne(byId(cookie));
const changeSession = (cookie: string, fields: object): Promise<unknown> =>
  collection('sessions').updateOne(byId(cookie), { $set: fields });
const countSessions = (user: TestUser): Promise<number> => collection('sessions').countDocuments({ userId: user._id });

describe.concurrent('a session', () => {
  it('opens the account only with the id from the cookie, which is saved nowhere', async () => {
    const user = await createUser();
    const cookie = await login(user);
    expect((await who(cookie)).json.data).toMatchObject({ activeUser: { id: user.id }, actingAsChild: false });
    expect((await withBearer(idIn(cookie))).json.data.id).toBe(user.id);

    const saved = JSON.stringify(await readSession(cookie));
    expect(saved).toContain(user.id);
    expect(saved).not.toContain(idIn(cookie));
    for (const id of [savedId(cookie), user.id, 'nonsense', idIn(cookie).slice(0, -1)]) {
      expect((await who(`__Host-session=${id}`)).status, id).toBe(401);
      expect((await withBearer(id)).status, id).toBe(401);
    }
  });

  it('is not opened by a login from before sessions were saved', async () => {
    const { id } = await createUser();
    // What a signed token of the old server looked like; nothing reads these cookies any more.
    const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
    const token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ id, iat: 1, exp: 9_999_999_999 })}.signature`;
    expect((await who(`token=${token}`)).status).toBe(401);
    expect((await who(`token=${token}; childToken=${token}`)).status).toBe(401);
    expect((await withBearer(token)).status).toBe(401);
  });

  it('ends 30 days after its last use, and moves at most once a day', async () => {
    const cookie = await login(await createUser());
    const { expiresAt } = (await readSession(cookie)) as { expiresAt: Date };
    expect(Math.abs(expiresAt.getTime() - inDays(30).getTime())).toBeLessThan(60_000);
    expect((await who(cookie)).headers).not.toHaveProperty('set-cookie');

    await changeSession(cookie, { expiresAt: inDays(5) });
    const used = await who(cookie);
    expect(cookiesOf(used)).toBe(cookie);
    const sent = new Date(/Expires=([^;]+)/i.exec(used.headers['set-cookie']?.[0] ?? '')?.[1] ?? 0);
    const saved = (await readSession(cookie)) as { expiresAt: Date };
    for (const end of [sent, saved.expiresAt]) {
      expect(Math.abs(end.getTime() - inDays(30).getTime())).toBeLessThan(60_000);
    }
    expect((await who(cookie)).headers).not.toHaveProperty('set-cookie');
  });

  it('ends 180 days after the login, however often it is used', async () => {
    const cookie = await login(await createUser());
    await changeSession(cookie, { createdAt: inDays(-170), expiresAt: inDays(1) });
    expect((await who(cookie)).status).toBe(200);
    const { expiresAt } = (await readSession(cookie)) as { expiresAt: Date };
    expect(Math.abs(expiresAt.getTime() - inDays(10).getTime())).toBeLessThan(60_000);
  });

  it('is refused from its end on, and then deleted by the database', async () => {
    const cookie = await login(await createUser());
    await changeSession(cookie, { expiresAt: new Date(Date.now() - 1) });
    expect((await who(cookie)).status).toBe(401);
    const indexes = await collection('sessions').indexes();
    expect(indexes).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });

  it('is refused when the password changed after the login', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const change = (passwordChangedAt: Date): Promise<unknown> =>
      collection('users').updateOne({ _id: user._id }, { $set: { passwordChangedAt } });
    await change(new Date(Date.now() - 60_000));
    expect((await who(cookie)).status).toBe(200);
    await change(new Date());
    expect((await who(cookie)).status).toBe(401);
  });
});

describe.concurrent('logging out', () => {
  it('ends the session on this browser only', async () => {
    const user = await createUser();
    const [here, elsewhere] = [await login(user), await login(user)];
    const reply = await api('POST', '/auth/logout', { cookie: here });
    expect(reply.status).toBe(200);
    expect(reply.headers['set-cookie']).toHaveLength(1);
    expect(reply.headers['set-cookie']?.[0]).toMatch(/^__Host-session=;.*Max-Age=0.*Path=\/.*Secure/);
    expect((await who(here)).status).toBe(401);
    expect((await who(elsewhere)).status).toBe(200);
  });

  it('removes the cookie also when the session is already gone', async () => {
    for (const cookie of ['', '__Host-session=gone']) {
      const reply = await api('POST', '/auth/logout', { cookie });
      expect(reply.status).toBe(200);
      expect(cookiesOf(reply)).toBe('__Host-session=');
    }
  });

  it('happens by itself to the session that a new login replaces', async () => {
    const [first, second] = [await createUser(), await createUser()];
    const cookie = await login(first);
    const body = { email: second.email, password: PASSWORD };
    const reply = await api('POST', '/auth/login', { cookie, body });
    expect((await who(cookiesOf(reply))).json.data.activeUser.id).toBe(second.id);
    expect((await who(cookie)).status).toBe(401);
    // A refused login changes nothing.
    const again = await login(first);
    await api('POST', '/auth/login', { cookie: again, body: { ...body, password: 'wrong-password' } });
    expect((await who(again)).status).toBe(200);
  });

  it('happens everywhere when the account is deleted', async () => {
    const user = await createUser();
    const [cookie, elsewhere] = [await login(user), await login(user)];
    expect((await api('DELETE', `/users/${user.id}`, { cookie })).status).toBe(200);
    expect((await who(elsewhere)).status).toBe(401);
    expect(await countSessions(user)).toBe(0);
  });
});

describe.concurrent('a parent who uses the app as a child', () => {
  const become = async (parent: TestUser, child: TestUser): Promise<string> => {
    const cookie = await login(parent);
    const reply = await api('POST', '/auth/login-child', { cookie, body: { childId: child.id } });
    expect(reply.json.data.id).toBe(child.id);
    return cookie;
  };

  it('keeps one session, and gets back to themselves', async () => {
    const { parent, child } = await createFamily();
    const cookie = await become(parent, child);
    expect((await who(cookie)).json.data).toMatchObject({
      activeUser: { id: child.id },
      parentUser: { id: parent.id },
      actingAsChild: true,
    });
    expect((await api('POST', '/auth/create-invite', { cookie })).status).toBe(403);
    expect((await api('POST', '/auth/switch-to-parent', { cookie })).json.data.id).toBe(parent.id);
    expect((await who(cookie)).json.data).toMatchObject({ activeUser: { id: parent.id }, parentUser: null });
    expect(await countSessions(parent)).toBe(1);
    expect(await countSessions(child)).toBe(0);
  });

  it('loses the child, but not the own login, when the link between them is gone', async () => {
    const { parent, child } = await createFamily();
    const cookie = await become(parent, child);
    // Another parent does not keep the door open for this one.
    await collection('users').updateOne({ _id: child._id }, { $set: { parents: [newId()] } });
    expect((await who(cookie)).status).toBe(401);
    expect((await who(cookie)).json.data).toMatchObject({ activeUser: { id: parent.id }, actingAsChild: false });
  });

  it('gets back to themselves when the child account is deleted', async () => {
    const { parent, child } = await createFamily();
    const cookie = await become(parent, child);
    expect((await api('DELETE', `/users/${child.id}`, { cookie })).status).toBe(200);
    expect((await who(cookie)).json.data).toMatchObject({ activeUser: { id: parent.id }, actingAsChild: false });
    expect(await readUser(parent)).toMatchObject({ children: [] });
  });

  it('is logged out as the child too when their own password changes', async () => {
    const { parent, child } = await createFamily();
    const cookie = await become(parent, child);
    await collection('users').updateOne({ _id: parent._id }, { $set: { passwordChangedAt: new Date() } });
    expect((await who(cookie)).status).toBe(401);
    expect((await who(cookie)).status).toBe(401);
  });

  it('is not what a child is who logs in alone', async () => {
    const { child } = await createFamily();
    const kid = await createUser({ roles: ['user', 'child'], parents: [newId()] });
    const cookie = await login(kid);
    expect((await who(cookie)).json.data).toMatchObject({ activeUser: { id: kid.id }, parentUser: null });
    expect((await api('POST', '/auth/switch-to-parent', { cookie })).status).toBe(400);
    expect((await api('POST', '/auth/login-child', { cookie, body: { childId: child.id } })).status).toBe(403);
  });
});
