import { ROLE, type Role } from '@sandwicheck/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { appRouter } from '../../trpc/router.ts';
import {
  api,
  collection,
  cookiesOf,
  createBread,
  createFamily,
  createIngredient,
  createSandwich,
  createUser,
  FOREIGN_ORIGIN,
  formData,
  login,
  newId,
  type Reply,
  send,
  type TestUser,
} from './client.ts';

const { procedures } = appRouter._def;
const isMutation = (name: string): boolean =>
  (procedures as unknown as Record<string, { _def: { type: string } }>)[name]?._def.type === 'mutation';

type Options = Parameters<typeof send>[2];

/** Call a procedure the way the client does. */
const call = (name: string, input: unknown = {}, options: Options = {}): Promise<Reply> =>
  isMutation(name)
    ? send('POST', `/api/trpc/${name}`, { ...options, body: input })
    : send('GET', `/api/trpc/${name}?input=${encodeURIComponent(JSON.stringify(input))}`, options);

let stranger: TestUser;
let strangersSandwich: { id: string };
beforeAll(async () => {
  stranger = await createUser({ name: 'Someone Else' });
  strangersSandwich = await createSandwich(stranger);
});

const PUBLIC = [
  'ingredients.list',
  'ingredients.byId',
  'sandwiches.list',
  'sandwiches.byId',
  'session.canUseGoogle',
  'session.startGoogleLogin',
];
const ANY_USER = [
  'sandwiches.create',
  'sandwiches.vote',
  'users.current',
  'session.get',
  'session.createChild',
  'session.createInvite',
];
const WITH_ROLE: Record<string, Role> = {
  'ingredients.remove': ROLE.admin,
  'users.list': ROLE.admin,
  'session.loginChild': ROLE.parent,
  'session.switchToParent': ROLE.child,
};
const OWNED = [
  'sandwiches.update',
  'sandwiches.remove',
  'users.byId',
  'users.update',
  'users.remove',
  'users.addToWeekMenu',
  'users.removeFromWeekMenu',
];
const PRIVATE = [...ANY_USER, ...Object.keys(WITH_ROLE), ...OWNED];

/** Input that names what belongs to the stranger. */
const strangersInput = (): Record<string, string> => ({
  userId: stranger.id,
  sandwichId: strangersSandwich.id,
  ingredientId: newId().toString(),
  day: 'monday',
  name: 'Hacked',
});

const expectStrangerUntouched = async (): Promise<void> => {
  expect(await collection('users').findOne({ _id: stranger._id })).toMatchObject({ name: 'Someone Else' });
  expect(await collection('sandwiches').countDocuments({ authorId: stranger._id, name: 'Test sandwich' })).toBe(1);
};

describe('who may call a procedure', () => {
  it('is decided here for every one of them', () => {
    expect([...PUBLIC, ...PRIVATE].toSorted()).toEqual(Object.keys(procedures).toSorted());
  });

  it.each(PUBLIC)('%s: everyone', async (name) => {
    expect([200, 404]).toContain((await call(name, strangersInput())).status);
  });

  it.each(PRIVATE)('%s: nobody without a login', async (name) => {
    const reply = await call(name, strangersInput());
    expect(reply.status).toBe(401);
    expect(reply.json.error).toMatchObject({
      message: 'Not authorized, no token',
      data: { status: 401, message: 'Not authorized, no token' },
    });
  });

  it.each(Object.entries(WITH_ROLE))('%s: only the role %s', async (name) => {
    const cookie = await login(await createUser({ roles: ['user'] }));
    expect((await call(name, strangersInput(), { cookie })).status).toBe(403);
  });

  it.each(['session.createChild', 'session.createInvite'])('%s: not a child', async (name) => {
    const { parent } = await createFamily();
    const cookie = await login(await createUser({ roles: ['user', 'child'], parents: [parent._id] }));
    expect((await call(name, strangersInput(), { cookie })).status).toBe(403);
  });

  it.each(OWNED)('%s: not a stranger, also not a parent or someone with an own sandwich', async (name) => {
    const { parent } = await createFamily();
    const author = await createUser();
    const own = await createSandwich(author);
    for (const [user, input] of [
      [parent, strangersInput()],
      [author, strangersInput()],
      [author, name.startsWith('users') ? { ...strangersInput(), sandwichId: own.id } : strangersInput()],
    ] as const) {
      expect((await call(name, input, { cookie: await login(user) })).status).toBe(403);
    }
    await expectStrangerUntouched();
  });

  it.each(OWNED)('%s: not without the id, or with a list of ids', async (name) => {
    const cookie = await login(await createUser());
    const { userId: _userId, sandwichId: _sandwichId, ...rest } = strangersInput();
    const ids = { userId: [stranger.id], sandwichId: [strangersSandwich.id] };
    for (const input of [rest, { ...rest, userId: '', sandwichId: '' }, { ...rest, ...ids }, null, 5, []]) {
      expect((await call(name, input, { cookie })).status, JSON.stringify(input)).toBe(400);
    }
    await expectStrangerUntouched();
  });
});

describe('a request to tRPC', () => {
  it('holds one call only, so limits cannot be dodged', async () => {
    const batch = await send('GET', '/api/trpc/ingredients.list,sandwiches.list?batch=1&input=%7B%7D');
    expect(batch.status).toBe(400);
    const cookie = await login(await createUser());
    const body = { 0: { sandwichId: strangersSandwich.id }, 1: { sandwichId: strangersSandwich.id } };
    const votes = await send('POST', '/api/trpc/sandwiches.vote,sandwiches.vote?batch=1', { cookie, body });
    expect(votes.status).toBe(400);
  });

  it('counts towards the limit of the whole API', async () => {
    const ip = '203.0.113.77';
    const statuses = new Set<number>();
    for (let batch = 0; batch < 10; batch++) {
      const replies = await Promise.all(Array.from({ length: 50 }, () => call('nope', {}, { ip })));
      for (const { status } of replies) {
        statuses.add(status);
      }
    }
    expect([...statuses]).toEqual([404]);
    expect((await call('ingredients.list', {}, { ip })).status).toBe(429);
  });

  it('changes nothing when it comes from another website', async () => {
    const user = await createUser({ name: 'Before' });
    const cookie = await login(user);
    const input = { userId: user.id, name: 'After' };
    const url = '/api/trpc/users.update';
    const json = JSON.stringify(input);

    const foreign = await call('users.update', input, { cookie, headers: { Origin: FOREIGN_ORIGIN } });
    expect(foreign.status).toBe(403);
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();

    const viaLink = await send('GET', `${url}?input=${encodeURIComponent(json)}`, { cookie });
    expect(viaLink.status).toBe(405);
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'application/octet-stream', '']) {
      const reply = await send('POST', url, { cookie, body: json, headers: { 'Content-Type': type } });
      expect(reply.status, type).toBe(415);
    }
    expect((await send('POST', url, { cookie, ...formData({ userId: user.id, name: 'After' }) })).status).toBe(415);
    expect(await collection('users').findOne({ _id: user._id })).toMatchObject({ name: 'Before' });
  });

  it.each([false, true])('may be 5 KB at most, also as a form (chunked: %s)', async (chunked) => {
    const big = await call('sandwiches.vote', { sandwichId: 'x'.repeat(6000) }, { chunked });
    expect(big.status).toBe(413);
    const form = formData({ name: 'x'.repeat(50_000) });
    expect([413, 415]).toContain((await send('POST', '/api/trpc/sandwiches.vote', { ...form, chunked })).status);
  });

  it('is refused with a clear answer, without details of the server', async () => {
    const wrong = await call('sandwiches.list', { sortBy: { $gt: '' } });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.data).toEqual({ status: 400, message: 'Invalid value for "sortBy"' });

    const cookie = await login(await createUser());
    const broken = [
      await send('GET', '/api/trpc/ingredients.list?input={secret'),
      await send('POST', '/api/trpc/sandwiches.vote', {
        cookie,
        body: '{"secret"',
        headers: { 'Content-Type': 'application/json' },
      }),
    ];
    for (const reply of broken) {
      expect(reply.status).toBe(400);
      expect(reply.text).not.toMatch(/secret|JSON at|position|stack|node_modules/);
    }

    const missing = await call('sandwiches.byId', { sandwichId: 'not-an-id' });
    expect(missing.status).toBe(404);
    expect((await call('nope')).status).toBe(404);
    expect((await call('__proto__.constructor')).status).toBe(404);
  });

  it('hides an internal error, and still has the security headers', async () => {
    const broken = await createIngredient({}, { withImages: false });
    const ingredients = [{ ingredientId: (await createBread()).id }, { ingredientId: broken.id, portion: 'full' }];
    const cookie = await login(await createUser());
    const reply = await call('sandwiches.create', { name: 'Broken sandwich', ingredients }, { cookie });
    expect(reply.status).toBe(500);
    expect(reply.json.error.data).toEqual({ message: 'Internal Server Error' });
    expect(reply.json.error.message).toBe('Internal Server Error');
    expect(reply.text).not.toMatch(/stack|node_modules|uploads|ENOENT/i);
    expect(reply.headers['x-frame-options']).toBe('DENY');
    expect(reply.headers['content-security-policy']).toContain("default-src 'none'");
  });
});

describe('the answers', () => {
  it('are the same as those of the plain addresses', async () => {
    const { parent, child } = await createFamily();
    const sandwich = await createSandwich(parent);
    const cheese = await createIngredient();
    const cookie = await login(parent);
    const admin = await login(await createUser({ roles: ['user', 'admin'] }));
    const pairs: [string, unknown, string, string?][] = [
      ['ingredients.list', { type: 'cheese' }, '/ingredients?type=cheese'],
      ['ingredients.byId', { ingredientId: cheese.id }, `/ingredients/${cheese.id}`],
      ['sandwiches.list', { sortBy: 'votesCount', limit: '5' }, '/sandwiches?sortBy=votesCount&limit=5'],
      ['sandwiches.byId', { sandwichId: sandwich.id }, `/sandwiches/${sandwich.id}`],
      ['users.current', {}, '/users/current', cookie],
      ['users.byId', { userId: child.id }, `/users/${child.id}`, cookie],
      ['session.get', {}, '/auth/session', cookie],
    ];
    for (const [name, input, url, as] of pairs) {
      const [trpc, rest] = await Promise.all([call(name, input, { cookie: as }), api('GET', url, { cookie: as })]);
      expect(trpc.status, name).toBe(200);
      expect(trpc.json.result.data, name).toEqual(rest.json.data);
    }
    const everyone = await call('users.list', {}, { cookie: admin });
    expect(everyone.json.result.data.length).toBeGreaterThan(1);
    expect(everyone.text).not.toMatch(/\$2[aby]\$|"password"|Token|passwordChangedAt|emailOwnerUnverified/);
  });

  it('follow the life of a sandwich', async () => {
    const author = await createUser();
    const cookie = await login(author);
    const layers = [await createBread(), await createIngredient(), await createIngredient()];
    const ingredients = layers.map(({ id }) => ({ ingredientId: id, portion: 'full' }));

    const created = await call('sandwiches.create', { name: 'Tom & Jo <3', ingredients }, { cookie });
    expect(created.status).toBe(200);
    const { id } = created.json.result.data;
    expect(created.json.result.data).toMatchObject({ name: 'Tom & Jo <3', authorId: author.id, votesCount: 0 });

    const changed = await call('sandwiches.update', { sandwichId: id, name: 'Short', ingredients }, { cookie });
    expect(changed.json.result.data).toMatchObject({ id, name: 'Short' });

    const voter = await login(await createUser());
    await call('sandwiches.vote', { sandwichId: id }, { cookie: voter });
    const voted = await call('sandwiches.vote', { sandwichId: id }, { cookie: voter });
    expect(voted.json.result.data).toMatchObject({ votesCount: 1 });

    const menu = { userId: author.id, day: 'monday', sandwichId: id };
    const added = await call('users.addToWeekMenu', menu, { cookie });
    expect(added.json.result.data).toMatchObject([{ sandwichId: id, quantity: 1 }]);
    expect((await call('users.removeFromWeekMenu', menu, { cookie })).json.result.data).toEqual([]);

    expect((await call('sandwiches.remove', { sandwichId: id }, { cookie })).status).toBe(200);
    expect((await call('sandwiches.byId', { sandwichId: id })).json.result.data.authorName).toBe('people');
  });

  it('switch between a parent and a child', async () => {
    const { parent, child } = await createFamily();
    const cookie = await login(parent);
    const getSession = async (): Promise<Record<string, unknown>> =>
      (await call('session.get', {}, { cookie })).json.result.data;

    await call('session.loginChild', { childId: child.id }, { cookie });
    expect(await getSession()).toMatchObject({ activeUser: { id: child.id }, actingAsChild: true });
    await call('session.switchToParent', {}, { cookie });
    expect(await getSession()).toMatchObject({ activeUser: { id: parent.id }, actingAsChild: false });
    expect((await call('session.loginChild', { childId: stranger.id }, { cookie })).status).toBe(403);
  });

  it('move the end of a session along, with a safe cookie', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const expiresAt = new Date(Date.now() + 60_000);
    await collection('sessions').updateOne({ userId: user._id }, { $set: { expiresAt } });
    const reply = await call('session.get', {}, { cookie });
    expect(reply.headers['set-cookie']).toHaveLength(1);
    for (const part of [/HttpOnly/, /Secure/, /SameSite=Strict/, /^__Host-session=/]) {
      expect(reply.headers['set-cookie']?.[0]).toMatch(part);
    }
    expect(cookiesOf(reply)).toBe(cookie);
  });

  it('create a child and an invite, and change a profile', async () => {
    const parent = await createUser({ roles: ['user', 'parent'] });
    const cookie = await login(parent);
    const created = await call('session.createChild', { name: 'Kid' }, { cookie });
    expect(created.json.result.data).toMatchObject({ name: 'Kid' });
    expect((await call('session.createInvite', {}, { cookie })).json.result.data.token).toMatch(/./);

    const change = { userId: created.json.result.data.id, dietaryPreferences: ['kosher'], roles: ['admin'] };
    const changed = await call('users.update', change, { cookie });
    expect(changed.json.result.data).toMatchObject({ dietaryPreferences: ['kosher'] });
    expect(changed.json.result.data.roles).not.toContain('admin');

    expect((await call('users.remove', { userId: parent.id }, { cookie })).status).toBe(200);
    expect(await collection('users').findOne({ _id: parent._id })).toBeNull();
  });

  it('let an admin remove an ingredient', async () => {
    const admin = await login(await createUser({ roles: ['user', 'admin'] }));
    const { id, _id } = await createIngredient();
    expect((await call('ingredients.remove', { ingredientId: id }, { cookie: admin })).status).toBe(200);
    expect(await collection('ingredients').findOne({ _id })).toBeNull();
  });
});
