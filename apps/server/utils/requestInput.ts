import { bodyLimit } from 'hono/body-limit';
import type { MiddlewareHandler } from 'hono/types';
import type { Context } from 'hono';
import createHttpError from 'http-errors';
import * as v from 'valibot';
import type { UploadedImages } from '#types/app.ts';

const MAX_JSON_SIZE = 5 * 1024;
// Default to 10MB when the env var is unset/invalid, so a misconfig can't disable the cap (NaN = no limit).
const MAX_IMAGE_SIZE = Number.parseInt(process.env.MAX_UPLOAD_SIZE_IN_BYTES ?? '', 10) || 10_485_760;
// Far more than our pages send. Many thousands of them would keep the server busy for seconds.
const MAX_FORM_FIELDS = 50;

const isForm = (c: Context): boolean => /^multipart\/form-data\b/i.test(c.req.header('content-type') ?? '');

const limitBody = (maxSize: number): MiddlewareHandler =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw createHttpError.PayloadTooLarge('Request body is too large');
    },
  });

const limitJson = limitBody(MAX_JSON_SIZE);

/** For every request. Forms with pictures are skipped: only `readForm` reads them, behind `limitForm`. */
export const limitRequestBody: MiddlewareHandler = (c, next) => (isForm(c) ? next() : limitJson(c, next));

/** Goes before `readForm`, and after the login check: strangers cannot make the server hold big uploads. */
export const limitForm = (imageCount: number): MiddlewareHandler =>
  limitBody(imageCount * MAX_IMAGE_SIZE + 10 * MAX_JSON_SIZE);

/** Let only the shape of the schema in, so an object with a database operator never reaches a query. */
export const parseInput = <TSchema extends v.GenericSchema>(
  schema: TSchema,
  value: unknown,
): v.InferOutput<TSchema> => {
  const result = v.safeParse(schema, value);
  if (!result.success) {
    const field = v.getDotPath(result.issues[0]);
    throw createHttpError.BadRequest(field ? `Invalid value for "${field}"` : 'Invalid request');
  }
  return result.output;
};

/** HTML forms can reach us from any website, JSON cannot without the browser asking first (CORS). */
export const requireJson = (c: Context): void => {
  if (!/^application\/json\b/i.test(c.req.header('content-type') ?? '')) {
    throw createHttpError.UnsupportedMediaType('Send the data as JSON');
  }
};

const readJsonBody = async (c: Context): Promise<unknown> => {
  // `limitRequestBody` skipped a form, so it can have any size: refuse it unread.
  if (isForm(c)) {
    requireJson(c);
  }
  const text = await c.req.text();
  if (!text) {
    return {};
  }
  requireJson(c);
  try {
    return JSON.parse(text);
  } catch {
    throw createHttpError.BadRequest('Invalid JSON');
  }
};

export const readJson = async <TSchema extends v.GenericSchema>(
  c: Context,
  schema: TSchema,
): Promise<v.InferOutput<TSchema>> => parseInput(schema, await readJsonBody(c));

/** The last of repeated parameters wins. */
export const readQuery = <TSchema extends v.GenericSchema>(c: Context, schema: TSchema): v.InferOutput<TSchema> =>
  parseInput(schema, Object.fromEntries(new URL(c.req.url).searchParams));

/** Read a form with pictures, or plain JSON when there are none. */
export const readForm = async <TSchema extends v.GenericSchema>(
  c: Context,
  schema: TSchema,
  imageFields: string[],
): Promise<{ input: v.InferOutput<TSchema>; images: UploadedImages }> => {
  if (!isForm(c)) {
    return { input: await readJson(c, schema), images: {} };
  }

  const form = await c.req.formData().catch(() => {
    throw createHttpError.BadRequest('Invalid form');
  });
  if ([...form.keys()].length > MAX_FORM_FIELDS) {
    throw createHttpError.BadRequest('Too many form fields');
  }
  const images: UploadedImages = {};
  const fields = new Map<string, string | string[]>();

  for (const [name, value] of form) {
    if (typeof value === 'string') {
      const previous = fields.get(name);
      fields.set(name, previous === undefined ? value : [previous, value].flat());
      continue;
    }
    if (!imageFields.includes(name) || images[name]) {
      throw createHttpError.BadRequest('File upload error: Unexpected field');
    }
    if (value.size > MAX_IMAGE_SIZE) {
      const megabytes = Math.round(MAX_IMAGE_SIZE / 1024 / 1024);
      throw createHttpError.BadRequest(`The file is too large. The maximum file size allowed is ${megabytes}MB`);
    }
    // Anchor to the full MIME type so values like "application/jpeg-x" or "x/png" can't pass.
    const extension = /^image\/(jpe?g|png)$/.exec(value.type)?.[1];
    if (!extension) {
      throw createHttpError.BadRequest('Invalid image file type. Only JPEG and PNG are allowed');
    }
    images[name] = { buffer: Buffer.from(await value.arrayBuffer()), extension };
  }

  return { input: parseInput(schema, Object.fromEntries(fields)), images };
};
