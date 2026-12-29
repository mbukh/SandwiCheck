import { QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import Loading from './components/Loading';
import AuthGlobalContextProvider from './context/AuthGlobalContext';
import IngredientsGlobalContextProvider from './context/IngredientsGlobalContext';
import { ModalProvider } from './context/ModalContext';
import { ToastProvider } from './context/ToastContext';
import { routeTree } from './routeTree.gen';
import { queryClient } from './services/trpc.ts';

const router = createRouter({
  routeTree,
  scrollRestoration: true,
  // A page that takes long to open shows a spinner. Without `defaultPreload`: the router then shows none.
  defaultPendingComponent: Loading,
  defaultPendingMs: 300,
  defaultPendingMinMs: 0,
});

const App = (): React.JSX.Element => {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <ModalProvider>
          <AuthGlobalContextProvider>
            <IngredientsGlobalContextProvider>
              <RouterProvider router={router} />
            </IngredientsGlobalContextProvider>
          </AuthGlobalContextProvider>
        </ModalProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
};

export default App;
