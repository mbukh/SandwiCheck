/* eslint-disable unicorn/import-style */
import tailwindcss from '@tailwindcss/vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { createServer, isRunnableDevEnvironment } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import type * as StaticPages from './src/static-pages';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
// `@/…` → apps/client/src/… (keeps deep imports short; mirrors tsconfig `paths`).
const alias = { '@': resolve(__dirname, 'src') };

/** Runs the React pages here, so that their text exists only once. */
const renderTextPages = async (): Promise<[name: string, html: string][]> => {
  const vite = await createServer({
    configFile: false,
    root: __dirname,
    resolve: { alias },
    server: { middlewareMode: true, ws: false, watch: null },
    // Nothing to prepare for a browser, and a running dev server uses the same cache folder.
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
  });
  try {
    const { ssr } = vite.environments;
    if (!isRunnableDevEnvironment(ssr)) {
      throw new Error('Vite cannot run the pages');
    }
    const { renderPages } = await ssr.runner.import<typeof StaticPages>('/src/static-pages.tsx');
    return await renderPages();
  } finally {
    await vite.close();
  }
};

/*
 * GitHub Pages has no SPA rewrite engine (the Netlify-style public/_redirects is
 * ignored there) — it serves 404.html for any unknown path. Emitting 404.html as a
 * copy of index.html lets deep links like /create boot the app so the client router
 * can resolve them, instead of returning GitHub's default 404. Such a page still has the
 * status 404, so the text pages get a file of their own (GitHub serves about.html at /about).
 */
const pagesForGitHub = (): Plugin => ({
  name: 'pages-for-github',
  async closeBundle() {
    const outDir = resolve(__dirname, 'build');
    const indexHtml = resolve(outDir, 'index.html');
    /*
     * closeBundle also runs while a FAILED build is being torn down; throwing
     * ENOENT here would replace the real build error with a misleading one.
     */
    if (!existsSync(indexHtml)) {
      return;
    }
    const shell = readFileSync(indexHtml, 'utf8');
    writeFileSync(resolve(outDir, '404.html'), shell);

    for (const [name, html] of await renderTextPages()) {
      const title = /<h1[^>]*>(.*?)<\/h1>/.exec(html)?.[1];
      const page = shell
        .replace('<title>', () => `<title>${title} | `)
        .replace('<div id="root">', (root) => root + html);
      if (!title || !page.includes(html)) {
        throw new Error(`Could not write ${name}.html`);
      }
      writeFileSync(resolve(outDir, `${name}.html`), page);
    }
  },
});

export default defineConfig({
  plugins: [
    // Please make sure that '@tanstack/router-plugin' is passed before '@vitejs/plugin-react'
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    pagesForGitHub(),
  ],
  resolve: {
    alias,
  },
  build: {
    outDir: 'build',
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.ts'],
    alias: {
      '\\.(css|less|sass|scss)$': resolve(__dirname, '__mocks__/styleMock.ts'),
      '\\.(gif|ttf|eot|svg)$': resolve(__dirname, '__mocks__/fileMock.ts'),
    },
  },
});
