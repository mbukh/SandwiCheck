import { useEffect, useLayoutEffect, useState } from 'react';
import { Link, useMatchRoute, useNavigate, useSearch } from '@tanstack/react-router';
import CardGrid from '@/components/CardGrid';
import DietButton from '@/components/DietButton';
import Icon from '@/components/Icon';
import Loading from '@/components/Loading';
import Page from '@/components/Page';
import Panel from '@/components/Panel';
import SandwichCard from '@/components/Sandwich/Card/SandwichCard';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import useGallery from '@/hooks/use-gallery';
import { formatDiets } from '@/utils/diet-utils';
import EmptyGallery from './EmptyGallery';
import SandwichModal from './SandwichModal';

const GALLERIES = {
  latest: { title: 'Latest sandwiches', path: ROUTE_PATHS.LATEST },
  best: { title: 'Best sandwiches', path: ROUTE_PATHS.BEST },
  personal: { title: 'My sandwich menu', path: ROUTE_PATHS.MENU },
} as const;

interface SandwichGalleryProps {
  /** Not used on a child's page: the address says whose menu it is. */
  galleryType?: keyof typeof GALLERIES;
}

const SandwichGallery = ({ galleryType = 'latest' }: SandwichGalleryProps): React.JSX.Element | null => {
  const { currentUser, isCurrentUserReady } = useAuthGlobalContext();
  const { areIngredientsReady, diets } = useIngredientsGlobalContext();
  const {
    gallerySandwiches,
    setGallerySandwiches,
    galleryError,
    isGalleryLoading,
    fetchSandwiches,
    fetchUserSandwiches,
  } = useGallery();
  // Bumping this re-runs the data-fetching effect (the Retry button after a load failure).
  const [reloadKey, setReloadKey] = useState(0);
  const [isDietIgnored, setIsDietIgnored] = useState(false);
  const chosenDiets = diets.join(',');
  const [previousDiets, setPreviousDiets] = useState(chosenDiets);
  // "Show all" was meant for the previous diet: a new one filters again.
  if (chosenDiets !== previousDiets) {
    setPreviousDiets(chosenDiets);
    setIsDietIgnored(false);
  }
  const matchRoute = useMatchRoute();
  const familyRouteMatch = matchRoute({ to: ROUTE_PATHS.FAMILY_CHILD });
  const childId = familyRouteMatch && familyRouteMatch.childId;
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const sandwichIdFromQuery = search?.sandwichId;

  // Redirect checks - use useLayoutEffect to prevent content flash
  useLayoutEffect(() => {
    // Redirect to login if user is not authenticated and trying to access personal menu
    if (isCurrentUserReady && galleryType === 'personal' && !currentUser?.id) {
      navigate({
        to: ROUTE_PATHS.LOGIN,
        search: { returnTo: ROUTE_PATHS.MENU },
        replace: true,
      });
      return;
    }

    // Not one of this user's children (guests never get here: Family sends them to login first).
    if (isCurrentUserReady && childId && !currentUser?.children?.some((child) => child.id === childId)) {
      navigate({ to: ROUTE_PATHS.FAMILY, replace: true });
      return;
    }
  }, [isCurrentUserReady, galleryType, currentUser, childId, navigate]);

  /*
   * Narrow the data-fetching effect to the fields it actually reads instead of the whole currentUser
   * object: refreshSession hands back a new object identity on every call, which otherwise refetched
   * the gallery on every auth tick.
   */
  const { id: currentUserId, children: currentUserChildren } = currentUser;

  // A menu that belongs to someone shows everything in it.
  const isPublicGallery = !childId && galleryType !== 'personal';
  const isFilteredByDiet = isPublicGallery && diets.length > 0 && !isDietIgnored;
  const shownDiets = isFilteredByDiet ? chosenDiets : '';

  // Sandwiches picked for other diets must not stay while the new ones load, or fail to.
  useEffect(() => {
    setGallerySandwiches([]);
  }, [shownDiets, setGallerySandwiches]);

  // Data fetching - use useEffect for async operations
  useEffect(() => {
    if (!areIngredientsReady || !isCurrentUserReady) {
      return;
    }

    // Don't fetch data if we're redirecting (unauthenticated personal menu)
    if (galleryType === 'personal' && !currentUserId) {
      return;
    }

    // Don't fetch data if childId doesn't match
    if (childId && !currentUserChildren?.some((child) => child.id === childId)) {
      return;
    }

    const dietaryPreferences = isDietIgnored ? [] : diets;

    void (async () => {
      if (childId) {
        await fetchUserSandwiches(childId);
      } else if (galleryType === 'latest') {
        await fetchSandwiches({ dietaryPreferences });
      } else if (galleryType === 'best') {
        await fetchSandwiches({ dietaryPreferences, sortBy: 'votesCount' });
      } else if (currentUserId) {
        /*
         * For personal menu, fetch user sandwiches to ensure all fields (including images) are properly populated
         * This prevents race conditions where currentUser.sandwiches might not have all fields after login
         * Sort by createdAt (newest first) for personal menu
         */
        await fetchUserSandwiches(currentUserId, true);
      }
    })();
  }, [
    areIngredientsReady,
    childId,
    currentUserId,
    currentUserChildren,
    diets,
    fetchSandwiches,
    fetchUserSandwiches,
    galleryType,
    isCurrentUserReady,
    isDietIgnored,
    reloadKey,
  ]);

  // Clear gallery when user logs out (for personal menu)
  useEffect(() => {
    if (galleryType === 'personal' && isCurrentUserReady && !currentUser?.id) {
      setGallerySandwiches([]);
    }
  }, [currentUser, galleryType, isCurrentUserReady, setGallerySandwiches]);

  const child = childId ? currentUserChildren?.find((candidate) => candidate.id === childId) : undefined;
  const { title, path } = child
    ? { title: `${child.name}'s sandwich menu`, path: ROUTE_PATHS.FAMILY_CHILD.replace('$childId', child.id) }
    : GALLERIES[galleryType];

  if (!areIngredientsReady || !isCurrentUserReady) {
    return <Loading />;
  }

  if ((galleryType === 'personal' && !currentUser?.id) || (childId && !child)) {
    // Don't render anything - the useLayoutEffect will handle the redirect
    return null;
  }

  const getDietText = (): string => {
    if (!isPublicGallery) {
      return `My diet: ${formatDiets(diets) || 'not set'}`;
    }
    return isFilteredByDiet ? `For your diet: ${formatDiets(diets)}` : 'For every diet';
  };

  return (
    <Page title={title}>
      {childId && (
        <div className="mb-4 text-center">
          <Link to={ROUTE_PATHS.FAMILY} className="button">
            <Icon name="previous" />
            My family
          </Link>
        </div>
      )}
      {isPublicGallery && (
        <nav aria-label="Order" className="text-shadow-10 -mt-4 flex justify-center gap-8 text-sm font-bold uppercase">
          <Link to={ROUTE_PATHS.LATEST} className="nav-link">
            Latest
          </Link>
          <Link to={ROUTE_PATHS.BEST} className="nav-link">
            Best
          </Link>
        </nav>
      )}
      {!childId && (!isPublicGallery || diets.length > 0 || !currentUserId) && (
        <div className="mb-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <p className="text-shadow-10 text-sm font-bold">{getDietText()}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {isPublicGallery && diets.length > 0 && (
              <button type="button" className="button" onClick={() => setIsDietIgnored(isFilteredByDiet)}>
                {isFilteredByDiet ? 'Show all' : 'Only my diet'}
              </button>
            )}
            <DietButton user={currentUser} />
          </div>
        </div>
      )}

      {gallerySandwiches.length > 0 ? (
        <CardGrid>
          {gallerySandwiches.map((sandwich, index) => (
            <SandwichCard key={sandwich.id} index={index} sandwich={sandwich} galleryPath={path} isModal={false} />
          ))}
        </CardGrid>
      ) : isGalleryLoading ? (
        <Loading />
      ) : galleryError ? (
        <Panel>
          <p>{galleryError}</p>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="button button-primary">
            Try again
          </button>
        </Panel>
      ) : (
        <EmptyGallery isOwnMenu={galleryType === 'personal' && !childId} isFilteredByDiet={isFilteredByDiet} />
      )}

      {sandwichIdFromQuery && (
        <SandwichModal
          closeLink={path}
          cardIndex={Math.max(
            0,
            gallerySandwiches.findIndex(({ id }) => id === sandwichIdFromQuery),
          )}
        />
      )}
    </Page>
  );
};

export default SandwichGallery;
