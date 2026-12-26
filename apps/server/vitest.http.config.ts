import { defineConfig } from 'vitest/config';

// Tests that talk to the real server over HTTP. Needs a throwaway MongoDB: see __test__/http/setup.ts.
export default defineConfig({
  test: {
    include: ['__test__/http/**/*.http.ts'],
    globalSetup: ['__test__/http/setup.ts'],
    testTimeout: 15_000,
  },
});
