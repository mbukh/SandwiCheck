import { useLocation, useSearch } from '@tanstack/react-router';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { isAuthRoute, isPublicReturnTo } from '@/utils/auth-utils';

interface ReturnTo {
  /** Page to come back to after logging in: ?returnTo, else the current page unless it is an auth page. */
  returnTo: string | null;
  /** The same as search params, for links between the auth pages. */
  returnToSearch: { returnTo?: string };
  /** Where closing an auth dialog leads: back to that page if a guest may see it, else the gallery. */
  closeLink: string;
}

const useReturnTo = (): ReturnTo => {
  const search = useSearch({ strict: false });
  const { pathname } = useLocation();
  // The router turns ?returnTo=1 into a number.
  const requested = typeof search?.returnTo === 'string' ? search.returnTo : null;
  const returnTo: string | null = requested || (isAuthRoute(pathname) ? null : pathname);

  return {
    returnTo,
    returnToSearch: returnTo ? { returnTo } : {},
    closeLink: isPublicReturnTo(returnTo) ? returnTo : ROUTE_PATHS.LATEST,
  };
};

export default useReturnTo;
