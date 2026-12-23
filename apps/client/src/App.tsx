import { createRouter, RouterProvider } from '@tanstack/react-router';
import AuthGlobalContextProvider from './context/AuthGlobalContext';
import IngredientsGlobalContextProvider from './context/IngredientsGlobalContext';
import { ModalProvider } from './context/ModalContext';
import { ToastProvider } from './context/ToastContext';
import { routeTree } from './routeTree.gen';

const router = createRouter({ routeTree, scrollRestoration: true });

const App = (): React.JSX.Element => {
  return (
    <ToastProvider>
      <ModalProvider>
        <AuthGlobalContextProvider>
          <IngredientsGlobalContextProvider>
            <RouterProvider router={router} />
          </IngredientsGlobalContextProvider>
        </AuthGlobalContextProvider>
      </ModalProvider>
    </ToastProvider>
  );
};

export default App;
