export const isSecure = (): boolean => process.env.NODE_ENV === 'production';

/** Browsers accept a `__Host-` name only over https and only from this very host. */
export const getCookieName = (name: string): string => (isSecure() ? `__Host-${name}` : name);
