import type { UserDocument } from '#models/UserModel.ts';

/** Who is asking. `parentUser` is set while a parent uses the app as their child. */
export interface Actor {
  user: UserDocument;
  parentUser?: UserDocument;
}

/** The user who is logged in from now on, and the token that proves it. */
export interface NewSession {
  token: string;
  user: UserDocument | null;
}

/** What the auth log lines need to know about a request. */
export interface RequestMeta {
  requestId: string;
  ip: string;
}

/** Values the middleware puts on the Hono context. */
export interface AppEnv {
  Variables: {
    requestId: string;
    /** Set by `protect`; only read it on routes behind it. */
    actor: Actor;
  };
}

/** An uploaded picture. Its type is only what the browser claims: check the content with sharp. */
export interface UploadedImage {
  buffer: Buffer;
  extension: string;
}

/** Uploaded pictures by form field. */
export type UploadedImages = Partial<Record<string, UploadedImage>>;
