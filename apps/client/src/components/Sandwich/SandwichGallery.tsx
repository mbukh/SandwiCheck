import { useLayoutEffect, useState } from 'react';
import { Link, useMatchRoute, useNavigate, useSearch } from '@tanstack/react-router';
import CardGrid from '@/components/CardGrid';
import DietButton from '@/components/DietButton';
import Icon from '@/components/Icon';
import Page from '@/components/Page';
import Panel from '@/components/Panel';
import SandwichCard from '@/components/Sandwich/Card/SandwichCard';
import SandwichCardPlaceholders from '@/components/Sandwich/Card/SandwichCardPlaceholders';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import useGallery, { type GallerySource } from '@/hooks/use-gallery';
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
  const { diets } = useIngredientsGlobalContext();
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

  const { id: currentUserId, children: currentUserChildren } = currentUser;
  const child = childId ? currentUserChildren?.find((candidate) => candidate.id === childId) : undefined;

  // A menu that belongs to someone shows everything in it.
  const isPublicGallery = !childId && galleryType !== 'personal';
  const isFilteredByDiet = isPublicGallery && diets.length > 0 && !isDietIgnored;

  const getSource = (): GallerySource | null => {
    if (!isCurrentUserReady) return null;
    // Someone else's child: the effect above leads away.
    if (childId) return child ? { userId: child.id } : null;
    if (galleryType === 'personal') return currentUserId ? { userId: currentUserId, isNewestFirst: true } : null;
    return { diets: isFilteredByDiet ? diets : [], sortBy: galleryType === 'best' ? 'votesCount' : 'createdAt' };
  };
  const { gallerySandwiches, galleryError, isGalleryLoading, reloadGallery } = useGallery(getSource());

  const { title, path } = child
    ? { title: `${child.name}'s sandwich menu`, path: ROUTE_PATHS.FAMILY_CHILD.replace('$childId', child.id) }
    : GALLERIES[galleryType];

  if (isCurrentUserReady && ((galleryType === 'personal' && !currentUser?.id) || (childId && !child))) {
    // Don't render anything - the useLayoutEffect will handle the redirect
    return null;
  }

  const openIndex = gallerySandwiches.findIndex(({ id }) => id === sandwichIdFromQuery);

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
      {isCurrentUserReady && !childId && (!isPublicGallery || diets.length > 0 || !currentUserId) && (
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
        <SandwichCardPlaceholders />
      ) : galleryError ? (
        <Panel>
          <p>{galleryError}</p>
          <button type="button" onClick={reloadGallery} className="button button-primary">
            Try again
          </button>
        </Panel>
      ) : (
        <EmptyGallery isOwnMenu={galleryType === 'personal' && !childId} isFilteredByDiet={isFilteredByDiet} />
      )}

      {sandwichIdFromQuery && (
        <SandwichModal
          closeLink={path}
          cardIndex={Math.max(0, openIndex)}
          knownSandwich={gallerySandwiches[openIndex]}
        />
      )}
    </Page>
  );
};

export default SandwichGallery;
