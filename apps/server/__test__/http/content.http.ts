import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_INGREDIENTS_COUNT } from '@sandwicheck/shared';
import sharp from 'sharp';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import {
  type Answer,
  api,
  CLIENT_ORIGIN,
  collection,
  createBread,
  createFamily,
  createIngredient,
  createSandwich,
  createUser,
  formData,
  login,
  mailTo,
  mutate,
  newId,
  png,
  query,
  readUser,
  type Reply,
  send,
  type TestUser,
} from './client.ts';

const uploaded = (folder: string): Promise<string[]> => fs.readdir(path.join(inject('uploadsDir'), folder));

const writeUpload = (folder: string, file: string, content: Buffer): Promise<void> =>
  fs.writeFile(path.join(inject('uploadsDir'), folder, file), content);

let bread: Awaited<ReturnType<typeof createBread>>;
let cheese: Awaited<ReturnType<typeof createIngredient>>;
let tomato: Awaited<ReturnType<typeof createIngredient>>;
beforeAll(async () => {
  bread = await createBread();
  cheese = await createIngredient({ dietaryPreferences: ['vegetarian', 'kosher', 'dairy'] });
  tomato = await createIngredient({ type: 'toppings', dietaryPreferences: ['vegan', 'kosher'] });
  await collection('ingredients').updateOne({ _id: bread._id }, { $set: { dietaryPreferences: ['vegan', 'kosher'] } });
});

const layers = (): { ingredientId: string; portion?: string }[] => [
  { ingredientId: bread.id },
  { ingredientId: cheese.id, portion: 'full' },
  { ingredientId: tomato.id, portion: 'half' },
];

describe('sandwiches', () => {
  let author: TestUser;
  let cookie: string;
  beforeAll(async () => {
    author = await createUser({ name: 'Anna Author' });
    cookie = await login(author);
  });
  const save = (body: object): Promise<Answer> => mutate('sandwiches.create', body, { cookie });

  it('are saved with a picture, the author and the diet of all layers', async () => {
    const reply = await save({ name: ' Lunch ', ingredients: layers(), comment: 'line one\nline two' });
    expect(reply.status).toBe(200);
    const { data } = reply;
    expect(data).toMatchObject({
      name: 'Lunch',
      comment: 'line one\nline two',
      authorName: 'Anna',
      votesCount: 0,
    });
    expect(data.dietaryPreferences.toSorted()).toEqual(['kosher', 'vegetarian']);
    expect(await uploaded('sandwiches')).toContain(data.image);
    expect((await send('GET', `/uploads/sandwiches/${data.image}`)).status).toBe(200);
    expect((await query('sandwiches.byId', { sandwichId: data.id })).data).toEqual(data);
    expect(((await readUser(author)).sandwiches as unknown[]).map(String)).toContain(data.id);
  });

  it('are refused without bread first, with too few or unknown layers, or odd portions', async () => {
    const [first, second] = layers();
    const bad = [
      { name: 'Lunch', ingredients: [first] },
      { name: 'Lunch', ingredients: [second, first] },
      { name: 'Lunch', ingredients: [first, { ingredientId: newId().toString(), portion: 'full' }] },
      { name: 'Lunch', ingredients: [first, { ingredientId: 'nope', portion: 'full' }] },
      { name: 'Lunch', ingredients: [first, { ...second, portion: 'huge' }] },
      { name: 'x', ingredients: layers() },
      { name: 'Lunch', ingredients: layers(), comment: 'x'.repeat(2000) },
      { name: 'Lunch', ingredients: layers(), comment: '\n'.repeat(50) + 'x' + '\n'.repeat(50) + 'y' },
    ];
    for (const body of bad) {
      expect((await save(body)).status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
  });

  it('can have as many layers as the builder allows, but not more', async () => {
    const fillings = await Promise.all(Array.from({ length: MAX_INGREDIENTS_COUNT - 1 }, () => createIngredient()));
    const ingredients = [
      { ingredientId: bread.id },
      ...fillings.map(({ id }) => ({ ingredientId: id, portion: 'double' })),
    ];
    const reply = await save({ name: 'Tower', ingredients });
    expect(reply.status).toBe(200);
    expect((await send('GET', `/uploads/sandwiches/${reply.data.image}`)).status).toBe(200);

    const tooMany = [...ingredients, { ingredientId: cheese.id, portion: 'half' }];
    expect((await save({ name: 'Tower', ingredients: tooMany })).status).toBe(400);
  });

  it('can have one ingredient in many layers, each with its own portion', async () => {
    const saveCheese = async (...portions: string[]): Promise<Answer['data']> => {
      const cheeses = portions.map((portion) => ({ ingredientId: cheese.id, portion }));
      const reply = await save({ name: 'Cheesy', ingredients: [{ ingredientId: bread.id }, ...cheeses] });
      expect(reply.status, portions.join(', ')).toBe(200);
      return reply.data;
    };
    const mixed = await saveCheese('half', 'double');
    expect(mixed.ingredients.slice(1).map(({ portion }: { portion: string }) => portion)).toEqual(['half', 'double']);
    expect((await saveCheese('half', 'double')).image).toBe(mixed.image);
    for (const portions of [['double', 'double'], ['double', 'half'], ['half'], ['half', 'double', 'double']]) {
      expect((await saveCheese(...portions)).image, portions.join(', ')).not.toBe(mixed.image);
    }
  });

  it('can be changed by the author for some time, and the old picture goes', async () => {
    const own = await createIngredient();
    const mine = [...layers(), { ingredientId: own.id, portion: 'double' }];
    const { data } = await save({ name: 'First', ingredients: mine });
    const change = { sandwichId: data.id, name: 'Second', ingredients: layers().slice(0, 2) };
    const update = (): Promise<Answer> => mutate('sandwiches.update', change, { cookie });
    const copy = data.image.replace('.png', '.webp');
    expect((await send('GET', `/uploads/webp/650/sandwiches/${copy}`)).status).toBe(200);
    expect(await uploaded('webp/650/sandwiches')).toContain(copy);
    const reply = await update();
    expect(reply.data).toMatchObject({ name: 'Second', id: data.id });
    expect(reply.data.image).not.toBe(data.image);
    expect(await uploaded('sandwiches')).not.toContain(data.image);
    expect(await uploaded('webp/650/sandwiches')).not.toContain(copy);
    expect((await send('GET', `/uploads/webp/650/sandwiches/${copy}`)).status).toBe(404);

    await collection('sandwiches').updateOne({ name: 'Second' }, { $set: { createdAt: new Date(0) } });
    expect((await update()).status).toBe(403);
  });

  it('stay for everyone when the author removes them', async () => {
    const { data } = await save({ name: 'Leaving', ingredients: layers() });
    expect((await mutate('sandwiches.remove', { sandwichId: data.id }, { cookie })).status).toBe(200);
    const left = (await query('sandwiches.byId', { sandwichId: data.id })).data;
    expect(left).toMatchObject({ name: 'Leaving', authorName: 'people' });
    expect(((await readUser(author)).sandwiches as unknown[]).map(String)).not.toContain(data.id);
  });

  it('get one vote per person', async () => {
    const { id } = await createSandwich();
    const voter = await createUser();
    const voterCookie = await login(voter);
    const vote = (sandwichId = id): Promise<Answer> =>
      mutate('sandwiches.vote', { sandwichId }, { cookie: voterCookie });
    const replies = await Promise.all([vote(), vote(), vote()]);
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect((await vote()).data.votesCount).toBe(1);
    expect(((await readUser(voter)).favoriteSandwiches as unknown[]).map(String)).toEqual([id]);
    expect((await vote(newId().toString())).status).toBe(404);
    expect((await vote('nope')).status).toBe(400);
  });

  it('are listed by date or votes, filtered and in pages', async () => {
    const topping = await createIngredient({ type: 'toppings', dietaryPreferences: ['halal'] });
    const make = async (name: string, votesCount: number, age: number): Promise<string> => {
      const { _id, id } = await createSandwich();
      const ingredients = [{ ingredientId: bread._id }, { ingredientId: topping._id, portion: 'full' }];
      const createdAt = new Date(Date.now() - age * 60_000);
      await collection('sandwiches').updateOne(
        { _id },
        { $set: { name, votesCount, createdAt, ingredients, dietaryPreferences: ['halal'] } },
      );
      return id;
    };
    const [older, newer] = [await make('Older', 7, 10), await make('Newer', 3, 5)];
    const list = async (filter: object = {}): Promise<string[]> => {
      const { data } = await query('sandwiches.list', { ingredients: topping.id, ...filter });
      return data.map(({ id }: { id: string }) => id);
    };
    expect(await list()).toEqual([newer, older]);
    expect(await list({ sortBy: 'votesCount' })).toEqual([older, newer]);
    expect(await list({ limit: '1', page: '2' })).toEqual([older]);
    expect(await list({ dietaryPreferences: 'halal' })).toEqual([newer, older]);
    expect(await list({ dietaryPreferences: 'halal|vegan' })).toEqual([]);
    expect((await query('sandwiches.list', { limit: '100000' })).data.length).toBeLessThanOrEqual(100);
  });
});

describe('WebP copies of pictures', () => {
  const copyOf = (imageBase: string, width = 650): string => `/uploads/webp/${width}/ingredients/${imageBase}.webp`;

  it('are small, and kept by the browser', async () => {
    await writeUpload('sandwiches', 'big.png', await png(700));
    for (const width of [300, 500, 650]) {
      const url = `/uploads/webp/${width}/sandwiches/big.webp`;
      const reply = await send('GET', url, { headers: { Origin: CLIENT_ORIGIN } });
      expect(reply.status).toBe(200);
      expect(reply.headers['content-type']).toBe('image/webp');
      expect(reply.headers['cache-control']).toMatch(/max-age=[1-9]/);
      expect(reply.headers['access-control-allow-origin']).toBe(CLIENT_ORIGIN);
      expect(await sharp(reply.buffer).metadata()).toMatchObject({ format: 'webp', width, hasAlpha: true });

      const headers = { 'If-None-Match': String(reply.headers.etag) };
      expect((await send('GET', url, { headers })).status).toBe(304);
    }
  });

  it('follow a replaced picture, also when many ask at once', async () => {
    const { imageBase } = await createBread();
    const old = await send('GET', copyOf(imageBase));
    await writeUpload('ingredients', `${imageBase}.png`, await png(300));
    const replies = await Promise.all(Array.from({ length: 20 }, () => send('GET', copyOf(imageBase))));
    for (const reply of replies) {
      expect(reply.status).toBe(200);
      expect(reply.headers.etag).not.toBe(old.headers.etag);
      expect((await sharp(reply.buffer).metadata()).width).toBe(300);
    }
  });

  it('do not exist without the picture, in other sizes or for profile pictures', async () => {
    const { imageBase } = await createBread();
    await writeUpload('profile-pictures', 'someone.png', await png());
    const urls = [
      copyOf('nothing'),
      copyOf(imageBase, 4000),
      copyOf(imageBase, 500),
      copyOf(`..%2fingredients%2f${imageBase}`),
      copyOf('someone').replace('ingredients', 'profile-pictures'),
      copyOf(imageBase).replace('.webp', '.png'),
    ];
    for (const url of urls) {
      const reply = await send('GET', url);
      expect(reply.status, url).toBe(404);
      expect(reply.headers['cache-control'], url).toBeUndefined();
    }
  });
});

describe('ingredients', () => {
  it('are listed with a filter by type and diet, without internal fields', async () => {
    const all = (await query('ingredients.list')).data;
    expect(all.length).toBeGreaterThanOrEqual(3);
    expect(all[0]).not.toHaveProperty('_id');
    const breads = (await query('ingredients.list', { type: 'bread' })).data;
    expect(new Set(breads.map(({ type }: { type: string }) => type))).toEqual(new Set(['bread']));
    const vegan = (await query('ingredients.list', { dietaryPreferences: 'vegan,kosher' })).data;
    expect(vegan.map(({ id }: { id: string }) => id)).toEqual(expect.arrayContaining([bread.id, tomato.id]));
    const get = (ingredientId: string): Promise<Answer> => query('ingredients.byId', { ingredientId });
    expect((await get(cheese.id)).data.id).toBe(cheese.id);
    expect((await get(newId().toString())).status).toBe(404);
  });

  it('are added, changed and removed by an admin, with their pictures', async () => {
    const cookie = await login(await createUser({ roles: ['user', 'admin'] }));
    const image = await png();
    const fields = { name: 'Rye', type: 'bread', shape: 'round', displayPriority: '10' };
    const files = [
      { field: 'imageBread', content: image },
      { field: 'imageBreadSliced', content: image },
    ];
    const missing = await api('POST', '/ingredients', { cookie, ...formData(fields, files.slice(0, 1)) });
    expect(missing.status).toBe(400);

    const created = await api('POST', '/ingredients', { cookie, ...formData(fields, files) });
    expect(created.status).toBe(201);
    const { id, imageBase } = created.json.data;
    expect(created.json.data).toMatchObject({ name: 'Rye', type: 'bread', shape: 'round', displayPriority: 10 });
    const pictures = async (): Promise<string[]> =>
      (await uploaded('ingredients')).filter((file) => file.startsWith(imageBase));
    expect(await pictures()).toHaveLength(2);
    expect((await send('GET', `/uploads/ingredients/${(await pictures())[0]}`)).status).toBe(200);
    expect((await send('GET', `/uploads/webp/650/ingredients/${imageBase}.webp`)).status).toBe(200);

    const renamed = await api('PUT', `/ingredients/${id}`, { cookie, ...formData({ ...fields, name: 'Dark Rye' }) });
    expect(renamed.json.data.name).toBe('Dark Rye');
    const swapped = await api('PUT', `/ingredients/${id}`, { cookie, ...formData({ ...fields, type: 'cheese' }) });
    expect(swapped.status).toBe(400);

    expect((await mutate('ingredients.remove', { ingredientId: id }, { cookie })).status).toBe(200);
    expect(await pictures()).toEqual([]);
    expect(await uploaded('webp/650/ingredients')).not.toContain(`${imageBase}.webp`);
  });

  it('keep all their pictures when replacing one fails', async () => {
    const cookie = await login(await createUser({ roles: ['user', 'admin'] }));
    const { id, imageBase } = await createIngredient({ type: 'cheese' });
    // A folder in the place of one picture makes writing it fail, as a full disk would.
    const blocked = path.join(inject('uploadsDir'), 'ingredients', `${imageBase}_round_half.png`);
    await fs.rm(blocked);
    await fs.mkdir(blocked);

    const fields = { name: 'Gouda', type: 'cheese', displayPriority: '5' };
    const files = [
      { field: 'imageRoundFull', content: await png(20) },
      { field: 'imageRoundHalf', content: await png(20) },
    ];
    const failed = await api('PUT', `/ingredients/${id}`, { cookie, ...formData(fields, files) });
    expect(failed.status).toBe(500);
    // Nothing about the reason, which names a folder of the server.
    expect(failed.json).toEqual({ success: false, error: { message: 'Internal Server Error' } });
    for (const portion of ['full', 'double']) {
      expect((await send('GET', `/uploads/ingredients/${imageBase}_round_${portion}.png`)).status, portion).toBe(200);
    }
    const drafts = async (): Promise<string[]> =>
      (await uploaded('ingredients')).filter((file) => file.endsWith('.part'));
    await expect.poll(drafts).toEqual([]);
  });

  it('cannot be removed while a sandwich uses them', async () => {
    const admin = await login(await createUser({ roles: ['user', 'admin'] }));
    await mutate('sandwiches.create', { name: 'Uses all', ingredients: layers() }, { cookie: admin });
    expect((await mutate('ingredients.remove', { ingredientId: cheese.id }, { cookie: admin })).status).toBe(400);
  });
});

describe('profiles', () => {
  it('show the sandwiches and the family, without secrets', async () => {
    const { parent, child } = await createFamily();
    const cookie = await login(parent);
    await createSandwich(parent);
    for (const name of ['users.current', 'users.byId']) {
      const reply = await query(name, { userId: parent.id }, { cookie });
      expect(reply.data).toMatchObject({ id: parent.id, children: [{ id: child.id }] });
      expect(reply.data.sandwiches[0].name).toBe('Test sandwich');
      expect(reply.text).not.toMatch(/\$2[aby]\$|"password"|Token|passwordChangedAt/);
    }
  });

  it('take a new name, also on the sandwiches, and a diet', async () => {
    const user = await createUser();
    const { _id } = await createSandwich(user);
    const cookie = await login(user);
    const body = { name: 'Brand New', dietaryPreferences: ['kosher', 'vegan'] };
    const reply = await api('PUT', `/users/${user.id}`, { cookie, body });
    expect(reply.json.data).toMatchObject(body);
    expect((await collection('sandwiches').findOne({ _id }))?.authorName).toBe('Brand');
    expect((await api('PUT', `/users/${user.id}`, { cookie, body: { name: 'x' } })).status).toBe(400);
  });

  it('keep special characters in names as typed', async () => {
    const user = await createUser();
    const reply = await api('PUT', `/users/${user.id}`, { cookie: await login(user), body: { name: 'Tom & <Jo>' } });
    expect(reply.json.data.name).toBe('Tom & <Jo>');
  });

  it('get no mail when the change is refused', async () => {
    const user = await createUser();
    const { parent, child } = await createFamily();
    const [userCookie, parentCookie] = [await login(user), await login(parent)];
    const change = (id: string, cookie: string, body: object): Promise<Reply> =>
      api('PUT', `/users/${id}`, { cookie, body });
    const address = (name: string): string => `${name}-${user.id}@example.com`;

    expect((await change(user.id, userCookie, { email: address('a'), name: 'x' })).status).toBe(400);
    expect((await change(child.id, parentCookie, { email: address('b'), name: 'x' })).status).toBe(400);
    const several = `${address('c')},${address('d')}`;
    expect((await change(user.id, userCookie, { email: several })).status).toBe(400);
    // Once this later one is here, the others would be too.
    expect((await change(user.id, userCookie, { email: address('e') })).status).toBe(200);
    expect(await mailTo(address('e'))).toBeTruthy();
    for (const name of ['a', 'b', 'c', 'd']) {
      expect(await mailTo(address(name), { waitMs: 200 }), name).toBeUndefined();
    }
  });

  it('need a new confirmation after an email change, and never reveal a taken email', async () => {
    const [user, other] = [await createUser(), await createUser()];
    const cookie = await login(user);
    const taken = await api('PUT', `/users/${user.id}`, { cookie, body: { email: other.email } });
    expect(taken.status).toBe(400);
    expect(taken.text).not.toContain(other.email);

    const email = `changed-${user.email}`;
    expect((await api('PUT', `/users/${user.id}`, { cookie, body: { email } })).status).toBe(200);
    expect(await mailTo(email)).toMatch(/confirm-email/);
    expect(await readUser(user)).toMatchObject({ email, emailConfirmed: false, emailOwnerUnverified: true });
  });

  it('cannot be used to flood a mailbox with confirmation mails', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const target = `target-${user.id}@example.com`;
    const moveTo = async (email: string): Promise<number> =>
      (await api('PUT', `/users/${user.id}`, { cookie, body: { email } })).status;
    for (let round = 0; round < 3; round++) {
      expect(await moveTo(target)).toBe(200);
      expect(await moveTo(user.email)).toBe(200);
    }
    expect(await moveTo(target)).toBe(429);
    expect(await readUser(user)).toMatchObject({ email: user.email });
    // The owner of the address can still ask for a reset link.
    expect((await api('POST', '/auth/forgot-password', { body: { email: target } })).status).toBe(200);
  });

  it('leave the diet of a child to the parent, until the parent allows it', async () => {
    const { parent, child } = await createFamily();
    // Two browsers of the parent: on one they use the app as the child.
    const [parentCookie, childCookie] = [await login(parent), await login(parent)];
    await mutate('session.loginChild', { childId: child.id }, { cookie: childCookie });
    const update = (cookie: string, body: object): Promise<Reply> => api('PUT', `/users/${child.id}`, { cookie, body });
    expect((await update(childCookie, { dietaryPreferences: ['vegan'] })).status).toBe(403);
    expect((await update(childCookie, { canChangeDiet: true })).status).toBe(403);
    expect((await update(parentCookie, { canChangeDiet: true })).status).toBe(200);
    expect((await update(childCookie, { dietaryPreferences: ['vegan'] })).status).toBe(200);
  });

  it('unlink a child with its own email, but never one without', async () => {
    const { parent, child } = await createFamily();
    const cookie = await login(parent);
    const unlink = (unlinkChildId: string): Promise<Reply> =>
      api('PUT', `/users/${parent.id}`, { cookie, body: { unlinkChildId } });
    expect((await unlink(child.id)).status).toBe(403);
    await collection('users').updateOne(
      { _id: child._id },
      { $set: { email: `child-${child.id}@example.com` }, $unset: { isTetheredChild: 1 } },
    );
    expect((await unlink(child.id)).status).toBe(200);
    expect((await readUser(child)).parents).toEqual([]);
    expect((await readUser(parent)).children).toEqual([]);
  });

  it('take a picture, shrink it, and remove it', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const url = `/users/${user.id}`;
    const form = formData({}, [{ field: 'profilePicture', content: await png(200) }]);
    const reply = await api('PUT', url, { cookie, ...form });
    expect(reply.json.data.profilePicture).toBe(`${user.id}.jpeg`);
    expect((await send('GET', `/uploads/profile-pictures/${user.id}.jpeg`)).status).toBe(200);
    const fake = formData({}, [{ field: 'profilePicture', content: Buffer.from('not a picture') }]);
    expect((await api('PUT', url, { cookie, ...fake })).status).toBe(400);
    await api('PUT', url, { cookie, body: { removeProfilePicture: true } });
    expect((await send('GET', `/uploads/profile-pictures/${user.id}.jpeg`)).status).toBe(404);
  });

  it('are deleted, while the sandwiches stay without a name', async () => {
    const { parent, child } = await createFamily();
    const { _id } = await createSandwich(parent);
    const cookie = await login(parent);
    expect((await mutate('users.remove', { userId: parent.id }, { cookie })).status).toBe(200);
    expect(await collection('users').findOne({ _id: parent._id })).toBeNull();
    expect((await collection('sandwiches').findOne({ _id }))?.authorName).toBe('people');
    expect((await readUser(child)).parents).toEqual([]);
    expect((await query('users.current', {}, { cookie })).status).toBe(401);
  });
});

describe('the week menu', () => {
  it('counts sandwiches per day, up to ten', async () => {
    const user = await createUser();
    const cookie = await login(user);
    const { id: sandwichId } = await createSandwich();
    const change = (name: string, input: object): Promise<Answer> =>
      mutate(name, { userId: user.id, day: 'monday', sandwichId, ...input }, { cookie });
    const add = (input = {}): Promise<Answer> => change('users.addToWeekMenu', input);
    const remove = (): Promise<Answer> => change('users.removeFromWeekMenu', {});
    expect((await add()).data).toMatchObject([{ sandwichId, quantity: 1 }]);
    expect((await add()).data).toMatchObject([{ sandwichId, quantity: 2 }]);
    expect((await remove()).data).toMatchObject([{ sandwichId, quantity: 1 }]);
    expect((await remove()).data).toEqual([]);
    expect((await remove()).status).toBe(400);
    expect((await add({ day: 'someday' })).status).toBe(400);
    expect((await add({ sandwichId: undefined })).status).toBe(400);
    expect((await add({ sandwichId: newId().toString() })).status).toBe(404);
    for (let count = 0; count < 10; count++) {
      expect((await add({ day: 'friday' })).status).toBe(200);
    }
    expect((await add({ day: 'friday' })).status).toBe(400);
  });
});
