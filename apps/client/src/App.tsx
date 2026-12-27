import { QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import AuthGlobalContextProvider from './context/AuthGlobalContext';
import IngredientsGlobalContextProvider from './context/IngredientsGlobalContext';
import { ModalProvider } from './context/ModalContext';
import { ToastProvider } from './context/ToastContext';
import { routeTree } from './routeTree.gen';
import { queryClient } from './services/trpc.ts';

const router = createRouter({ routeTree, scrollRestoration: true });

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
