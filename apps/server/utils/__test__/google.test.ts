import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGoogleSettings } from '../google.ts';

const SETTINGS = {
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'value',
  GOOGLE_REDIRECT_URI: 'https://api.test/back',
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getGoogleSettings', () => {
  const stub = (settings: Record<string, string>): void => {
    for (const [name, value] of Object.entries(settings)) {
      vi.stubEnv(name, value);
    }
  };

  it('needs all three settings', () => {
    stub(SETTINGS);
    expect(getGoogleSettings()).toEqual({
      clientId: 'id',
      clientSecret: 'value',
      redirectUri: 'https://api.test/back',
    });
    for (const missing of Object.keys(SETTINGS)) {
      stub({ ...SETTINGS, [missing]: '' });
      expect(getGoogleSettings(), missing).toBeNull();
    }
  });
});
