/** Loaded into the tested server before its own code: answers its calls to other services, so none leaves this machine. */
import { createHash, generateKeyPairSync } from 'node:crypto';
import { sign } from 'hono/jwt';

const sha1 = (text: string): string => createHash('sha1').update(text).digest('hex').toUpperCase();
const LEAKED = sha1('correct-horse-leaked');
const NO_ANSWER = sha1('leak-check-is-down');
const LATE_ANSWER = sha1('leak-check-is-slow');

const answerLeaks = async (url: URL): Promise<Response> => {
  const prefix = url.pathname.split('/').pop() ?? '';
  if (NO_ANSWER.startsWith(prefix)) {
    return new Response('', { status: 503 });
  }
  if (LATE_ANSWER.startsWith(prefix)) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  // A made-up hash has the count 0. The hash of the tested password must not count as leaked because of it.
  const padding = `${sha1('padding-password').slice(5)}:0`;
  return new Response([padding, ...(LEAKED.startsWith(prefix) ? [`${LEAKED.slice(5)}:42`] : [])].join('\r\n'));
};

// ==== Google ==== //

const makeKey = (): Record<'private' | 'public', object> => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const about = { kid: 'test-key', alg: 'RS256' };
  return {
    private: { ...privateKey.export({ format: 'jwk' }), ...about },
    public: { ...publicKey.export({ format: 'jwk' }), ...about },
  };
};
const googleKey = makeKey();
const otherKey = makeKey();

/** What Google would remember with a code. The tests write it into the code itself. */
export interface FakeCode {
  challenge: string;
  claims: Record<string, unknown>;
  isSignedByOther?: boolean;
}

const answerToken = async (form: URLSearchParams): Promise<Response> => {
  const code = JSON.parse(Buffer.from(form.get('code') ?? '', 'base64url').toString()) as FakeCode;
  const isRight =
    form.get('client_id') === process.env.GOOGLE_CLIENT_ID &&
    form.get('client_secret') === process.env.GOOGLE_CLIENT_SECRET &&
    form.get('redirect_uri') === process.env.GOOGLE_REDIRECT_URI &&
    form.get('grant_type') === 'authorization_code' &&
    createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url') === code.challenge;
  if (!isRight) {
    return Response.json({ error: 'invalid_grant' }, { status: 400 });
  }
  const key = code.isSignedByOther ? otherKey : googleKey;
  return Response.json({ id_token: await sign(code.claims, key.private, 'RS256') });
};

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.hostname === 'api.pwnedpasswords.com') {
    return answerLeaks(url);
  }
  if (url.href === 'https://oauth2.googleapis.com/token') {
    return answerToken(init?.body as URLSearchParams);
  }
  if (url.href === 'https://www.googleapis.com/oauth2/v3/certs') {
    return Response.json({ keys: [googleKey.public] });
  }
  throw new Error(`The tests do not know ${url.hostname}`);
};
