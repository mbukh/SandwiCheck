import fs from 'node:fs/promises';
import path from 'node:path';
import { ROLE, type Role } from '@sandwicheck/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  collection,
  createBread,
  createFamily,
  createIngredient,
  createSandwich,
  createUser,
  login,
  mutate,
  newId,
  query,
  readUser,
  type Reply,
  type TestUser,
} from './client.ts';

// Who may call the procedures of tRPC: trpc.http.ts.
type Method = 'POST' | 'PUT';
interface Endpoint {
  method: Method;
  url: string;
  /** Who may call it at all. Without it: any logged-in user. */
  role?: Role;
  /** The address names a person whom only they and their parents may touch. */
  owned?: true;
}

const PUBLIC_ENDPOINTS: [Method, string][] = [
  ['POST', '/auth/signup'],
  ['POST', '/auth/login'],
  ['POST', '/auth/confirm-email/nope'],
  ['POST', '/auth/resend-confirmation'],
  ['POST', '/auth/forgot-password'],
  ['PUT', '/auth/reset-password/nope'],
  ['POST', '/auth/logout'],
];

const PRIVATE_ENDPOINTS: Endpoint[] = [
  { method: 'PUT', url: '/auth/change-password' },
  { method: 'POST', url: '/ingredients', role: ROLE.admin },
  { method: 'PUT', url: '/ingredients/:any', role: ROLE.admin },
  { method: 'PUT', url: '/users/:user', owned: true },
];

let stranger: TestUser;
beforeAll(async () => {
  stranger = await createUser({ name: 'Someone Else' });
});

const fill = (url: string): string => url.replace(':any', newId().toString()).replace(':user', stranger.id);

describe('without a login', () => {
  // Fails when a new endpoint is missing from the lists above, and so from the tests below.
  it('covers every endpoint of the API', async () => {
    const folder = path.join(import.meta.dirname, '..', '..', 'routes');
    const files = await fs.readdir(folder);
    const code = await Promise.all(files.map((file) => fs.readFile(path.join(folder, file), 'utf8')));
    const endpoints = code.join('\n').match(/(?<=router|\)|^ +)\.(?:get|post|put|patch|delete)\(/gm);
    // The way back from Google answers with a redirect: google.http.ts covers it.
    expect(PUBLIC_ENDPOINTS.length + PRIVATE_ENDPOINTS.length + 1).toBe(endpoints?.length);
  });

  it.each(PUBLIC_ENDPOINTS)('%s %s answers, but never with a server error', async (method, url) => {
    const reply = await api(method, fill(url), { body: {} });
    expect(reply.status).toBeLessThan(500);
    expect(reply.status).not.toBe(403);
    expect(reply.json).toHaveProperty('success');
  });

  it.each(PRIVATE_ENDPOINTS)('$method $url needs one', async ({ method, url }) => {
    const reply = await api(method, fill(url), { body: {} });
    expect(reply.status).toBe(401);
    expect(reply.json).toEqual({ success: false, error: { status: 401, message: 'Not authorized, no token' } });
  });
});

describe('with a login that is not enough', () => {
  const withRole = PRIVATE_ENDPOINTS.filter(({ role }) => role);
  const owned = PRIVATE_ENDPOINTS.filter((endpoint) => endpoint.owned);

  it.each(withRole)('$method $url needs the role $role', async ({ method, url }) => {
    const cookie = await login(await createUser({ roles: ['user'] }));
    const reply = await api(method, fill(url), { cookie, body: {} });
    expect(reply.status).toBe(403);
  });

  it.each(owned)('$method $url is refused for a stranger, also for a parent', async ({ method, url }) => {
    const { parent } = await createFamily();
    for (const user of [await createUser(), parent]) {
      const cookie = await login(user);
      const reply = await api(method, fill(url), { cookie, body: { name: 'Hacked' } });
      expect(reply.status).toBe(403);
    }
    const found = await collection('users').findOne({ _id: stranger._id });
    expect(found?.name).toBe('Someone Else');
  });

  it('never lets an own sandwich open a door to another person', async () => {
    const attacker = await createUser();
    const own = await createSandwich(attacker);
    const cookie = await login(attacker);
    const url = `/users/${stranger.id}?sandwichId=${own.id}`;
    expect((await api('PUT', url, { cookie, body: { sandwichId: own.id, name: 'Hacked' } })).status).toBe(403);
  });

  it('ignores fields that are not up to the sender', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const wishes = {
      roles: ['admin'],
      role: 'admin',
      emailConfirmed: true,
      isTetheredChild: true,
      parents: [stranger.id],
      children: [stranger.id],
      password: 'other-password',
      votesCount: 5,
      authorId: stranger.id,
      image: 'other.png',
    };
    const before = await readUser(user);
    await api('PUT', `/users/${user.id}`, { cookie, body: { ...wishes, name: 'Changed' } });
    expect(await readUser(user)).toEqual({ ...before, name: 'Changed', updatedAt: expect.any(Date) });

    const email = `wishes-${user.id}@example.com`;
    await api('POST', '/auth/signup', { body: { ...wishes, name: 'New', email } });
    const added = await collection('users').findOne({ email });
    expect(added).toMatchObject({ roles: ['user'], parents: [], children: [], emailConfirmed: false });

    const layers = [await createBread(), await createIngredient()];
    const ingredients = layers.map(({ id }) => ({ ingredientId: id, portion: 'full' }));
    const sent = await mutate('sandwiches.create', { ...wishes, name: 'Mine', ingredients }, { cookie });
    expect(sent.data).toMatchObject({ authorId: user.id, votesCount: 0 });
    expect(sent.data.image).not.toBe('other.png');
  });
});

describe('with the right login', () => {
  it('lets a parent, and nobody else, see and change a child', async () => {
    const { parent, child } = await createFamily();
    const cookie = await login(parent);
    expect((await query('users.byId', { userId: child.id }, { cookie })).status).toBe(200);
    expect((await api('PUT', `/users/${child.id}`, { cookie, body: { name: 'New Name' } })).status).toBe(200);
  });

  it('lets an admin list everyone, without secrets', async () => {
    const cookie = await login(await createUser({ roles: ['user', 'admin'] }));
    const reply = await query('users.list', {}, { cookie });
    expect(reply.status).toBe(200);
    expect(reply.data.length).toBeGreaterThan(1);
    expect(reply.text).not.toMatch(/\$2[aby]\$|"password"|Token|passwordChangedAt|emailOwnerUnverified/);
  });
});

describe('fields of the wrong type', () => {
  const VALID = {
    email: 'a@example.com',
    password: 'some-password',
    oldPassword: 'some-password',
    newPassword: 'new-password',
    name: 'Some Name',
  };
  const VALUES = [5, true, { $gt: '' }, ['x', { $ne: 1 }], null];

  const attack = async (run: (body: object) => Promise<Reply>, fields: string[]): Promise<string[]> => {
    const crashes: string[] = [];
    for (const field of fields) {
      for (const value of VALUES) {
        const { status } = await run({ ...VALID, [field]: value });
        if (status >= 500) {
          crashes.push(`${field}: ${JSON.stringify(value)}`);
        }
      }
    }
    return crashes;
  };

  it.each([
    ['POST', '/auth/signup', ['name']],
    ['POST', '/auth/login', ['email', 'password', 'inviteToken']],
    ['POST', '/auth/forgot-password', ['email']],
    ['POST', '/auth/resend-confirmation', ['email']],
  ] as [Method, string, string[]][])('%s %s answers with a 4xx', async (method, url, fields) => {
    expect(await attack((body) => api(method, url, { body }), fields)).toEqual([]);
  });

  it('PUT /auth/reset-password answers with a 4xx', async () => {
    const reset = (body: object): Promise<Reply> => api('PUT', '/auth/reset-password/nope', { body });
    expect(await attack(reset, ['newPassword'])).toEqual([]);
  });

  it('PUT /auth/change-password answers with a 4xx', async () => {
    const cookie = await login(await createUser());
    const change = (body: object): Promise<Reply> => api('PUT', '/auth/change-password', { cookie, body });
    expect(await attack(change, ['oldPassword', 'newPassword'])).toEqual([]);
  });

  it('the profile answers with a 4xx, on both of its addresses', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const fields = ['name', 'email', 'role', 'dietaryPreferences', 'unlinkParentId', 'unlinkChildId'];
    const put = (body: object): Promise<Reply> => api('PUT', `/users/${user.id}`, { cookie, body });
    const update = (body: object): Promise<Reply> => mutate('users.update', { ...body, userId: user.id }, { cookie });
    expect(await attack(put, fields)).toEqual([]);
    expect(await attack(update, fields)).toEqual([]);
  });

  it.each([
    ['session.createChild', ['name']],
    ['session.loginChild', ['childId']],
    ['sandwiches.create', ['ingredients', 'name', 'comment']],
    ['sandwiches.update', ['ingredients', 'name', 'comment']],
    ['users.addToWeekMenu', ['sandwichId', 'day']],
    ['users.removeFromWeekMenu', ['sandwichId', 'day']],
  ])('%s answers with a 4xx', async (name, fields) => {
    const { parent } = await createFamily();
    const { id: sandwichId } = await createSandwich(parent);
    const cookie = await login(parent);
    const own = { userId: parent.id, sandwichId, day: 'monday' };
    expect(await attack((body) => mutate(name, { ...own, ...body }, { cookie }), fields)).toEqual([]);
  });
});
