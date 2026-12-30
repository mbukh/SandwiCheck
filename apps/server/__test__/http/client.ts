import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { afterAll, beforeAll, inject } from 'vitest';
import { hashPassword } from '#utils/passwords.ts';

export const CLIENT_ORIGIN = 'https://sandwicheck.app';
export const FOREIGN_ORIGIN = 'https://evil.example';
export const PASSWORD = 'correct-horse';

export interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  buffer: Buffer;
  text: string;
  /** Parsed body, or undefined when it is not JSON. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any;
}

interface SendOptions {
  headers?: Record<string, string>;
  /** Objects are sent as JSON; strings and buffers exactly as given. */
  body?: unknown;
  cookie?: string;
  /** Address nginx would report. Every request gets its own by default, so limits never leak between tests. */
  ip?: string;
  chunked?: boolean;
}

let requests = Math.floor(Math.random() * 60_000);
const nextIp = (): string => {
  requests++;
  return `10.${process.pid % 250}.${Math.floor(requests / 250) % 250}.${requests % 250}`;
};

export const send = (method: string, url: string, options: SendOptions = {}): Promise<Reply> => {
  const { body, cookie, ip = nextIp(), chunked } = options;
  const isRaw = typeof body === 'string' || Buffer.isBuffer(body);
  const payload = body === undefined ? undefined : isRaw ? body : JSON.stringify(body);
  const headers: Record<string, string | number> = {
    'X-Forwarded-For': ip,
    ...(payload !== undefined && !isRaw && { 'Content-Type': 'application/json' }),
    ...(payload !== undefined && !chunked && { 'Content-Length': Buffer.byteLength(payload) }),
    ...(cookie && { Cookie: cookie }),
    ...options.headers,
  };

  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port: inject('port'), method, path: url, headers, agent: false },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const text = buffer.toString();
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: response.statusCode ?? 0, headers: response.headers, buffer, text, json });
        });
      },
    );
    request.on('error', reject);
    request.end(payload);
  });
};

export const api = (method: string, url: string, options?: SendOptions): Promise<Reply> =>
  send(method, `/api/v1${url}`, options);

/** `data` is what the procedure answered, or undefined after an error. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Answer = Reply & { data: any };

const withData = (reply: Reply): Answer => ({ ...reply, data: reply.json?.result?.data });

/** Ask a tRPC procedure for something. */
export const query = async (name: string, input: unknown = {}, options?: SendOptions): Promise<Answer> =>
  withData(await send('GET', `/api/trpc/${name}?input=${encodeURIComponent(JSON.stringify(input))}`, options));

/** Change something with a tRPC procedure. */
export const mutate = async (name: string, input: unknown = {}, options?: SendOptions): Promise<Answer> =>
  withData(await send('POST', `/api/trpc/${name}`, { ...options, body: input }));

/** The `name=value` pairs of a reply's cookies, ready to send back. */
export const cookiesOf = (reply: Reply): string =>
  (reply.headers['set-cookie'] ?? []).map((cookie) => cookie.split(';')[0]).join('; ');

// ==== Database ==== //

let connection: mongoose.Connection;
beforeAll(async () => {
  connection = await mongoose.createConnection(inject('mongoUri'), { dbName: inject('dbName') }).asPromise();
});
afterAll(() => connection.close());

const { ObjectId } = mongoose.Types;
export type Id = mongoose.Types.ObjectId;
export const newId = (): Id => new ObjectId();

export const collection = (name: 'users' | 'sandwiches' | 'ingredients' | 'sessions'): mongoose.mongo.Collection =>
  connection.collection(name);

export interface TestUser {
  _id: Id;
  id: string;
  email: string;
}

export const createUser = async (fields: Record<string, unknown> = {}): Promise<TestUser> => {
  const _id = newId();
  const email = `user-${_id.toString()}@example.com`;
  const user = {
    _id,
    name: 'Test User',
    email,
    password: await hashPassword(PASSWORD),
    roles: ['user'],
    emailConfirmed: true,
    emailConfirmationResendCount: 0,
    sandwiches: [],
    favoriteSandwiches: [],
    parents: [],
    children: [],
    dietaryPreferences: [],
    ...fields,
  };
  await collection('users').insertOne(user);
  return { _id, id: _id.toString(), email: user.email };
};

export const readUser = async (user: TestUser): Promise<Record<string, unknown>> => {
  const found = await collection('users').findOne({ _id: user._id });
  if (!found) {
    throw new Error('The user is gone');
  }
  return found;
};

export const login = async (user: TestUser, password = PASSWORD): Promise<string> => {
  const reply = await api('POST', '/auth/login', { body: { email: user.email, password } });
  if (reply.status !== 200) {
    throw new Error(`Login failed: ${reply.status} ${reply.text}`);
  }
  return cookiesOf(reply);
};

/** A parent with a child who has no email. */
export const createFamily = async (): Promise<{ parent: TestUser; child: TestUser }> => {
  const parentId = newId();
  const childId = newId();
  const parent = await createUser({ _id: parentId, roles: ['user', 'parent'], children: [childId] });
  await collection('users').insertOne({
    _id: childId,
    name: 'Small Child',
    isTetheredChild: true,
    roles: ['user', 'child'],
    sandwiches: [],
    favoriteSandwiches: [],
    parents: [parentId],
    children: [],
    dietaryPreferences: [],
  });
  return {
    parent: { ...parent, _id: parentId, id: parentId.toString() },
    child: { _id: childId, id: childId.toString(), email: '' },
  };
};

// ==== Content ==== //

export const png = (size = 8, channels: 3 | 4 = 4): Promise<Buffer> =>
  sharp({ create: { width: size, height: size, channels, background: { r: 200, g: 100, b: 50, alpha: 0.5 } } })
    .png()
    .toBuffer();

let ingredients = 0;
export const createIngredient = async (
  fields: Record<string, unknown> = {},
  { withImages = true } = {},
): Promise<{ _id: Id; id: string; imageBase: string }> => {
  const _id = newId();
  const imageBase = `20260101_${process.pid}${++ingredients}`;
  await collection('ingredients').insertOne({
    _id,
    name: `Ingredient ${ingredients}`,
    type: 'cheese',
    imageBase,
    dietaryPreferences: ['vegetarian'],
    displayPriority: 50,
    ...fields,
  });
  if (withImages) {
    const suffixes = fields.type === 'bread' ? ['', '_sliced'] : ['_round_full', '_round_half', '_round_double'];
    for (const suffix of suffixes) {
      await fs.writeFile(path.join(inject('uploadsDir'), 'ingredients', `${imageBase}${suffix}.png`), await png());
    }
  }
  return { _id, id: _id.toString(), imageBase };
};

export const createBread = (): ReturnType<typeof createIngredient> =>
  createIngredient({ type: 'bread', shape: 'round' });

export const createSandwich = async (author?: TestUser): Promise<{ _id: Id; id: string }> => {
  const _id = newId();
  await collection('sandwiches').insertOne({
    _id,
    name: 'Test sandwich',
    authorName: 'Test',
    ...(author && { authorId: author._id }),
    image: 'some.png',
    votesCount: 0,
    ingredients: [
      { ingredientId: newId(), portion: 'full' },
      { ingredientId: newId(), portion: 'full' },
    ],
    dietaryPreferences: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  if (author) {
    await collection('users').updateOne({ _id: author._id }, { $push: { sandwiches: _id } } as object);
  }
  return { _id, id: _id.toString() };
};

export const formData = (
  fields: Record<string, string> | [string, string][],
  files: { field: string; content: Buffer; type?: string }[] = [],
): { body: Buffer; headers: Record<string, string> } => {
  const boundary = 'test-boundary';
  const parts = [
    ...(Array.isArray(fields) ? fields : Object.entries(fields)).map(([name, value]) =>
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`),
    ),
    ...files.flatMap(({ field, content, type = 'image/png' }) => [
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="x.png"\r\nContent-Type: ${type}\r\n\r\n`,
      ),
      content,
      Buffer.from('\r\n'),
    ]),
    Buffer.from(`--${boundary}--\r\n`),
  ];
  return {
    body: Buffer.concat(parts),
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
  };
};

// ==== Mail ==== //

type MailPage = 'confirm-email' | 'reset-password';

/**
 * The newest mail to an address, with line wrapping undone. Undefined when none arrives in time.
 * Two mails sent right after each other can arrive in any order: `page` takes the one with a link to that page.
 */
export const mailTo = async (
  email: string,
  { waitMs = 2000, page }: { waitMs?: number; page?: MailPage } = {},
): Promise<string | undefined> => {
  for (let waited = 0; ; waited += 100) {
    const files = (await fs.readdir(inject('mailDir'))).toSorted().toReversed();
    for (const file of files) {
      const content = await fs.readFile(path.join(inject('mailDir'), file), 'utf8');
      const mail = content.replaceAll('=\r\n', '').replaceAll('=3D', '=');
      if (mail.toLowerCase().includes(`to: ${email.toLowerCase()}`) && (!page || mail.includes(`/${page}/`))) {
        return mail;
      }
    }
    if (waited >= waitMs) {
      return undefined;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

export const tokenIn = (mail: string | undefined, page: MailPage): string => {
  const token = mail?.match(new RegExp(`/${page}/([a-f0-9]+)`))?.[1];
  if (!token) {
    throw new Error(`No ${page} link in: ${mail}`);
  }
  return token;
};
