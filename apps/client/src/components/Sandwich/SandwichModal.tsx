import { useQuery } from '@tanstack/react-query';
import { useParams, useSearch } from '@tanstack/react-router';
import Modal from '@/components/Modal/Modal';
import Panel from '@/components/Panel';
import SandwichCard from '@/components/Sandwich/Card/SandwichCard';
import { useIngredientsGlobalContext } from '@/context/IngredientsGlobalContext';
import { getApiError, trpc } from '@/services/trpc';
import type { Sandwich } from '@/types/domain';

interface SandwichModalProps {
  closeLink?: string;
  /** Place of the card in the gallery, so the dialog opens in the same colour. */
  cardIndex?: number;
  /** The sandwich as the gallery has it: it shows at once, while the newest version loads. */
  knownSandwich?: Sandwich;
}

const SandwichModal = ({ closeLink, cardIndex = 0, knownSandwich }: SandwichModalProps): React.JSX.Element | null => {
  const { areIngredientsReady } = useIngredientsGlobalContext();
  // Get sandwichId from route params (for /sandwich/$sandwichId route) or query params (for gallery routes)
  const params = useParams({ strict: false });
  const search = useSearch({ strict: false });
  const sandwichId = params?.sandwichId || search?.sandwichId;

  // The sandwich the address names — never the builder draft, which `useSandwich` holds.
  const {
    data: sandwich = knownSandwich,
    error,
    refetch,
  } = useQuery(trpc.sandwiches.byId.queryOptions({ sandwichId: sandwichId ?? '' }, { enabled: Boolean(sandwichId) }));

  if (!sandwichId) {
    return null;
  }

  const apiError = error && getApiError(error);
  const isGone = apiError?.status === 404;
  const loadError = isGone || !sandwich ? apiError : null;

  /*
   * Derive loading instead of tracking it in state: show the loader until the sandwich has
   * loaded AND ingredients are ready to hydrate the card. A load error must short-circuit the
   * loader — otherwise a failed fetch would spin forever while ingredients load, then try to
   * render the card with a null sandwich.
   */
  const isModalLoading = !loadError && (!sandwich || !areIngredientsReady);

  return (
    <Modal
      modalId="sandwich"
      label={sandwich?.name || 'Sandwich'}
      isModalLoading={isModalLoading}
      closeLink={closeLink}
    >
      {isGone ? (
        <Panel icon="warning" title="Sandwich not found">
          <p>This sandwich doesn&apos;t exist or was removed.</p>
        </Panel>
      ) : loadError ? (
        <Panel icon="warning" title="Something went wrong">
          <p>We could not load this sandwich. Please try again.</p>
          <button type="button" className="button button-primary" onClick={() => void refetch()}>
            Try again
          </button>
        </Panel>
      ) : sandwich ? (
        <SandwichCard index={cardIndex} sandwich={sandwich} galleryPath="" isModal={true} />
      ) : null}
    </Modal>
  );
};

export default SandwichModal;
