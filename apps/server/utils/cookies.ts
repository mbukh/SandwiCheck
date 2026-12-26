import { deleteCookie, setCookie } from 'hono/cookie';
import type { Context } from 'hono';

type TokenCookie = 'token' | 'childToken';

const isSecure = (): boolean => process.env.NODE_ENV === 'production';

export const setTokenCookie = (c: Context, name: TokenCookie, value: string): void => {
  setCookie(c, name, value, {
    expires: new Date(Date.now() + Number(process.env.JWT_COOKIE_EXPIRE_IN_DAYS) * 24 * 60 * 60 * 1000),
    httpOnly: true,
    sameSite: 'Strict',
    secure: isSecure(),
  });
};

export const removeCookie = (c: Context, name: TokenCookie): void => {
  deleteCookie(c, name, { httpOnly: true, sameSite: 'Strict', secure: isSecure() });
};
