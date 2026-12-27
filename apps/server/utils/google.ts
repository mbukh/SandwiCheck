import { verifyWithJwks } from 'hono/jwt';
import * as v from 'valibot';

// All from https://accounts.google.com/.well-known/openid-configuration
const ISSUER = 'https://accounts.google.com';
const LOGIN_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

const TIMEOUT_MS = 10_000;

interface GoogleSettings {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Null when this server has no Google login. */
export const getGoogleSettings = (): GoogleSettings | null => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
  return GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REDIRECT_URI
    ? { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET, redirectUri: GOOGLE_REDIRECT_URI }
    : null;
};

export const getGoogleUrl = (
  { clientId, redirectUri }: GoogleSettings,
  { state, nonce, challenge }: { state: string; nonce: string; challenge: string },
): string => {
  const search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    // On a shared computer the last person's account must not be taken without asking.
    prompt: 'select_account',
  });
  return `${LOGIN_URL}?${search}`;
};

const claimsSchema = v.object({
  sub: v.pipe(v.string(), v.nonEmpty()),
  nonce: v.string(),
  exp: v.number(),
  email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
  // Google's docs show both forms.
  email_verified: v.optional(v.union([v.boolean(), v.string()])),
  hd: v.optional(v.string()),
  name: v.optional(v.string()),
});

export interface GooglePerson {
  /** Stays the same for one Google account, unlike its email. */
  googleId: string;
  email: string;
  /** Whether this person has shown Google at some time that the email is theirs. */
  isEmailVerified: boolean;
  /** Whether Google itself runs this mailbox, so that its word proves who owns it. */
  isEmailProven: boolean;
  name: string;
}

/** Trade the code from Google for the person who logged in there. Throws when anything about it is wrong. */
export const getGooglePerson = async (
  { clientId, clientSecret, redirectUri }: GoogleSettings,
  { code, verifier, nonce }: { code: string; verifier: string; nonce: string },
): Promise<GooglePerson> => {
  const reply = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!reply.ok) {
    throw new Error(`Google refused the code with status ${reply.status}`);
  }
  const { id_token: token } = v.parse(v.object({ id_token: v.string() }), await reply.json());

  const payload = await verifyWithJwks(
    token,
    {
      jwks_uri: KEYS_URL,
      allowedAlgorithms: ['RS256'],
      // Without `iat`: a clock that is a second behind Google's would refuse every login.
      verification: { iss: ISSUER, aud: clientId, iat: false },
    },
    { signal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  const claims = v.parse(claimsSchema, payload);
  if (claims.nonce !== nonce) {
    throw new Error('The answer of Google belongs to another login');
  }

  // https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
  const isVerified = String(claims.email_verified) === 'true';
  return {
    googleId: claims.sub,
    email: claims.email,
    isEmailVerified: isVerified,
    isEmailProven: isVerified && (claims.email.endsWith('@gmail.com') || Boolean(claims.hd)),
    name: claims.name ?? '',
  };
};
