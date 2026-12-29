import { skipToken, useQuery } from '@tanstack/react-query';
import { getApiError, queryClient, trpc } from '@/services/trpc';
import type { Sandwich, User } from '@/types/domain';
import { type Diet, readGuestDiets } from '@/utils/diet-utils';

/** Everyone's sandwiches, best or newest first. */
interface PublicGallery {
  diets: Diet[];
  sortBy: 'createdAt' | 'votesCount';
}

export type GallerySource =
  | PublicGallery
  /** The menu of one person. */
  | { userId: string; isNewestFirst?: boolean };

interface UseGalleryResult {
  gallerySandwiches: Sandwich[];
  galleryError: string | null;
  isGalleryLoading: boolean;
  reloadGallery: () => void;
}

const GALLERY_SIZE = '48';
const NO_SANDWICHES: Sandwich[] = [];

// Some answers only hold the ids of the sandwiches.
const getSandwiches = ({ sandwiches = [] }: User): Sandwich[] =>
  sandwiches.filter((sandwich): sandwich is Sandwich => typeof sandwich !== 'string');

const getNewestSandwiches = (user: User): Sandwich[] =>
  getSandwiches(user).sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

const getPublicGalleryInput = ({
  diets,
  sortBy,
}: PublicGallery): { dietaryPreferences: string; sortBy: PublicGallery['sortBy']; limit: string } => ({
  dietaryPreferences: diets.join(','),
  sortBy,
  limit: GALLERY_SIZE,
});

/**
 * Asks for a public gallery while the code of its page still loads. What is known already stays as it is. Only for
 * guests: the diet of a user comes with the session.
 */
export const preloadPublicGallery = (sortBy: PublicGallery['sortBy']): void => {
  if (localStorage.getItem('loggedIn') === null) {
    const input = getPublicGalleryInput({ diets: readGuestDiets(), sortBy });
    void queryClient.prefetchQuery(trpc.sandwiches.list.queryOptions(input, { staleTime: 'static' }));
  }
};

/** Loads what a gallery shows. Without a source it waits, e.g. for the session. */
const useGallery = (source: GallerySource | null): UseGalleryResult => {
  const publicGallery = useQuery(
    trpc.sandwiches.list.queryOptions(source && 'diets' in source ? getPublicGalleryInput(source) : skipToken),
  );
  const menu = useQuery(
    trpc.users.byId.queryOptions(source && 'userId' in source ? { userId: source.userId } : skipToken, {
      select: source && 'userId' in source && source.isNewestFirst ? getNewestSandwiches : getSandwiches,
    }),
  );
  const { data, error, isFetching, refetch } = source && 'userId' in source ? menu : publicGallery;

  return {
    gallerySandwiches: data ?? NO_SANDWICHES,
    galleryError: error && getApiError(error).message,
    isGalleryLoading: !source || isFetching,
    reloadGallery: () => void refetch(),
  };
};

export default useGallery;
