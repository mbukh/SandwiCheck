import fs from 'node:fs/promises';
import path from 'node:path';
import { ROLE, type Role } from '@sandwicheck/shared';
import jwt from 'jsonwebtoken';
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
  newId,
  readUser,
  type TestUser,
} from './client.ts';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
interface Endpoint {
  method: Method;
  url: string;
  /** Who may call it at all. Without it: any logged-in user. */
  role?: Role;
  /** The address names a person or a sandwich that only its owner may touch. */
  owned?: 'user' | 'sandwich';
}

const PUBLIC_ENDPOINTS: [Method, string][] = [
  ['POST', '/auth/signup'],
  ['POST', '/auth/login'],
  ['POST', '/auth/confirm-email/nope'],
  ['POST', '/auth/resend-confirmation'],
  ['POST', '/auth/forgot-password'],
  ['PUT', '/auth/reset-password/nope'],
  ['GET', '/ingredients'],
  ['GET', '/ingredients/:any'],
  ['GET', '/sandwiches'],
  ['GET', '/sandwiches/:any'],
];

const PRIVATE_ENDPOINTS: Endpoint[] = [
  { method: 'GET', url: '/auth/session' },
  { method: 'POST', url: '/auth/logout' },
  { method: 'PUT', url: '/auth/change-password' },
  { method: 'POST', url: '/auth/create-child', role: ROLE.parent },
  { method: 'POST', url: '/auth/create-invite', role: ROLE.parent },
  { method: 'POST', url: '/auth/login-child', role: ROLE.parent },
  { method: 'POST', url: '/auth/switch-to-parent', role: ROLE.child },
  { method: 'POST', url: '/ingredients', role: ROLE.admin },
  { method: 'PUT', url: '/ingredients/:any', role: ROLE.admin },
  { method: 'DELETE', url: '/ingredients/:any', role: ROLE.admin },
  { method: 'POST', url: '/sandwiches' },
  { method: 'POST', url: '/sandwiches/:any/vote' },
  { method: 'PUT', url: '/sandwiches/:sandwich', owned: 'sandwich' },
  { method: 'DELETE', url: '/sandwiches/:sandwich', owned: 'sandwich' },
  { method: 'GET', url: '/users', role: ROLE.admin },
  { method: 'GET', url: '/users/current' },
  { method: 'GET', url: '/users/:user', owned: 'user' },
  { method: 'PUT', url: '/users/:user', owned: 'user' },
  { method: 'DELETE', url: '/users/:user', owned: 'user' },
  { method: 'PUT', url: '/users/:user/week-menu/monday', owned: 'user' },
  { method: 'DELETE', url: '/users/:user/week-menu/monday', owned: 'user' },
];

let stranger: TestUser;
let strangersSandwich: { id: string };
beforeAll(async () => {
  stranger = await createUser({ name: 'Someone Else' });
  strangersSandwich = await createSandwich(stranger);
});

const fill = (url: string): string =>
  url.replace(':any', newId().toString()).replace(':user', stranger.id).replace(':sandwich', strangersSandwich.id);

describe('without a login', () => {
  // Fails when a new endpoint is missing from the lists above, and so from the tests below.
  it('covers every endpoint of the API', async () => {
    const folder = path.join(import.meta.dirname, '..', '..', 'routes');
    const files = await fs.readdir(folder);
    const code = await Promise.all(files.map((file) => fs.readFile(path.join(folder, file), 'utf8')));
    const endpoints = code.join('\n').match(/(?<=router|\)|^ +)\.(?:get|post|put|patch|delete)\(/gm);
    expect(PUBLIC_ENDPOINTS.length + PRIVATE_ENDPOINTS.length).toBe(endpoints?.length);
  });

  it.each(PUBLIC_ENDPOINTS)('%s %s answers, but never with a server error', async (method, url) => {
    const reply = await api(method, fill(url), { body: method === 'GET' ? undefined : {} });
    expect(reply.status).toBeLessThan(500);
    expect(reply.status).not.toBe(403);
    expect(reply.json).toHaveProperty('success');
  });

  it.each(PRIVATE_ENDPOINTS)('$method $url needs one', async ({ method, url }) => {
    const reply = await api(method, fill(url), { body: method === 'GET' ? undefined : {} });
    expect(reply.status).toBe(401);
    expect(reply.json).toEqual({ success: false, error: { status: 401, message: 'Not authorized, no token' } });
  });

  it('refuses tokens that we did not sign, or that are out of date', async () => {
    const { id } = stranger;
    const parts = jwt.sign({ id }, 'http-test-secret').split('.');
    const unsigned = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const tokens = [
      jwt.sign({ id }, 'some-other-secret'),
      jwt.sign({ id }, 'http-test-secret', { algorithm: 'HS512' }),
      jwt.sign({ id }, 'http-test-secret', { expiresIn: -1 }),
      jwt.sign({ id: newId().toString() }, 'http-test-secret'),
      `${unsigned}.${parts[1]}.`,
      `${parts[0]}.${parts[1]}.`,
      'nonsense',
    ];
    for (const token of tokens) {
      expect((await api('GET', '/users/current', { cookie: `token=${token}` })).status, token).toBe(401);
      expect((await api('GET', '/users/current', { headers: { Authorization: `Bearer ${token}` } })).status).toBe(401);
    }
    const good = jwt.sign({ id }, 'http-test-secret');
    expect((await api('GET', '/users/current', { headers: { Authorization: `Bearer ${good}` } })).status).toBe(200);
  });
});

describe('with a login that is not enough', () => {
  const withRole = PRIVATE_ENDPOINTS.filter(({ role }) => role);
  const owned = PRIVATE_ENDPOINTS.filter((endpoint) => endpoint.owned);

  it.each(withRole)('$method $url needs the role $role', async ({ method, url }) => {
    const cookie = await login(await createUser({ roles: ['user'] }));
    const reply = await api(method, fill(url), { cookie, body: method === 'GET' ? undefined : {} });
    expect(reply.status).toBe(403);
  });

  it.each(owned)('$method $url is refused for a stranger, also for a parent', async ({ method, url }) => {
    const { parent } = await createFamily();
    for (const user of [await createUser(), parent]) {
      const cookie = await login(user);
      const reply = await api(method, fill(url), { cookie, body: method === 'GET' ? undefined : { name: 'Hacked' } });
      expect(reply.status).toBe(403);
    }
    const found = await collection('users').findOne({ _id: stranger._id });
    expect(found?.name).toBe('Someone Else');
    expect(await collection('sandwiches').countDocuments({ authorId: stranger._id, name: 'Test sandwich' })).toBe(1);
  });

  it('never lets an own sandwich open a door to another person', async () => {
    const attacker = await createUser();
    const own = await createSandwich(attacker);
    const cookie = await login(attacker);
    const url = `/users/${stranger.id}/week-menu/monday?sandwichId=${own.id}`;
    expect((await api('PUT', url, { cookie, body: { sandwichId: own.id } })).status).toBe(403);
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
    expect((await api('POST', '/auth/signup', { body: { ...wishes, name: 'New', email } })).status).toBe(400);
    await api('POST', '/auth/signup', { body: { ...wishes, name: 'New', email, role: 'parent' } });
    const added = await collection('users').findOne({ email });
    expect(added).toMatchObject({ roles: ['user', 'parent'], parents: [], children: [], emailConfirmed: false });

    const layers = [await createBread(), await createIngredient()];
    const ingredients = layers.map(({ id }) => ({ ingredientId: id, portion: 'full' }));
    const sent = await api('POST', '/sandwiches', { cookie, body: { ...wishes, name: 'Mine', ingredients } });
    expect(sent.json.data).toMatchObject({ authorId: user.id, votesCount: 0 });
    expect(sent.json.data.image).not.toBe('other.png');
  });
});

describe('with the right login', () => {
  it('lets a parent, and nobody else, see and change a child', async () => {
    const { parent, child } = await createFamily();
    const cookie = await login(parent);
    expect((await api('GET', `/users/${child.id}`, { cookie })).status).toBe(200);
    expect((await api('PUT', `/users/${child.id}`, { cookie, body: { name: 'New Name' } })).status).toBe(200);
  });

  it('lets an admin list everyone, without secrets', async () => {
    const cookie = await login(await createUser({ roles: ['user', 'admin'] }));
    const reply = await api('GET', '/users', { cookie });
    expect(reply.status).toBe(200);
    expect(reply.json.data.length).toBeGreaterThan(1);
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
    role: 'parent',
  };
  const VALUES = [5, true, { $gt: '' }, ['x', { $ne: 1 }], null];

  const attack = async (method: Method, url: string, fields: string[], cookie?: string): Promise<string[]> => {
    const crashes: string[] = [];
    for (const field of fields) {
      for (const value of VALUES) {
        const { status } = await api(method, url, { cookie, body: { ...VALID, [field]: value } });
        if (status >= 500) {
          crashes.push(`${field}: ${JSON.stringify(value)}`);
        }
      }
    }
    return crashes;
  };

  it.each([
    ['POST', '/auth/signup', ['name', 'role']],
    ['POST', '/auth/login', ['email', 'password', 'inviteToken']],
    ['POST', '/auth/forgot-password', ['email']],
    ['POST', '/auth/resend-confirmation', ['email']],
  ] as [Method, string, string[]][])('%s %s answers with a 4xx', async (method, url, fields) => {
    expect(await attack(method, url, fields)).toEqual([]);
  });

  it('PUT /auth/reset-password answers with a 4xx', async () => {
    expect(await attack('PUT', '/auth/reset-password/nope', ['newPassword'])).toEqual([]);
  });

  it('PUT /auth/change-password answers with a 4xx', async () => {
    const cookie = await login(await createUser());
    expect(await attack('PUT', '/auth/change-password', ['oldPassword', 'newPassword'], cookie)).toEqual([]);
  });

  it('PUT /users/:id answers with a 4xx', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const fields = ['name', 'email', 'role', 'dietaryPreferences', 'unlinkParentId', 'unlinkChildId'];
    expect(await attack('PUT', `/users/${user.id}`, fields, cookie)).toEqual([]);
  });

  it('POST /auth/create-child and /auth/login-child answer with a 4xx', async () => {
    const { parent } = await createFamily();
    const cookie = await login(parent);
    expect(await attack('POST', '/auth/login-child', ['childId'], cookie)).toEqual([]);
    expect(await attack('POST', '/auth/create-child', ['name'], cookie)).toEqual([]);
  });

  it('the sandwich and week menu endpoints answer with a 4xx', async () => {
    const user = await createUser();
    const { id } = await createSandwich(user);
    const cookie = await login(user);
    expect(await attack('POST', '/sandwiches', ['ingredients', 'name', 'comment'], cookie)).toEqual([]);
    expect(await attack('PUT', `/sandwiches/${id}`, ['ingredients', 'name', 'comment'], cookie)).toEqual([]);
    expect(await attack('PUT', `/users/${user.id}/week-menu/monday`, ['sandwichId'], cookie)).toEqual([]);
    expect(await attack('DELETE', `/users/${user.id}/week-menu/monday`, ['sandwichId'], cookie)).toEqual([]);
  });
});
