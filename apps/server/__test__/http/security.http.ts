import fs from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, inject, it } from 'vitest';
import {
  api,
  CLIENT_ORIGIN,
  collection,
  createBread,
  createIngredient,
  createSandwich,
  createUser,
  FOREIGN_ORIGIN,
  formData,
  login,
  png,
  type Reply,
  send,
} from './client.ts';

// Every try for an email of its own: only the limits per IP are tested here.
let wrongLogins = 0;
const wrongLogin = (): object => ({ email: `nobody-${++wrongLogins}@example.com`, password: 'wrong-password' });

const expectSecurityHeaders = ({ headers }: Reply): void => {
  expect(headers).toMatchObject({ 'x-content-type-options': 'nosniff' });
  expect(headers['content-security-policy']).toBeTruthy();
  expect(headers['strict-transport-security']).toBeTruthy();
  expect(headers['x-frame-options']).toBeTruthy();
  expect(headers['x-powered-by']).toBeUndefined();
};

describe('security headers', () => {
  it('are on normal and 404 replies', async () => {
    expectSecurityHeaders(await api('GET', '/ingredients'));
    expectSecurityHeaders(await api('GET', '/nothing-here'));
  });

  it('are also on replies that stop early', async () => {
    expectSecurityHeaders(
      await api('POST', '/auth/login', { body: '{bad', headers: { 'Content-Type': 'application/json' } }),
    );
    expectSecurityHeaders(await api('POST', '/auth/login', { body: {}, headers: { Origin: FOREIGN_ORIGIN } }));
  });
});

describe('requests from other websites', () => {
  it.each([
    ['POST', '/auth/login', 'application/json'],
    ['POST', '/auth/login', 'text/plain'],
    ['POST', '/auth/login', 'application/x-www-form-urlencoded'],
    ['POST', '/auth/login', 'multipart/form-data; boundary=x'],
    ['PUT', '/auth/change-password', 'application/json'],
    ['DELETE', '/sandwiches/64b7f0a1c2d3e4f5a6b7c8d9', 'application/json'],
  ])('blocks %s %s as %s', async (method, url, type) => {
    for (const origin of [FOREIGN_ORIGIN, 'null', `${CLIENT_ORIGIN}.evil.example`, 'http://localhost:3000']) {
      const reply = await api(method, url, { body: '{}', headers: { Origin: origin, 'Content-Type': type } });
      expect(reply.status, origin).toBe(403);
    }
  });

  it.each([
    '//api/v1/auth/login',
    '/api//v1/auth/login',
    '/api/v1/auth/login/',
    '/API/v1/auth/login',
    '/%61pi/v1/auth/login',
  ])('never lets %s reach the login', async (url) => {
    const reply = await send('POST', url, { body: wrongLogin(), headers: { Origin: FOREIGN_ORIGIN } });
    expect([403, 404]).toContain(reply.status);
  });

  it('lets our own site and programs without an origin through', async () => {
    const allowed: Record<string, string>[] = [
      { Origin: CLIENT_ORIGIN },
      {},
      { Origin: 'https://x.example', 'Sec-Fetch-Site': 'same-origin' },
    ];
    const statuses = [];
    for (const headers of allowed) {
      statuses.push((await api('POST', '/auth/login', { body: wrongLogin(), headers })).status);
    }
    expect(statuses).toEqual([401, 401, 401]);
  });

  it('may not read replies: only our own site is named in CORS headers', async () => {
    const own = await api('GET', '/ingredients', { headers: { Origin: CLIENT_ORIGIN } });
    expect(own.headers['access-control-allow-origin']).toBe(CLIENT_ORIGIN);
    expect(own.headers['access-control-allow-credentials']).toBe('true');
    expect(own.headers.vary).toMatch(/origin/i);

    const foreign = await api('GET', '/ingredients', { headers: { Origin: FOREIGN_ORIGIN } });
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();

    const preflight = await api('OPTIONS', '/users/current', {
      headers: {
        Origin: CLIENT_ORIGIN,
        'Access-Control-Request-Method': 'PUT',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-methods']).toMatch(/PUT/);
    expect(preflight.headers['access-control-allow-headers']).toMatch(/content-type/i);
  });
});

describe('request bodies', () => {
  const tooBig = { email: 'a@example.com', password: 'p'.repeat(6000) };

  it.each([false, true])('refuses more than 5 KB of JSON (chunked: %s)', async (chunked) => {
    expect((await api('POST', '/auth/login', { body: tooBig, chunked })).status).toBe(413);
  });

  it('refuses HTML forms where JSON is expected', async () => {
    const body = `email=a@example.com&password=${'p'.repeat(90_000)}`;
    const reply = await api('POST', '/auth/login', {
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    expect([413, 415]).toContain(reply.status);
    for (const type of ['application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data; boundary=x']) {
      const headers = { 'Content-Type': type };
      expect((await api('POST', '/auth/login', { body: JSON.stringify(wrongLogin()), headers })).status, type).toBe(
        415,
      );
    }
  });

  it('refuses a form without waiting for its content, so strangers cannot fill the memory', async () => {
    const headers = { 'Content-Type': 'multipart/form-data; boundary=x', 'Content-Length': '200000000' };
    expect((await api('POST', '/auth/login', { body: '--x', headers })).status).toBe(415);
  });

  it('answers broken JSON with a 400', async () => {
    const reply = await api('POST', '/auth/login', { body: '{bad', headers: { 'Content-Type': 'application/json' } });
    expect(reply.status).toBe(400);
    expect(reply.json.success).toBe(false);
  });

  it('does not repeat broken JSON or parser details', async () => {
    const reply = await api('POST', '/auth/login', { body: '{bad', headers: { 'Content-Type': 'application/json' } });
    expect(reply.text).not.toMatch(/bad|unexpected|position|property name/i);
  });

  it('refuses database operators and missing bodies with a 4xx', async () => {
    const bodies = [{ ...wrongLogin(), email: { $gt: '' } }, { ...wrongLogin(), password: { $gt: '' } }, undefined];
    for (const body of bodies) {
      const { status } = await api('POST', '/auth/login', { body });
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
    }
  });

  it('never logs in through __proto__', async () => {
    const user = await createUser();
    const body = `{"__proto__":{"email":"${user.email}","password":"correct-horse"}}`;
    const reply = await api('POST', '/auth/login', { body, headers: { 'Content-Type': 'application/json' } });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.headers['set-cookie']).toBeUndefined();
  });
});

describe('search parameters', () => {
  it('ignores database operators', async () => {
    const [bread, cheese, sandwich] = [await createBread(), await createIngredient(), await createSandwich()];
    // Each operator would leave out something that must be there.
    const cases = [
      ['/ingredients?type[$ne]=bread', bread.id],
      ['/ingredients?type[$ne]=cheese', cheese.id],
      ['/ingredients?dietaryPreferences[$ne]=vegetarian', cheese.id],
      ['/sandwiches?dietaryPreferences[$ne]=kosher', sandwich.id],
    ];
    await collection('sandwiches').updateOne({ _id: sandwich._id }, { $set: { dietaryPreferences: ['kosher'] } });
    for (const [url = '', id] of cases) {
      const reply = await api('GET', url);
      expect(reply.status, url).toBe(200);
      expect(
        reply.json.data.map((item: { id: string }) => item.id),
        url,
      ).toContain(id);
    }
  });

  it('never breaks on odd or repeated values', async () => {
    const urls = [
      '/ingredients?type=cheese&type=bread',
      '/ingredients?dietaryPreferences[$gt]=',
      '/ingredients?sortBy[a]=b',
      '/sandwiches?limit[$gt]=1&page[$ne]=1',
      '/sandwiches?sortBy=votes&sortBy=x',
      '/sandwiches?limit=-5&page=0',
      '/sandwiches?limit=1e9',
    ];
    for (const url of urls) {
      expect((await api('GET', url)).status, url).toBe(200);
    }
  });

  it('answers a malformed id with a 4xx', async () => {
    for (const url of ['/sandwiches/nope', '/ingredients/%00', '/ingredients/[object%20Object]']) {
      const { status } = await api('GET', url);
      expect(status, url).toBeGreaterThanOrEqual(400);
      expect(status, url).toBeLessThan(500);
    }
  });
});

describe('request limits', () => {
  const firstBlocked = async (attempts: number, run: (attempt: number) => Promise<Reply>): Promise<number> => {
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const reply = await run(attempt);
      if (reply.status === 429) {
        expect(reply.json).toMatchObject({ success: false, error: { status: 429 } });
        return attempt;
      }
    }
    return 0;
  };

  it.each([
    ['POST', '/auth/login', wrongLogin(), 20],
    ['POST', '/auth/signup', {}, 15],
    ['POST', '/auth/forgot-password', {}, 10],
    ['PUT', '/auth/change-password', {}, 10],
    ['POST', '/auth/resend-confirmation', {}, 3],
    ['PUT', '/auth/reset-password/nope', {}, 30],
  ])('%s %s allows its number of tries', async (method, url, body, allowed) => {
    const ip = `198.51.100.${allowed}`;
    expect(await firstBlocked(allowed + 1, () => api(method, url, { body, ip }))).toBe(allowed + 1);
    // Someone else is not affected.
    expect((await api(method, url, { body })).status).not.toBe(429);
  });

  it('shares one limit between the two kinds of mail links', async () => {
    const ip = '198.51.100.99';
    const blocked = await firstBlocked(31, () => api('PUT', '/auth/reset-password/nope', { body: {}, ip }));
    expect(blocked).toBe(31);
    expect((await api('POST', '/auth/confirm-email/nope', { body: {}, ip })).status).toBe(429);
  });

  it('cannot be dodged with a faked address or another address of the same IPv6 home', async () => {
    const tryLogin = (ip: string): Promise<Reply> => api('POST', '/auth/login', { body: wrongLogin(), ip });
    expect(await firstBlocked(21, (attempt) => tryLogin(`10.9.${attempt}.1, 198.51.100.50`))).toBe(21);
    expect(await firstBlocked(21, (attempt) => tryLogin(`2001:db8:1:100::${attempt.toString(16)}`))).toBe(21);
  });

  it('allows 500 API requests, and pictures do not count', async () => {
    const ip = '198.51.100.51';
    const statuses = new Set<number>();
    for (let batch = 0; batch < 10; batch++) {
      const replies = await Promise.all(Array.from({ length: 50 }, () => api('GET', '/nothing-here', { ip })));
      for (const { status } of replies) {
        statuses.add(status);
      }
    }
    expect([...statuses]).toEqual([404]);
    const headers = { Origin: CLIENT_ORIGIN };
    const blocked = await api('GET', '/nothing-here', { ip, headers });
    expect(blocked.status).toBe(429);
    // Without these the browser hides the reply, and the site can only say "no connection".
    expect(blocked.headers['access-control-allow-origin']).toBe(CLIENT_ORIGIN);
    expect((await api('OPTIONS', '/nothing-here', { ip, headers })).status).toBe(204);
    expect((await send('GET', '/uploads/nothing.png', { ip })).status).toBe(404);
  });
});

describe('files under /uploads', () => {
  let imageBase: string;
  beforeAll(async () => {
    ({ imageBase } = await createBread());
    const uploads = inject('uploadsDir');
    await fs.writeFile(path.join(uploads, '.hidden'), 'HIDDEN');
    await fs.writeFile(path.join(uploads, 'ingredients', '.hidden.png'), 'HIDDEN');
    await fs.writeFile(path.join(uploads, 'unsorted_images', 'draft.png'), 'HIDDEN');
    await fs.writeFile(path.join(uploads, 'ingredients', 'notes.txt'), 'HIDDEN');
    await fs.writeFile(path.join(uploads, '..', 'secret.png'), 'HIDDEN');
  });

  it('serves pictures, readable from our site on another domain', async () => {
    const reply = await send('GET', `/uploads/ingredients/${imageBase}.png`);
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toBe('image/png');
    expect(reply.headers['x-content-type-options']).toBe('nosniff');
    expect(reply.headers['cross-origin-resource-policy']).not.toBe('same-origin');
    expect((await send('HEAD', `/uploads/ingredients/${imageBase}.png`)).status).toBe(200);
  });

  it('sends an unchanged picture only once', async () => {
    const url = `/uploads/ingredients/${imageBase}.png`;
    const headers = { Origin: CLIENT_ORIGIN };
    const first = await send('GET', url, { headers });
    const etag = String(first.headers.etag);
    const again = await send('GET', url, { headers: { ...headers, 'If-None-Match': etag } });
    expect(again.status).toBe(304);
    expect(again.text).toBe('');
    expect(again.headers['access-control-allow-origin']).toBe(CLIENT_ORIGIN);
    expect((await send('GET', url, { headers: { 'If-None-Match': '"other"' } })).status).toBe(200);
  });

  it.each([
    '/uploads/',
    '/uploads/ingredients/',
    '/uploads/.hidden',
    '/uploads/ingredients/.hidden.png',
    '/uploads/../secret.png',
    '/uploads/ingredients/../../secret.png',
    '/uploads/%2e%2e/secret.png',
    '/uploads/..%2fsecret.png',
    '/uploads/..%5csecret.png',
    '/uploads/ingredients/..%2f..%2fsecret.png',
    '/uploads/%252e%252e%252fsecret.png',
    '/uploads//etc/passwd',
    '/uploads/webp/',
    '/uploads/webp/650/ingredients/..%2f..%2f..%2f..%2fsecret.webp',
    '/uploads/webp/650/unsorted_images/draft.webp',
    `/uploads/webp/650/ingredients/${'x'.repeat(300)}.webp`,
    `/uploads/ingredients/${'x'.repeat(300)}.png`,
  ])('gives nothing away for %s', async (url) => {
    const reply = await send('GET', url);
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.status).toBeLessThan(500);
    expect(reply.text).not.toMatch(/HIDDEN|root:/);
  });

  it.each(['/uploads/unsorted_images/draft.png', '/uploads/ingredients/notes.txt'])(
    'does not serve %s, which no page uses',
    async (url) => {
      expect((await send('GET', url)).status).toBe(404);
    },
  );
});

describe('picture uploads', () => {
  const upload = async (files: Parameters<typeof formData>[1]): Promise<Reply> => {
    const cookie = await login(await createUser({ roles: ['user', 'admin'] }));
    const form = formData({ name: 'Rye', type: 'bread', shape: 'round', displayPriority: '10' }, files);
    return api('POST', '/ingredients', { ...form, cookie });
  };

  it('refuses files that are too big, of another type, or in an unknown field', async () => {
    const image = await png();
    const good = [
      { field: 'imageBread', content: image },
      { field: 'imageBreadSliced', content: image },
    ];
    const tooBig = await upload([{ field: 'imageBread', content: Buffer.alloc(10_485_761) }]);
    expect([400, 413]).toContain(tooBig.status);
    expect(tooBig.json.error.message).toMatch(/too large/);
    expect((await upload([{ field: 'imageBread', content: image, type: 'text/html' }])).status).toBe(400);
    expect((await upload([...good, { field: 'somethingElse', content: image }])).status).toBe(400);
    expect((await upload([...good, good[0]!])).status).toBe(400);
  });

  it('refuses a text file that claims to be a picture', async () => {
    const content = Buffer.from('<script>alert(1)</script>');
    const reply = await upload([
      { field: 'imageBread', content },
      { field: 'imageBreadSliced', content },
    ]);
    expect(reply.status).toBe(400);
  });

  it('refuses a form that is far bigger than its pictures may be', async () => {
    const user = await createUser();
    const form = formData({ name: 'x'.repeat(12_000_000) }, []);
    expect((await api('PUT', `/users/${user.id}`, { ...form, cookie: await login(user) })).status).toBe(413);
  });

  it('refuses a form with a flood of fields, which would keep the server busy for everyone', async () => {
    const user = await createUser();
    const form = formData(Array.from({ length: 20_000 }, (): [string, string] => ['dietaryPreferences', 'vegan']));
    expect((await api('PUT', `/users/${user.id}`, { ...form, cookie: await login(user) })).status).toBe(400);
  });

  it('refuses a picture without transparency', async () => {
    const content = await png(8, 3);
    const reply = await upload([
      { field: 'imageBread', content },
      { field: 'imageBreadSliced', content },
    ]);
    expect(reply.status).toBe(400);
  });
});

describe('errors and logs', () => {
  it('hides the details of an internal error', async () => {
    const bread = await createBread();
    const broken = await createIngredient({}, { withImages: false });
    const reply = await api('POST', '/sandwiches', {
      cookie: await login(await createUser()),
      body: {
        name: 'Broken sandwich',
        ingredients: [{ ingredientId: bread.id }, { ingredientId: broken.id, portion: 'full' }],
      },
    });
    expect(reply.status).toBe(500);
    expect(reply.json).toEqual({ success: false, error: { message: 'Internal Server Error' } });
  });

  it('serves an address with or without a slash at the end', async () => {
    for (const url of ['/ingredients/', '/sandwiches/?limit=1']) {
      expect((await api('GET', url)).status, url).toBe(200);
    }
  });

  it('answers unknown API addresses with JSON', async () => {
    const reply = await api('GET', '/nothing-here');
    expect(reply.status).toBe(404);
    expect(reply.json).toEqual({ success: false, error: { status: 404, message: 'Route not found' } });
    expect((await api('TRACE', '/ingredients')).status).toBeGreaterThanOrEqual(400);
  });

  it('gives every reply a request id, and keeps a sensible one from the proxy', async () => {
    expect((await api('GET', '/ingredients')).headers['x-request-id']).toMatch(/^[\w-]{8,}$/);
    const reply = await api('GET', '/ingredients', { headers: { 'X-Request-ID': 'proxy-1234' } });
    expect(reply.headers['x-request-id']).toBe('proxy-1234');
  });

  it('does not send back a huge or odd request id', async () => {
    for (const id of ['a'.repeat(3000), 'x<script>']) {
      const reply = await api('GET', '/ingredients', { headers: { 'X-Request-ID': id } });
      expect(reply.headers['x-request-id']).not.toBe(id);
    }
  });

  it('keeps emails, passwords and link tokens out of the log', async () => {
    const token = 'abcdef0123456789abcdef0123456789abcdef01';
    const user = await createUser({ email: 'very.private.person@example.com' });
    await login(user);
    await api('POST', '/auth/login', { body: { email: user.email, password: 'a-secret-guess' } });
    await api('PUT', `/auth/reset-password/${token}`, { body: { newPassword: 'another-secret' } });
    // Other tests write to the same log, so wait for the line of this very request.
    const headers = { 'X-Request-ID': 'last-secret-request' };
    await api('POST', `/auth/confirm-email/${token}`, { body: { password: 'a-secret-guess' }, headers });

    await expect.poll(() => fs.readFile(inject('logFile'), 'utf8')).toContain('last-secret-request');
    const log = await fs.readFile(inject('logFile'), 'utf8');
    const secrets = {
      token,
      email: user.email,
      typed: 'a-secret-guess',
      chosen: 'another-secret',
      key: 'http-test-secret',
    };
    const leaked = Object.entries(secrets).filter(([, secret]) => log.includes(secret));
    expect(leaked.map(([name]) => name)).toEqual([]);
  });
});
