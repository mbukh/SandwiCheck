import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import SandwichImage from '@/components/Sandwich/SandwichImage';
import SandwichLayers from '@/components/Sandwich/SandwichLayers';
import { ROUTE_PATHS } from '@/constants/route-paths';
import { useAuthGlobalContext } from '@/context/AuthGlobalContext';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { useToast } from '@/context/ToastContext';
import { readSandwichFromCache, updateSandwichInCache } from '@/services/api-sandwiches';
import { hasUserVotedForSandwich, voteForSandwich } from '@/services/votes';
import type { Sandwich } from '@/types/domain';
import { hydrateSandwichIngredientsData } from '@/utils/sandwich-utils';
import { buildWhatsAppShareUrl } from '@/utils/share-utils';
import SandwichIngredientsList from './SandwichIngredientsList';

interface SandwichCardProps {
  index: number;
  sandwich: Sandwich;
  galleryPath?: string;
  isModal: boolean;
}

const SandwichCard = ({ index, sandwich, galleryPath = '', isModal }: SandwichCardProps): React.JSX.Element => {
  const { currentUser, setCurrentUser, openSignupPrompt } = useAuthGlobalContext();
  const { ingredientsRawList, areIngredientsReady } = useIngredientsGlobalContext();
  const { showError } = useToast();

  const [votesCount, setVotesCount] = useState(sandwich.votesCount);
  const [isProcessingVote, setIsProcessingVote] = useState(false);

  const navigate = useNavigate();

  // A vote adds the sandwich to currentUser's favorites below, so this follows the vote by itself.
  const isVotedByUser = hasUserVotedForSandwich(sandwich, currentUser);

  // Take over a new server count during render (instead of an effect).
  const [previousVotesCount, setPreviousVotesCount] = useState(sandwich.votesCount);
  if (previousVotesCount !== sandwich.votesCount) {
    setPreviousVotesCount(sandwich.votesCount);
    setVotesCount(sandwich.votesCount);
  }

  const copyThisSandwichHandler = (): void => {
    /*
     * Copying overwrites the builder draft in the cache. If a non-empty in-progress draft exists,
     * confirm first so the user doesn't silently lose their own sandwich.
     */
    const existingDraft = readSandwichFromCache();
    if (
      existingDraft &&
      existingDraft.ingredients.length > 0 &&
      !globalThis.confirm('You have a sandwich in progress. Replace it with this copy?')
    ) {
      return;
    }

    const hydratedSandwich = hydrateSandwichIngredientsData(sandwich, ingredientsRawList);
    updateSandwichInCache(hydratedSandwich);
    navigate({ to: ROUTE_PATHS.CREATE });
  };

  const voteForSandwichHandler = async (): Promise<void> => {
    if (isProcessingVote || isVotedByUser) {
      return;
    }

    // Voting requires an account — open the app-level signup prompt for logged-out visitors.
    if (!currentUser.id) {
      openSignupPrompt();
      return;
    }

    setIsProcessingVote(true);
    /*
     * One authenticated call both casts the vote and adds the sandwich to the user's
     * favorites (the server owns and keeps them in sync). Reflect both locally.
     */
    const voteResponse = await voteForSandwich({ sandwichId: sandwich.id });
    setIsProcessingVote(false);

    if (!voteResponse.success) {
      showError(voteResponse.error?.message || 'Unable to register your vote right now.');
      return;
    }

    setVotesCount((previous) => voteResponse.data?.votesCount ?? previous + 1);
    setCurrentUser((previousUser) =>
      previousUser.id
        ? { ...previousUser, favoriteSandwiches: [...(previousUser.favoriteSandwiches || []), sandwich.id] }
        : previousUser,
    );
  };

  return (
    <div className={`sandwich-card ${isModal ? 'card-dialog mx-auto' : 'flex'}`}>
      <div
        className={`card-bg-${(index % 4) + 1} box-shadow-10 flex w-full flex-col justify-between ${isModal ? 'p-4' : 'p-2 sm:p-4'}`}
      >
        <div className="text-shadow-5 text-center">
          <h2
            className={`font-bold wrap-anywhere uppercase ${isModal ? 'text-lg' : 'text-sm sm:text-base xl:text-lg'}`}
          >
            {sandwich.name || 'Sandwich eater'}
          </h2>
          <p className={isModal ? 'pt-1 text-sm sm:text-base' : 'text-xs sm:text-sm'}>
            by <span className="capitalize">{sandwich.authorName}</span>
          </p>
        </div>

        <div className="card-orb mx-auto w-full">
          {isModal ? (
            <SandwichLayers key={sandwich.id} sandwich={sandwich} ingredientsRawList={ingredientsRawList} />
          ) : (
            <SandwichImage sandwich={sandwich} galleryPath={galleryPath} isModal={false} />
          )}
        </div>

        <div className="card-footer text-xs sm:text-sm">
          <span className="text-shadow-5 flex items-center">
            <i
              className={`icon icon-votes ${isProcessingVote ? 'animate-bounce' : ''}`}
              role="img"
              aria-label="Likes"
              title="Likes"
            />
            {votesCount}
          </span>

          <div className="grid *:col-start-1 *:row-start-1">
            {!isVotedByUser && (
              <button
                type="button"
                className={`btn-wrapper press ${isProcessingVote ? 'fadeout' : ''}`}
                onClick={voteForSandwichHandler}
                disabled={isProcessingVote}
                aria-label="Add to favorites"
                title="Add to favorites"
              >
                <i className="icon icon-heart" />
              </button>
            )}
            {(isVotedByUser || isProcessingVote) && (
              <button
                type="button"
                className="btn-wrapper press fade-in"
                onClick={copyThisSandwichHandler}
                disabled={!areIngredientsReady}
                aria-label="Copy this sandwich"
                title="Copy this sandwich"
              >
                <svg className="size-6" viewBox="0 0 15 15" fill="currentColor" aria-hidden="true">
                  <path d="M 15 7.5 C 15 11.642 11.642 15 7.5 15 C 3.358 15 0 11.642 0 7.5 C 0 3.358 3.358 0 7.5 0 C 11.642 0 15 3.358 15 7.5 Z M 8.001 11.5 L 8.001 7.999 L 11.5 7.999 L 11.5 7 L 8.001 7 L 8.001 3.499 L 7 3.499 L 7 7 L 3.501 7 L 3.501 7.999 L 7 7.999 L 7 11.5 L 8.001 11.5 Z" />
                </svg>
              </button>
            )}
          </div>

          <a
            href={buildWhatsAppShareUrl(
              'This sandwich from SandwiCheck looks yummy!',
              `${globalThis.location.origin}${ROUTE_PATHS.SANDWICH.replace('$sandwichId', sandwich.id)}`,
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="press"
            aria-label="Share via WhatsApp"
            title="Share via WhatsApp"
          >
            <i className="icon icon-whatsapp" />
          </a>
        </div>
      </div>

      {isModal && <SandwichIngredientsList sandwich={sandwich} ingredientsRawList={ingredientsRawList} />}
    </div>
  );
};

export default SandwichCard;
