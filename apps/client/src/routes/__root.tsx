import { createRootRoute, Outlet, useLocation, useParams } from '@tanstack/react-router';
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools';
import Footer from '@/components/Footer/Footer';
import Header from '@/components/Header/Header';
import SignupModal from '@/components/Signup/SignupModal';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import Error404 from '@/pages/Error404';

const RootComponent = (): React.JSX.Element => {
  const { isSignupPromptOpen, setIsSignupPromptOpen } = useAuthGlobalContext();
  const { pathname } = useLocation();
  const { sandwichId } = useParams({ strict: false });

  return (
    <>
      <Header />
      <Outlet />
      <Footer />
      {/*
       * App-level signup prompt: a sibling of the route Outlet (not nested in any route
       * modal), so it survives even when opened from inside the sandwich detail modal — the
       * one-active-modal ModalContext closes that modal while this overlay stays mounted.
       * Closing stays on the page, except on /sandwich/$sandwichId: without its modal it is empty.
       */}
      {isSignupPromptOpen && (
        <SignupModal
          onClose={() => setIsSignupPromptOpen(false)}
          closeLink={sandwichId ? ROUTE_PATHS.LATEST : pathname}
        />
      )}
      {import.meta.env.DEV && <TanStackRouterDevtools />}
    </>
  );
};

export const Route = createRootRoute({
  component: RootComponent,
  notFoundComponent: Error404,
});
