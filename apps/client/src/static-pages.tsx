import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { Route as About } from '@/routes/about';
import { Route as Privacy } from '@/routes/privacy';
import { Route as Terms } from '@/routes/terms';

const PAGES = { about: About, privacy: Privacy, terms: Terms };

/** The text pages as HTML, for the build: Google and other visitors must be able to read them without JavaScript. */
export const renderPages = (): Promise<[name: string, html: string][]> =>
  Promise.all(
    Object.entries(PAGES).map(async ([name, page]): Promise<[string, string]> => {
      const router = createRouter({
        routeTree: createRootRoute({ component: page.options.component }),
        history: createMemoryHistory(),
      });
      await router.load();
      return [name, renderToStaticMarkup(<RouterProvider router={router} />)];
    }),
  );
